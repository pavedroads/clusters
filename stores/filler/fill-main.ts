// node filler/fill-main.ts: reads its settings from the environment, asks once a minute, and never gives up.
import { readFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { type Seen, round } from "./fill.ts";
import { Registry } from "./registry.ts";
import { Org, own } from "./repositories.ts";

const need = (name: string): string => process.env[name] ?? (() => { throw new Error(`${name} is not set`); })();
const password = readFileSync(need("STORE_PASSWORD_FILE"), "utf8").trim();
const way = { from: new Registry("https://ghcr.io"), to: new Registry(need("STORE"), { user: "filler", password }), machines: ["linux/amd64"] };
const org = new Org(need("ORG_LIST")), seen: Seen = new Map(), empty = new Set<string>();

for (;;) {
  let bad = 0;
  const say = (line: string): void => { bad++; console.error(line); };
  const apps = await org.apps().catch(error => { say(`the list of apps: ${(error as Error).message}. The last one counts`); return org.known; });
  for (const repo of new Set([...own(readFileSync(need("REPOSITORIES"), "utf8")), ...apps])) {
    try {
      bad += (await round(way, repo, seen, Date.now(), line => console.log(line))).failed;
      empty.delete(repo);
    } catch (error) {
      // GitHub answers "no" for an image that nobody has pushed yet. That is said once, and is nothing bad.
      if (!/\b40[134]\b/.test((error as Error).message)) say(`${repo}: ${(error as Error).message}`);
      else if (!empty.has(repo)) console.log(`${repo}: no image yet`);
      empty.add(repo);
    }
  }
  console.log(JSON.stringify({ round: new Date().toISOString(), images: seen.size, bad }));
  if (process.argv.includes("--once")) process.exit(bad ? 1 : 0);
  await wait(60_000);
}
