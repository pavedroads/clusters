// A small client for an image registry (OCI distribution 1.1).
// Whatever comes from a registry is hashed before anybody reads it, so a registry can't lie about a digest.
import { createHash } from "node:crypto";

export const INDEX = "application/vnd.oci.image.index.v1+json";
export const MANIFEST = "application/vnd.oci.image.manifest.v1+json";
export const BUNDLE = "application/vnd.dev.sigstore.bundle.v0.3+json";
export const EMPTY = "application/vnd.oci.empty.v1+json";
const DOCKER_LIST = "application/vnd.docker.distribution.manifest.list.v2+json";
const DOCKER_MANIFEST = "application/vnd.docker.distribution.manifest.v2+json";
const ACCEPT = [INDEX, MANIFEST, DOCKER_LIST, DOCKER_MANIFEST].join(", ");
const LARGEST_DOCUMENT = 4 * 1024 * 1024;

export type Descriptor = {
  mediaType: string; digest: string; size: number; urls?: string[]; artifactType?: string;
  platform?: { os?: string; architecture?: string; variant?: string }; annotations?: Record<string, string>;
};
export type Document = { digest: string; mediaType: string; bytes: Buffer; json: any };
export type Login = { user: string; password: string };

export const sha256 = (data: Buffer | string): string => "sha256:" + createHash("sha256").update(data).digest("hex");
export const isDigest = (text: unknown): text is string => typeof text === "string" && /^sha256:[0-9a-f]{64}$/.test(text);
export const isIndex = (doc: Document): boolean => doc.mediaType === INDEX || doc.mediaType === DOCKER_LIST;

export class Registry {
  readonly url: string;
  readonly login: Login | undefined;
  readonly tokens = new Map<string, string>();

  constructor(url: string, login?: Login) {
    const { protocol, hostname } = new URL(url);
    if (protocol !== "https:" && hostname !== "127.0.0.1") throw new Error(`${url}: a registry is asked over https only`);
    this.url = url.replace(/\/$/, "");
    this.login = login;
  }

  async ask(repo: string, path: string, init: RequestInit = {}, rights = "pull"): Promise<Response> {
    const key = `${repo} ${rights}`;
    for (let again = false; ; again = true) {
      const headers = new Headers(init.headers);
      headers.set("user-agent", "pavedroads");
      const known = this.tokens.get(key);
      if (known) headers.set("authorization", known);
      const answer = await fetch(path.startsWith("http") ? path : `${this.url}/v2/${repo}/${path}`, { ...init, headers, signal: AbortSignal.timeout(600_000) });
      if (answer.status !== 401 || again || init.body instanceof ReadableStream) return answer;
      await answer.arrayBuffer();
      this.tokens.set(key, await this.signIn(repo, rights, answer.headers.get("www-authenticate") ?? ""));
    }
  }

  async signIn(repo: string, rights: string, wants: string): Promise<string> {
    const basic = this.login && "Basic " + Buffer.from(`${this.login.user}:${this.login.password}`).toString("base64");
    if (/^basic/i.test(wants)) {
      if (!basic) throw new Error(`${this.url} wants a sign-in for ${repo}`);
      return basic;
    }
    const field = (name: string): string | undefined => wants.match(new RegExp(`${name}="([^"]*)"`))?.[1];
    const realm = new URL(field("realm") ?? "nowhere:"), here = new URL(this.url).host;
    if (realm.host !== (here === "registry-1.docker.io" ? "auth.docker.io" : here)) throw new Error(`${this.url} sends us to ${realm.host} for a token`);
    realm.searchParams.set("service", field("service") ?? "");
    realm.searchParams.set("scope", `repository:${repo}:${rights}`);
    const answer = await fetch(realm, { headers: { "user-agent": "pavedroads", ...(basic ? { authorization: basic } : {}) }, signal: AbortSignal.timeout(30_000) });
    if (!answer.ok) throw new Error(`no token for ${repo}: ${answer.status}`);
    const body = await answer.json() as { token?: string; access_token?: string };
    return "Bearer " + (body.token ?? body.access_token);
  }

  /** A manifest or an index. By digest it must hash to that digest, by tag it says which digest it is. */
  async document(repo: string, ref: string): Promise<Document> {
    const answer = await this.ask(repo, `manifests/${ref}`, { headers: { accept: ACCEPT } });
    if (!answer.ok) throw new Missing(`${repo}@${ref}: the registry answers ${answer.status}`, answer.status);
    const bytes = await small(answer);
    const digest = sha256(bytes);
    if (isDigest(ref) && digest !== ref) throw new Error(`${repo}@${ref}: the registry sent something else`);
    const json = JSON.parse(bytes.toString("utf8"));
    return { digest, bytes, json, mediaType: json.mediaType ?? answer.headers.get("content-type")?.split(";")[0] ?? "" };
  }

