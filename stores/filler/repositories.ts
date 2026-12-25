// Which images our store brings: the lines of stores/repositories.txt, and those of each app that `org` names.
import { appOf } from "../../words.js";
import type { Line } from "./fill.ts";

/** The apps in org/repositories.yaml. GitHub names an image after the repository that made it, our store after the app: whatever a repository is called, nothing in a cluster changes.
 *  `app-api-payments: {team: checkout, was: payments}` brings what lies under app-api-payments and under payments, both as payments. `was` counts only when it is the same app, or somebody could bring the images of another one.
 *  An app has one repository. While `org` names two, nobody knows whose images are the right ones, so none comes. */
export function apps(text: string, say: (line: string) => void): Line[] {
  const found: { repository: string; about: string }[] = [], lines: Line[] = [];
  for (const line of text.replace(/(^|\s)#.*$/gm, "").split(/\r?\n/)) {
    const [, repository, about = ""] = line.match(/^["']?([\w.-]+)["']? *:(.*)$/) ?? [], last = found.at(-1);
    if (repository) found.push({ repository, about });
    else if (/^(\s|\}|$)/.test(line) && last) last.about += ` ${line}`;      // more about the same repository
    else if (line !== "" && line !== "---") say(`org has a line that this program can't read, so nothing comes for it: ${line}`);
  }
  for (const { repository, about } of found) {
    const app = appOf(repository), was = about.match(/\bwas["']? *: *["']?([\w.-]+)/)?.[1];
    if (!app) continue;
    const [first, second] = new Set(found.map(line => line.repository).filter(name => appOf(name) === app));
    if (second) { if (repository === first) say(`org names two repositories for ${app}, ${first} and ${second}, so nothing comes for it until one is left`); continue; }
    if (was && appOf(was) !== app) say(`org says that ${repository} was ${was}. That is another app, so nothing is brought from there`);
    for (const name of [repository, ...was && appOf(was) === app ? [was] : []]) lines.push({ from: `pavedroads/${name}`, to: `pavedroads/${app}` });
  }
  return lines;
}

export const own = (text: string): Line[] => text.split("\n").map(line => line.replace(/#.*/, "").trim()).filter(line => /^pavedroads\/[a-z0-9/._-]+$/.test(line)).map(name => ({ from: name, to: name }));

/** The list of `org` over the internet. When GitHub does not answer, or sends something that names no app, the last one counts. */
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
