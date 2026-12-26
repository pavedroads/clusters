import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { test } from "node:test";
import { appRepository, namesOf } from "../../../words.js";
import { NAMES } from "../../../test/names.ts";
import type { Line } from "../fill.ts";
import { Org, apps, own } from "../repositories.ts";

const list = `# Every repository, and the one team that answers for it.
.github: platform
platform-clusters: platform
product-api-refunds: {team: checkout, retired: 2027-03-01}      # a remark
product-web-merchant-app:
  team: merchants
  retired: 2027-03-01
product-api-loyalty: merchants
payments: checkout
old-app: {team: checkout, retired: 2027-03-01}
team-checkout: checkout
`;
const nobody = (line: string): void => assert.fail(line);
const short = (lines: Line[]): string[] => lines.map(({ from, to }) => `${from.slice(11)} to ${to.slice(11)}`);
/** Every name that this repository has had leads to its app. */
const each = (type: string, app: string): string[] => [`product-${type}-${app}`, `app-${type}-${app}`, app].map(name => `${name} to ${app}`);

test("an app needs no line here: company-org names it, and every name that its repository has had leads to the app", () =>
  assert.deepEqual(short(apps(list, nobody)), [...each("api", "refunds"), ...each("web", "merchant-app"), ...each("api", "loyalty"), "payments to payments", "old-app to old-app"]));

test("One list of names, and three answers: our store brings each one to the app that a person wrote down, and nothing for a name that is none", () => {
  for (const [name, app] of NAMES.filter(([name]) => !/\s/.test(name))) assert.deepEqual(short(apps(`${name}: merchants\n`, () => {})), app ? namesOf(name).map(one => `${one} to ${app}`) : [], name);
});

test("a line in another form of YAML is read too, and one that is not is said", () => {
  const forms = ['product-api-refunds: {team: checkout, retired: 2027-03-01}', '"product-api-refunds": {team: checkout, retired: 2027-03-01}', "'product-api-refunds' : {'team': checkout, 'retired' : 2027-03-01}", "product-api-refunds: {\n  team: checkout,\n  retired: 2027-03-01\n}", "product-api-refunds:\n  team: checkout\n\n  # the last day\n  retired : 2027-03-01", "product-api-refunds:\r\n  team: checkout\r\n  retired: 2027-03-01\r", "---\nproduct-api-refunds: {retired: 2027-03-01, team: checkout}"];
  for (const form of forms) assert.deepEqual(short(apps(`platform-clusters: platform\n${form}\nproduct-api-loyalty: merchants\n`, nobody)), [...each("api", "refunds"), ...each("api", "loyalty")], form);
  const said: string[] = [];
  assert.deepEqual(short(apps("payments: checkout\n{product-api-refunds: checkout}\nNot A Name: x\n", line => said.push(line))), ["payments to payments"]);
  assert.deepEqual(said, ["company-org has a line that this program can't read, so nothing comes for it: {product-api-refunds: checkout}", "company-org has a line that this program can't read, so nothing comes for it: Not A Name: x"]);
});

test("a line that says it was another app brings nothing of that app", () =>
  assert.deepEqual(short(apps("product-api-evil: {team: merchants, was: app-api-payments}\nproduct-api-tool: {team: merchants, was: pave}\n", nobody)), [...each("api", "evil"), ...each("api", "tool")]));

test("Two repositories for one app: nothing comes for it until company-org names one, and all others go on", () => {
  for (const [first, second, app] of [["product-api-loyalty", "product-web-loyalty", "loyalty"], ["product-api-payments", "app-api-payments", "payments"]]) {
    const said: string[] = [];
    assert.deepEqual(short(apps(`${first}: merchants\nproduct-api-refunds: checkout\n${second}: checkout\n`, line => said.push(line))), each("api", "refunds"));
    assert.deepEqual(said, [`company-org names two repositories for ${app}, ${first} and ${second}, so nothing comes for it until one is left`]);
  }
});

test("nothing that is called like one of our own programs comes in as an app", () => {
  const ours = own(readFileSync(new URL("../../repositories.txt", import.meta.url), "utf8")).map(line => line.to.slice(11)).filter(name => !name.startsWith("images/"));
  assert.ok(ours.length > 10);
  for (const name of ours) assert.deepEqual(apps(`${name}: platform\n${appRepository("api", name)}: merchants\n`, nobody), [], `the shared words do not know that ${name} is ours`);
});

test("our own list holds copies and tools, and nobody else's images", () =>
  assert.deepEqual(short(own("# copies\npavedroads/images/nats\npavedroads/outward # a tool\nsomebody/else\n\n")), ["images/nats to images/nats", "outward to outward"]));

test("while GitHub is silent the last list counts, and also when it sends something else", async t => {
  let status = 200, sends = list;
  const server = createServer((_, answer) => { answer.statusCode = status; answer.end(sends); }).listen(0, "127.0.0.1");
  t.after(() => { server.closeAllConnections(); server.close(); });
  await new Promise(done => server.once("listening", done));
  const org = new Org(`http://127.0.0.1:${(server.address() as { port: number }).port}`);
  assert.equal((await org.apps(nobody)).length, 11);
  status = 503;
  await assert.rejects(org.apps(nobody), /503/);
  status = 200; sends = "<html>a moment, please</html>\n";
  await assert.rejects(org.apps(nobody), /names no app/);
  assert.equal(org.known.length, 11);
});

test("our store waits for a slow layer as long as the filler does", () => {
  // Without a word about it, the store hangs up after 60 seconds. The filler passes a layer on as it comes from GitHub, so a large one never arrived over a slow line.
  // Both are needed: the time to write counts from the first line of the call on, so with only the first one the whole layer is sent, and no answer comes.
  const patience = readFileSync(new URL("../registry.ts", import.meta.url), "utf8").match(/headers, signal: AbortSignal\.timeout\(([\d_]+)\)/)?.[1]?.replaceAll("_", "");
  const { readTimeout, writeTimeout } = JSON.parse(readFileSync(new URL("../../signed.json", import.meta.url), "utf8")).http, long = `${Number(patience) / 60_000}m`;
  assert.deepEqual([readTimeout, writeTimeout], [long, long]);
});
