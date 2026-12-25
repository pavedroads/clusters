import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { type Seen, all, copyImage, round } from "../fill.ts";
import { MANIFEST } from "../registry.ts";
import { apps } from "../repositories.ts";
import { type Fake, fakeRegistry } from "./fake-registry.ts";

const REPO = "pavedroads/refunds", MINUTE = 60_000, HOUR = 60 * MINUTE;
let github: Fake, store: Fake, said: string[];
beforeEach(async () => { github = await fakeRegistry(); store = await fakeRegistry(true); said = []; });
afterEach(() => Promise.all([github.close(), store.close()]));
const proof = async (digest: string, text: string, REPO = "pavedroads/refunds"): Promise<string> => {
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
  test("with a proof that comes to an old image, within the hour", async () => {
    const seen: Seen = new Map(), digest = github.image(REPO, { layers: ["a"] });
    await proof(digest, "record");
    for (const now of [0, 2 * HOUR]) await fill(seen, now);
    const anHour = async (from: number): Promise<number> => { let came = 0; for (let minute = 1; minute <= 60; minute++) came += await fill(seen, from + minute * MINUTE); return came; };
    const before = github.asked.length;
    assert.equal(await anHour(2 * HOUR), 0);
    assert.equal(github.asked.length - before, 60 + 1, "the list of tags is asked for each minute, and an old image once in this hour");
    const later = await proof(digest, "built again");
    assert.equal(await anHour(3 * HOUR), 1);
    assert.ok((await store.registry.attached(REPO, digest)).some(d => d.digest === later));
  });
  test("without a round that looks at all old images and holds up a new one", async () => {
    const seen: Seen = new Map(), each: number[] = [];
    for (let n = 0; n < 40; n++) await proof(github.image(REPO, { layers: [`${n}`] }), `record ${n}`);
    for (const now of [0, 2 * HOUR]) await fill(seen, now);
    for (let minute = 1; minute <= 60; minute++) { const before = github.asked.length; await fill(seen, 2 * HOUR + minute * MINUTE); each.push(github.asked.length - before - 1); }
    assert.equal(each.reduce((sum, n) => sum + n), 40);
    assert.ok(Math.max(...each) < 8, `${Math.max(...each)} of 40 in one round`);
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

describe("The repository gets another name", () => {
  const NEW = "pavedroads/product-api-refunds", MIDDLE = "pavedroads/app-api-refunds", tell = (line: string): void => { said.push(line); };
  const before = apps("refunds: checkout\n", tell), then = apps("product-api-refunds: checkout\n", () => assert.fail());
  const way = (): { from: Fake["registry"]; to: Fake["registry"] } => ({ from: github.registry, to: store.registry });

  test("what lies under each name that it has had goes to the app", async () => {
    const seen: Seen = new Map(), old = github.image(REPO, { layers: ["a"] });
    await proof(old, "record");
    assert.equal(await all(way(), before, seen, new Set(), 0, tell), 0);
    const next = github.image(NEW, { layers: ["a", "b"] }), record = await proof(next, "record of the next one", NEW), late = await proof(old, "a late one");
    const middle = github.image(MIDDLE, { layers: ["a", "c"] }); await proof(middle, "record of the one between", MIDDLE);
    assert.equal(await all(way(), then, seen, new Set(), MINUTE, tell), 0);
    assert.deepEqual((await store.registry.attached(REPO, next)).map(d => d.digest), [record]);
    assert.ok((await store.registry.attached(REPO, old)).some(d => d.digest === late), "a new proof of an old image still comes");
    await assert.rejects(store.registry.document(NEW, next), /404/, "our store knows the app's name only");
    assert.deepEqual(said, [`${REPO}@${old}: the image and 1 proofs`, `${NEW}@${next}: the image and 1 proofs, as ${REPO}`, `${MIDDLE}@${middle}: the image and 1 proofs, as ${REPO}`, `${REPO}@${old}: 1 proofs`]);
  });
  test("the same image under both names keeps the proofs of both", async () => {
    const old = github.image(REPO, { layers: ["a"] }), same = github.image(NEW, { layers: ["a"] });
    assert.equal(old, same);
    const proofs = [await proof(old, "record"), await proof(same, "another record", NEW)];
    assert.equal(await all(way(), then, new Map(), new Set(), 0, tell), 0);
    assert.deepEqual((await store.registry.attached(REPO, old)).map(d => d.digest).sort(), proofs.sort());
  });
  test("a name without an image is said once and is nothing bad, and everything else goes on", async () => {
    // GitHub refuses a pass for a package that is not there.
    const tags = github.registry.tags.bind(github.registry), empty = new Set<string>(), seen: Seen = new Map(), old = github.image(REPO, { layers: ["a"] });
    github.registry.tags = async repo => { if (repo !== REPO) throw new Error(`no token for ${repo}: 403`); return tags(repo); };
    await proof(old, "record");
    for (const now of [0, MINUTE, 2 * MINUTE]) { assert.equal(await all(way(), then, seen, empty, now, tell), 0); assert.equal(seen.size, 1, "the old image waited for the next round"); }
    assert.deepEqual(said, [`${NEW}: no image yet`, `${MIDDLE}: no image yet`, `${REPO}@${old}: the image and 1 proofs`]);
    // A line that is cut is something bad, each time. And it is no word about whether an image is there.
    const nobody = github.registry.tags; github.registry.tags = async () => { throw new Error("fetch failed"); };
    const other = new Set<string>(); said = [];
    for (const now of [3 * MINUTE, 4 * MINUTE]) assert.equal(await all(way(), then, seen, other, now, tell), 3);
    github.registry.tags = nobody;
    assert.equal(await all(way(), then, seen, other, 5 * MINUTE, tell), 0);
    assert.deepEqual(said, [...[1, 2].flatMap(() => [NEW, MIDDLE, REPO].map(repo => `${repo}: fetch failed`)), `${NEW}: no image yet`, `${MIDDLE}: no image yet`]);
  });
});
