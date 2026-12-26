// Which images our store brings: the lines of stores/repositories.txt, and those of each app that `company-org` names.
import { appOf, namesOf } from "../../words.js";
import type { Line } from "./fill.ts";

/** The apps in company-org/repositories.yaml. GitHub names an image after the repository that made it, our store after the app: whatever a repository is called, nothing in a cluster changes.
 *  `product-api-payments: checkout` brings what lies under every name that this repository has had (`namesOf`), all of it as payments: what was built then may have to start again.
 *  An app has one repository. While `company-org` names two, nobody knows whose images are the right ones, so none comes. */
export function apps(text: string, say: (line: string) => void): Line[] {
  const found: string[] = [], lines: Line[] = [];
  for (const line of text.replace(/(^|\s)#.*$/gm, "").split(/\r?\n/)) {
    const repository = line.match(/^["']?([\w.-]+)["']? *:/)?.[1];
    if (repository) found.push(repository);
    else if (found.length > 0 && /^(\s|\}|$)/.test(line)) continue;      // more about the same repository
    else if (line !== "" && line !== "---") say(`company-org has a line that this program can't read, so nothing comes for it: ${line}`);
  }
  for (const repository of found) {
    const app = appOf(repository);
    if (!app) continue;
    const [first, second] = new Set(found.filter(name => appOf(name) === app));
    if (second) { if (repository === first) say(`company-org names two repositories for ${app}, ${first} and ${second}, so nothing comes for it until one is left`); continue; }
    for (const name of namesOf(repository)) lines.push({ from: `pavedroads/${name}`, to: `pavedroads/${app}` });
  }
  return lines;
}

export const own = (text: string): Line[] => text.split("\n").map(line => line.replace(/#.*/, "").trim()).filter(line => /^pavedroads\/[a-z0-9/._-]+$/.test(line)).map(name => ({ from: name, to: name }));

/** The list of `company-org` over the internet. When GitHub does not answer, or sends something that names no app, the last one counts. */
export class Org {
  readonly address: string;
  known: Line[] = [];
  constructor(address: string) { this.address = address; }

  async apps(say: (line: string) => void): Promise<Line[]> {
    const answer = await fetch(this.address, { signal: AbortSignal.timeout(20_000) });
    if (!answer.ok) throw new Error(`${this.address}: ${answer.status}`);
    const said: string[] = [], lines = apps(await answer.text(), line => said.push(line));
    if (lines.length === 0) throw new Error(`${this.address} names no app`);
    for (const line of said) say(line);
    return this.known = lines;
  }
}
