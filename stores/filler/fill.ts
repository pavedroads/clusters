// Brings each signed image with its proofs from GitHub's registry into our own store. It adds, and it never changes or deletes.
// It checks no signature: the clusters do that. A strange image in the store starts nowhere.
import { ReadableStream } from "node:stream/web";
import { type Descriptor, type Document, type Registry, hashed, isIndex } from "./registry.ts";

/** Without `machines` everything is brought. `rename` gives an image another name on the other side. */
export type Way = { from: Registry; to: Registry; machines?: string[]; rename?: (repo: string) => string };
/** Where an image lies at GitHub, and where it goes in our store. */
export type Line = { from: string; to: string };

/** An image with everything below it, by digest. Machines we don't have are left out: the list still names them. */
export async function copyImage(way: Way, repo: string, digest: string): Promise<Document> {
  const doc = await way.from.document(repo, digest);
  if (isIndex(doc)) {
    for (const entry of doc.json.manifests as Descriptor[]) {
      const { os, architecture } = entry.platform ?? {};
      if (architecture && architecture !== "unknown" && way.machines && !way.machines.includes(`${os}/${architecture}`)) continue;
      await copyImage(way, repo, entry.digest);
    }
  } else {
    for (const part of [doc.json.config, ...doc.json.layers] as Descriptor[]) await copyBlob(way, repo, part);
  }
  await way.to.putDocument(way.rename?.(repo) ?? repo, doc);
  return doc;
}

const copyBlob = ({ from, to, rename }: Way, repo: string, part: Descriptor): Promise<void> =>
  to.putBlob(rename?.(repo) ?? repo, part.digest, part.size, async () => {
    const answer = await from.ask(repo, `blobs/${part.digest}`);
    if (!answer.ok || !answer.body) throw new Error(`${repo}@${part.digest}: the registry answers ${answer.status}`);
    return ReadableStream.from(hashed(answer.body, part.digest)) as unknown as BodyInit;
  });

const HOUR = 3_600_000;
/** What is there already. A proof can come later, so an image is looked at again: each round for an hour after its last proof, and then once an hour, each image at a minute of its own. */
export type Seen = Map<string, { proofs: string[]; since: number; looked: number }>;

/** One round over one repository. GitHub's registry keeps the proofs of an image below the tag sha256-<digest>, so those tags are the signed images. */
export async function round(way: Way, repo: string, seen: Seen, now: number, say: (line: string) => void): Promise<{ added: number; failed: number }> {
  let added = 0, failed = 0;
  const to = way.rename?.(repo) ?? repo, as = to === repo ? "" : `, as ${to}`;
  for (const tag of await way.from.tags(repo)) {
    const hex = tag.match(/^sha256-([0-9a-f]{64})$/)?.[1];
    if (!hex) continue;
    const digest = `sha256:${hex}`, key = `${repo}@${digest}`, known = seen.get(key);
    const own = Number.parseInt(hex.slice(0, 8), 16) % HOUR, hour = (at: number): number => Math.floor((at + own) / HOUR);
    if (known && now - known.since > HOUR && hour(now) === hour(known.looked)) continue;
    try {
      const proofs = (await way.from.document(repo, tag)).json.manifests as Descriptor[];
      if (!known) await copyImage(way, repo, digest);
      const fresh = proofs.filter(p => !known?.proofs.includes(p.digest));
      for (const proof of fresh) await copyImage(way, repo, proof.digest);
      const news = !known || fresh.length > 0;
      if (news) { say(`${key}: ${known ? "" : "the image and "}${fresh.length} proofs${as}`); added++; }
      seen.set(key, { proofs: proofs.map(p => p.digest), since: news ? now : known.since, looked: now });
    } catch (error) {
      failed++;
      say(`${key}: not brought, tried again next round: ${(error as Error).message}`);
    }
  }
  return { added, failed };
}

/** One round over all lines. For an image that nobody has pushed yet GitHub answers "no": that is said once, and is nothing bad. Says how much went wrong. */
export async function all(way: Way, lines: Line[], seen: Seen, empty: Set<string>, now: number, say: (line: string) => void): Promise<number> {
  let bad = 0;
  for (const { from, to } of lines) {
    try {
      bad += (await round({ ...way, rename: () => to }, from, seen, now, say)).failed;
      empty.delete(from);
    } catch (error) {
      const why = (error as Error).message;
      if (!/\b40[134]\b/.test(why)) { bad++; say(`${from}: ${why}`); }
      else if (!empty.has(from)) { empty.add(from); say(`${from}: no image yet`); }
    }
  }
  return bad;
}
