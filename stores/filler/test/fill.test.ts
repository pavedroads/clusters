import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { type Seen, copyImage, round } from "../fill.ts";
import { MANIFEST } from "../registry.ts";
import { type Fake, fakeRegistry } from "./fake-registry.ts";

const REPO = "pavedroads/refunds", MINUTE = 60_000;
let github: Fake, store: Fake, said: string[];
beforeEach(async () => { github = await fakeRegistry(); store = await fakeRegistry(true); said = []; });
afterEach(() => Promise.all([github.close(), store.close()]));
const proof = async (digest: string, text: string): Promise<string> => {
  const doc = Buffer.from(JSON.stringify({ schemaVersion: 2, mediaType: MANIFEST, artifactType: "application/vnd.dev.sigstore.bundle.v0.3+json",
    config: { mediaType: "application/vnd.oci.empty.v1+json", ...github.blob(REPO, "{}") }, layers: [{ mediaType: "application/vnd.dev.sigstore.bundle.v0.3+json", ...github.blob(REPO, text) }], subject: { mediaType: MANIFEST, digest, size: 1 } }));
  const { asDocument } = await import("../registry.ts"), it = asDocument(JSON.parse(doc.toString()));
  await github.registry.putDocument(REPO, it);
  return it.digest;
};
const fill = async (seen: Seen, now: number): Promise<number> => (await round({ from: github.registry, to: store.registry, machines: ["linux/amd64"] }, REPO, seen, now, line => said.push(line))).added;

describe("our own store is filled", () => {
  test("with a signed image, its layers and its proofs", async () => {
    const digest = github.image(REPO, { layers: ["a", "b"] }), first = await proof(digest, "record"), second = await proof(digest, "parts");
    assert.equal(await fill(new Map(), 0), 1);
    assert.deepEqual((await store.registry.attached(REPO, digest)).map(d => d.digest).sort(), [first, second].sort());
    assert.deepEqual((await store.registry.document(REPO, digest)).bytes, (await github.registry.document(REPO, digest)).bytes);
  });
  test("not with an image that nobody signed", async () => {
    const digest = github.image(REPO, { layers: ["a"] });
    assert.equal(await fill(new Map(), 0), 0);
    await assert.rejects(store.registry.document(REPO, digest), /404/);
  });
  test("a second time with nothing, and with a proof that came later", async () => {
    const seen: Seen = new Map(), digest = github.image(REPO, { layers: ["a"] });
    await proof(digest, "record");
    assert.equal(await fill(seen, 0), 1);
    assert.equal(await fill(seen, MINUTE), 0);
    const later = await proof(digest, "parts");
    assert.equal(await fill(seen, 2 * MINUTE), 1);
    assert.ok((await store.registry.attached(REPO, digest)).some(d => d.digest === later));
  });
  test("not with a layer that was exchanged on the way, and the next round tries again", async () => {
    const digest = github.image(REPO, { layers: ["a"] });
    await proof(digest, "record");
    const layer = (await github.registry.document(REPO, digest)).json.layers[0].digest;
    github.lies.set(layer, Buffer.from("something else"));
    const seen: Seen = new Map();
    assert.equal(await fill(seen, 0), 0);
    assert.match(said[0]!, /not brought, tried again next round/);
    github.lies.clear();
    assert.equal(await fill(seen, MINUTE), 1);
  });
  test("only with the machine we have, and the list stays as it was signed", async () => {
    const amd = github.image(REPO, { layers: ["a"] }), arm = github.image(REPO, { layers: ["b"], arch: "arm64" });
    const list = github.index(REPO, [{ digest: amd, platform: { os: "linux", architecture: "amd64" } }, { digest: arm, platform: { os: "linux", architecture: "arm64" } }]);
    await proof(list, "record");
    assert.equal(await fill(new Map(), 0), 1);
    assert.equal((await store.registry.document(REPO, list)).json.manifests.length, 2);
    await store.registry.document(REPO, amd);
    await assert.rejects(store.registry.document(REPO, arm), /404/);
  });
  test("by digest only: a tag is refused", async () => {
    const digest = github.image(REPO, { layers: ["a"] });
    await copyImage({ from: github.registry, to: store.registry }, REPO, digest);
    await assert.rejects(store.registry.putDocument(REPO, await store.registry.document(REPO, digest), "v1.0.0"), /403/);
  });
});
