// Which images our store brings: the lines of stores/repositories.txt, and one image for each app that `org` names.

/** The apps in org/repositories.yaml. A repository of ours that is no app stands in stores/repositories.txt when it has an image, so here it does no harm: nothing is found. */
export const apps = (text: string): string[] => text.split("\n").map(line => line.match(/^([a-z0-9][a-z0-9-]*): *\S/)?.[1]).filter(name => name !== undefined && !name.startsWith("team-")).map(name => `pavedroads/${name}`);

export const own = (text: string): string[] => text.split("\n").map(line => line.replace(/#.*/, "").trim()).filter(line => /^pavedroads\/[a-z0-9/._-]+$/.test(line));

/** The list of `org` over the internet. When GitHub does not answer, the last one counts. */
export class Org {
  readonly address: string;
  known: string[] = [];
  constructor(address: string) { this.address = address; }

  async apps(): Promise<string[]> {
    const answer = await fetch(this.address, { signal: AbortSignal.timeout(20_000) });
    if (!answer.ok) throw new Error(`${this.address}: ${answer.status}`);
    this.known = apps(await answer.text());
    return this.known;
  }
}
