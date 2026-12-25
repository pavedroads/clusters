// A registry in memory on 127.0.0.1, for tests only. Like GitHub's, it has no referrers API and keeps proofs below a tag.
// With `fakeRegistry(true)` it is like our own store: it lists referrers, and it takes additions by digest only.
import { createServer } from "node:http";
import { INDEX, MANIFEST, Registry, asDocument, sha256 } from "../registry.ts";

export type Fake = {
  registry: Registry; url: string; close: () => Promise<void>; asked: string[]; lies: Map<string, Buffer>;
  blob: (repo: string, data: Buffer | string) => { digest: string; size: number };
  manifest: (repo: string, json: object, tag?: string) => string;
  image: (repo: string, about: { layers: string[]; packed?: string[]; arch?: string; variant?: string; start?: object; kind?: string }) => string;
  index: (repo: string, entries: { digest: string; platform?: object; annotations?: object }[]) => string;
};

export async function fakeRegistry(store = false): Promise<Fake> {
  const blobs = new Map<string, Buffer>(), docs = new Map<string, { type: string; bytes: Buffer }>(), asked: string[] = [], lies = new Map<string, Buffer>();
  const server = createServer((ask, answer) => {
    asked.push(`${ask.method} ${ask.url}`);
    const [, repo, kind, ref] = decodeURIComponent(ask.url!).match(/^\/v2\/(.+)\/(blobs|manifests|tags|referrers)\/([^?]+)/) ?? [];
    const send = (status: number, type = "text/plain", body: Buffer | string = ""): void => {
      answer.writeHead(status, { "content-type": type, "content-length": Buffer.byteLength(body) }).end(ask.method === "HEAD" ? "" : body);
    };
    if (ask.method === "POST" || ask.method === "PUT") {
      const pieces: Buffer[] = [];
      ask.on("data", piece => pieces.push(piece)).on("end", () => {
        const bytes = Buffer.concat(pieces), to = decodeURIComponent(ask.url!), place = to.match(/^\/v2\/(.+)\/blobs\/uploads\//)?.[1];
        if (ask.method === "POST") return answer.writeHead(202, { location: `${ask.url}one` }).end();
        const digest = new URL(to, "http://x").searchParams.get("digest");
        if (place) { if (sha256(bytes) !== digest) return send(400); blobs.set(`${place} ${digest}`, bytes); return send(201); }
        const [, where, ref] = to.match(/^\/v2\/(.+)\/manifests\/(.+)$/)!, name = sha256(bytes);
        if (ref!.startsWith("sha256:") ? ref !== name : store) return send(store && !ref!.startsWith("sha256:") ? 403 : 400);
        const json = JSON.parse(bytes.toString());
        for (const part of json.layers ? [json.config, ...json.layers] : []) if (!blobs.has(`${where} ${part.digest}`)) return send(400);
        for (const key of [name, ref]) docs.set(`${where} ${key}`, { type: ask.headers["content-type"]!, bytes });
        if (json.subject && !store) {
          const tag = `${where} ${json.subject.digest.replace(":", "-")}`, list = docs.get(tag);
          const manifests = [...(list ? JSON.parse(list.bytes.toString()).manifests : []), { mediaType: json.mediaType, digest: name, size: bytes.length, artifactType: json.artifactType }];
          docs.set(tag, { type: INDEX, bytes: Buffer.from(JSON.stringify({ schemaVersion: 2, mediaType: INDEX, manifests })) });
        }
        send(201);
      });
      return;
    }
    if (kind === "referrers" && store) {
      const manifests = [...docs].filter(([k]) => k.startsWith(`${repo} sha256:`)).map(([k, d]) => ({ json: JSON.parse(d.bytes.toString()), digest: k.split(" ")[1], size: d.bytes.length }))
        .filter(d => d.json.subject?.digest === ref).map(d => ({ mediaType: d.json.mediaType, digest: d.digest, size: d.size, artifactType: d.json.artifactType }));
      return send(200, INDEX, JSON.stringify({ schemaVersion: 2, mediaType: INDEX, manifests }));
    }
    if (kind === "tags") return send(200, "application/json", JSON.stringify({ tags: [...docs.keys()].filter(k => k.startsWith(`${repo} `) && !k.includes("sha256:")).map(k => k.split(" ")[1]) }));
    const lie = lies.get(ref ?? "");
    const doc = kind === "manifests" ? docs.get(`${repo} ${ref}`) : undefined;
    if (doc) return send(200, doc.type, lie ?? doc.bytes);
    const data = kind === "blobs" ? blobs.get(`${repo} ${ref}`) : undefined;
    return data ? send(200, "application/octet-stream", lie ?? data) : send(404);
  });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const it: Fake = {
    registry: new Registry(url), url, asked, lies,
    close: () => new Promise(done => { server.closeAllConnections(); server.close(() => done()); }),
    blob(repo, data) {
      const bytes = Buffer.from(data), digest = sha256(bytes);
      blobs.set(`${repo} ${digest}`, bytes);
      return { digest, size: bytes.length };
    },
    manifest(repo, json, tag) {
      const doc = asDocument(json as { mediaType: string });
      for (const ref of [doc.digest, ...(tag ? [tag] : [])]) docs.set(`${repo} ${ref}`, { type: doc.mediaType, bytes: doc.bytes });
      return doc.digest;
    },
    image(repo, { layers, packed = layers, arch = "amd64", variant, start = {}, kind = "application/vnd.oci.image.layer.v1.tar+gzip" }) {
      const config = it.blob(repo, JSON.stringify({ os: "linux", architecture: arch, ...(variant ? { variant } : {}), rootfs: { type: "layers", diff_ids: layers.map(l => sha256("open " + l)) }, config: start }));
      return it.manifest(repo, {
        schemaVersion: 2, mediaType: MANIFEST, config: { mediaType: "application/vnd.oci.image.config.v1+json", ...config },
        layers: packed.map(l => ({ mediaType: kind, ...it.blob(repo, l) })),
      });
    },
    index: (repo, entries) => it.manifest(repo, { schemaVersion: 2, mediaType: INDEX, manifests: entries.map(e => ({ mediaType: MANIFEST, size: 1, ...e })) }),
  };
  return it;
}
