import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { test } from "node:test";
import { Org, apps, own } from "../repositories.ts";

const list = `# Every repository, and the one team that answers for it.
.github: platform
clusters: platform
refunds: checkout      # a remark
old-app: {team: checkout, retired: 2027-03-01}
team-checkout: checkout
Not A Name: x
`;

test("an app needs no line here: org names it", () => assert.deepEqual(apps(list), ["pavedroads/clusters", "pavedroads/refunds", "pavedroads/old-app"]));

test("our own list holds copies and tools, and nobody else's images", () =>
  assert.deepEqual(own("# copies\npavedroads/images/nats\npavedroads/outward # a tool\nsomebody/else\n\n"), ["pavedroads/images/nats", "pavedroads/outward"]));

test("while GitHub is silent the last list counts", async () => {
  let up = true;
  const server = createServer((_, answer) => { answer.statusCode = up ? 200 : 503; answer.end(list); }).listen(0, "127.0.0.1");
  await new Promise(done => server.once("listening", done));
  const org = new Org(`http://127.0.0.1:${(server.address() as { port: number }).port}`);
  assert.equal((await org.apps()).length, 3);
  up = false;
  await assert.rejects(org.apps(), /503/);
  assert.equal(org.known.length, 3);
  server.close();
});

test("our store waits for a slow layer as long as the filler does", () => {
  // Without a word about it, the store hangs up after 60 seconds. The filler passes a layer on as it comes from GitHub, so a large one never arrived over a slow line.
  // Both are needed: the time to write counts from the first line of the call on, so with only the first one the whole layer is sent, and no answer comes.
  const patience = readFileSync(new URL("../registry.ts", import.meta.url), "utf8").match(/headers, signal: AbortSignal\.timeout\(([\d_]+)\)/)?.[1]?.replaceAll("_", "");
  const { readTimeout, writeTimeout } = JSON.parse(readFileSync(new URL("../../signed.json", import.meta.url), "utf8")).http, long = `${Number(patience) / 60_000}m`;
  assert.deepEqual([readTimeout, writeTimeout], [long, long]);
});
