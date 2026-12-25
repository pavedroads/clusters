// Brings each signed image with its proofs from GitHub's registry into our own store. It adds, and it never changes or deletes.
// It checks no signature: the clusters do that. A strange image in the store starts nowhere.
import { ReadableStream } from "node:stream/web";
import { type Descriptor, type Document, type Registry, hashed, isIndex } from "./registry.ts";

/** Without `machines` everything is brought. `rename` gives an image another name on the other side. */
export type Way = { from: Registry; to: Registry; machines?: string[]; rename?: (repo: string) => string };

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

/** What is done and needs no second look: the image is there, and its last proof came more than an hour ago. */
export type Seen = Map<string, { proofs: string[]; since: number }>;

/** One round over one repository. GitHub's registry keeps the proofs of an image below the tag sha256-<digest>, so those tags are the signed images. */
export async function round(way: Way, repo: string, seen: Seen, now: number, say: (line: string) => void): Promise<{ added: number; failed: number }> {
  let added = 0, failed = 0;
  for (const tag of await way.from.tags(repo)) {
    const hex = tag.match(/^sha256-([0-9a-f]{64})$/)?.[1];
    if (!hex) continue;
    const digest = `sha256:${hex}`, key = `${repo}@${digest}`, known = seen.get(key);
    if (known && now - known.since > 3_600_000) continue;
    try {
      const proofs = (await way.from.document(repo, tag)).json.manifests as Descriptor[];
      if (!known) await copyImage(way, repo, digest);
      const fresh = proofs.filter(p => !known?.proofs.includes(p.digest));
      for (const proof of fresh) await copyImage(way, repo, proof.digest);
      if (!known || fresh.length > 0) {
        say(`${key}: ${known ? "" : "the image and "}${fresh.length} proofs`);
        seen.set(key, { proofs: proofs.map(p => p.digest), since: now });
        added++;
      }
    } catch (error) {
      failed++;
      say(`${key}: not brought, tried again next round: ${(error as Error).message}`);
    }
  }
  return { added, failed };
}