  /** A small blob, such as a config or a bundle, read whole and hashed. */
  async blob(repo: string, digest: string): Promise<Buffer> {
    const answer = await this.ask(repo, `blobs/${digest}`);
    if (!answer.ok) throw new Missing(`${repo}@${digest}: the registry answers ${answer.status}`, answer.status);
    const bytes = await small(answer, 32 * 1024 * 1024);
    if (sha256(bytes) !== digest) throw new Error(`${repo}@${digest}: the registry sent something else`);
    return bytes;
  }

  async has(repo: string, kind: "blobs" | "manifests", ref: string, rights = "pull"): Promise<boolean> {
    const answer = await this.ask(repo, `${kind}/${ref}`, { method: "HEAD", headers: { accept: ACCEPT } }, rights);
    if (answer.status !== 200 && answer.status !== 404) throw new Error(`${repo} ${ref}: the registry answers ${answer.status}`);
    return answer.status === 200;
  }

  async tags(repo: string): Promise<string[]> {
    const all: string[] = [];
    for (let path: string | undefined = "tags/list?n=1000"; path;) {
      const answer = await this.ask(repo, path);
      if (answer.status === 404) return all;
      if (!answer.ok) throw new Error(`${repo}: the registry answers ${answer.status} to the list of tags`);
      all.push(...((await answer.json() as { tags?: string[] | null }).tags ?? []));
      const next = answer.headers.get("link")?.match(/<([^>]+)>;\s*rel="?next"?/)?.[1];
      path = next && new URL(next, this.url).href;
      if (path && new URL(path).host !== new URL(this.url).host) throw new Error(`${repo}: the list of tags leads to another host`);
    }
    return all;
  }

  /** What is attached to an image: over the referrers API, or, where a registry has none (GHCR), from the tag sha256-<digest>. */
  async attached(repo: string, digest: string): Promise<Descriptor[]> {
    const answer = await this.ask(repo, `referrers/${digest}`, { headers: { accept: INDEX } });
    if (answer.ok && answer.headers.get("content-type")?.startsWith(INDEX)) return JSON.parse((await small(answer)).toString("utf8")).manifests ?? [];
    await answer.arrayBuffer();
    try {
      return (await this.document(repo, digest.replace(":", "-"))).json.manifests ?? [];
    } catch (error) {
      if (error instanceof Missing && error.status === 404) return [];
      throw error;
    }
  }

  async putBlob(repo: string, digest: string, size: number, body: () => Promise<BodyInit>): Promise<void> {
    if (await this.has(repo, "blobs", digest, "pull,push")) return;
    const start = await this.ask(repo, "blobs/uploads/", { method: "POST", headers: { "content-length": "0" } }, "pull,push");
    if (start.status !== 202) throw new Error(`${repo}: no upload, ${await why(start)}`);
    const to = new URL(start.headers.get("location") ?? "", this.url);
    to.searchParams.set("digest", digest);
    const answer = await this.ask(repo, to.href, { method: "PUT", body: await body(), headers: { "content-type": "application/octet-stream", "content-length": String(size) }, duplex: "half" } as RequestInit, "pull,push");
    if (answer.status !== 201) throw new Error(`${repo}@${digest}: not stored, ${await why(answer)}`);
  }

  /** By digest unless a tag is given. A store that only takes additions refuses a tag that exists. */
  async putDocument(repo: string, doc: Document, tag?: string): Promise<void> {
    const answer = await this.ask(repo, `manifests/${tag ?? doc.digest}`, { method: "PUT", body: new Uint8Array(doc.bytes), headers: { "content-type": doc.mediaType } }, "pull,push");
    if (answer.status !== 201) throw new Error(`${repo}@${tag ?? doc.digest}: not stored, ${await why(answer)}`);
  }
}

export class Missing extends Error {
  readonly status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

export function asDocument(json: { mediaType: string }): Document {
  const bytes = Buffer.from(JSON.stringify(json));
  return { digest: sha256(bytes), mediaType: json.mediaType, bytes, json };
}

/** The bytes of a stream, passed on as they come. The last piece is held back until the digest is right. */
export async function* hashed(body: AsyncIterable<Uint8Array>, digest: string): AsyncGenerator<Uint8Array> {
  const hash = createHash("sha256");
  let last: Uint8Array | undefined;
  for await (const piece of body) {
    if (last) yield last;
    hash.update(piece);
    last = piece;
  }
  if ("sha256:" + hash.digest("hex") !== digest) throw new Error(`${digest}: the registry sent something else`);
  if (last) yield last;
}

async function small(answer: Response, largest = LARGEST_DOCUMENT): Promise<Buffer> {
  const pieces: Uint8Array[] = [];
  let size = 0;
  for await (const piece of answer.body ?? []) {
    size += piece.length;
    if (size > largest) throw new Error(`${answer.url}: larger than ${largest} bytes`);
    pieces.push(piece);
  }
  return Buffer.concat(pieces);
}

const why = async (answer: Response): Promise<string> => `${answer.status} ${(await answer.text()).slice(0, 300)}`;
