// node rules/render.ts <cluster>.json <folder with trusted_root.json and permit.pub> <out folder> <folder with build-versions.yaml and blocked.yaml> <the files of our own programs...>
// Fills the templates for one cluster. What it can't read is an error, never left out.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { buildHome, componentTypes, longestName, ourThings, plain, programs, takenWords, tools } from "../words.js";

export type Values = {
  cluster: string; organisation: string; owner: string; store: string; environments: string[]; previews: boolean; onlyNamed: boolean;
  start: string[]; platform: string[]; appVersions: string[]; toolVersions: string[]; named: string[]; blocked: string[]; startImages: string[]; starts: string[]; look: string; mounts: string[];
};
const LOADS = "^(LD_.*|_JAVA_OPTIONS|JAVA_TOOL_OPTIONS|JDK_JAVA.*|JDK_AOT.*|JAVA_OPTIONS|JAVA_HOME|CLASSPATH|NODE_OPTIONS|NODE_PATH|NODE_REPL.*|NODE_EXTRA_CA_CERTS|OPENSSL_.*|GCONV_PATH|PATH)$";
const DIGEST = /^sha256:[0-9a-f]{64}$/, VERSION = /^v\d+\.\d+\.\d+$/, NAME = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/;

export function render(template: string, v: Values, trustedRoot: string, permitKey: string): string {
  const all = (list: string[], rule: RegExp, what: string): string[] => list.map(x => { if (!rule.test(x)) throw new Error(`${what}: "${x}" does not fit`); return x; });
  const cel = (list: string[]): string => `[${list.map(x => `'${x}'`).join(", ")}]`;
  // Each version of the shared build signs with the name that its repository had then.
  const builds = (list: string[], file: string): string => { if (list.length === 0) throw new Error("no allowed version"); return all(list, VERSION, "version").map(x => `${buildHome(x)}/.github/workflows/${file}@refs/tags/${x}`.replaceAll(".", "\\.")).join("|"); };
  if (!/^\d+$/.test(v.owner)) throw new Error("owner is GitHub's number of the organisation");
  if (!/^[a-z0-9./-]+@sha256:[0-9a-f]{64}$/.test(v.look)) throw new Error("look: name and digest");
  if (!permitKey.startsWith("-----BEGIN PUBLIC KEY-----")) throw new Error("permit.pub is no public key");
  const root = JSON.stringify(JSON.parse(trustedRoot));
  const fill: Record<string, string> = {
    ORG: all([v.organisation], NAME, "organisation")[0]!, OWNER: v.owner, STORE: all([v.store], NAME, "store")[0]!, STORE_PATTERN: v.store.replaceAll(".", "[.]"),
    START: JSON.stringify(all(v.start, NAME, "namespace")), PLATFORM: JSON.stringify(all(v.platform, NAME, "namespace")), NOT_CELLS: JSON.stringify([...v.start, ...v.platform]),
    APP_BUILDS: builds(v.appVersions, "app.yml"), TOOL_BUILDS: builds(v.toolVersions, "tool.yml"), TRUSTED_ROOT: JSON.stringify(root), PERMIT_KEY: JSON.stringify(permitKey),
    ENVIRONMENTS: JSON.stringify(cel(all(v.environments, NAME, "environment"))), ENVIRONMENT: v.environments[0] ?? "none", PREVIEWS: String(v.previews), NAMED: JSON.stringify(cel(all(v.named, DIGEST, "named"))), ONLY_NAMED: String(v.onlyNamed),
    BLOCKED: cel(all(v.blocked, DIGEST, "blocked")), START_IMAGES: JSON.stringify(cel(v.startImages)), STARTS: JSON.stringify(cel(all(v.starts, /^[a-z0-9.-]+( [A-Za-z0-9._/=-]+)+$/, "starts"))), LOOK: v.look, LOADS, TYPES: componentTypes.join("|"), LONGEST: String(longestName), NOT_APPS: cel([...takenWords, ...tools, ...plain, ...ourThings, ...programs]), MOUNTS: cel(v.mounts), MOUNTS_WORDS: v.mounts.join(" and "),
  };
  const out = template.replace(/\{\{([A-Z_]+)\}\}/g, (_, name: string) => fill[name] ?? (() => { throw new Error(`no value for ${name}`); })());
  return out;
}

/** A text list: one entry a line. What stands behind a # is for people. */
export const lines = (text: string): string[] => text.split("\n").map(l => l.replace(/(^|\s)#.*$/, "").trim()).filter(l => l !== "");

/** Security's two lists, from `security-guardrails`: which versions of the shared build count, and which images start nowhere. */
export function security(versions: string, blocked: string): Pick<Values, "appVersions" | "toolVersions" | "blocked"> {
  const line = (name: string): string[] => {
    const found = versions.match(new RegExp(`^${name}: *\\[([^\\]]*)\\] *(#.*)?$`, "m"));
    if (!found) throw new Error(`build-versions.yaml has no line "${name}: [v1.0.0]"`);
    return found[1]!.split(",").map(x => x.trim()).filter(x => x !== "");
  };
  return { appVersions: line("app"), toolVersions: line("tool"), blocked: lines(blocked).map(l => l.match(/^- *(sha256:[0-9a-f]{64})$/)?.[1] ?? (() => { throw new Error(`blocked.yaml: "${l}" is no line like "- sha256:..."`); })()) };
}

/** Our own programs. Their files name each one by its digest, so a new version needs no second line here. Where the cluster itself starts, the whole name counts. Beside the apps the digest does. */
/** `running` says what runs there right now, "namespace image" on a line. Between a new list and the new program the older one could not start again, so it stays on the list until the next time. */
export function ours(files: string[], cluster: string, start: string[], running: string[] = []): Pick<Values, "startImages" | "named"> {
  const startImages = new Set<string>(), named = new Set<string>(), names = new Set<string>(), spaces = new Set(start), nameOf = (image: string): string => image.split("@")[0]!.replace(/:[^/]*$/, "");
  for (const text of files) {
    const places = text.match(/^# clusters: (.+)$/m)?.[1]?.split(" ") ?? [];
    if (!places.includes(cluster)) continue;
    // The portal is only a part of somebody else's chart, so its file says "repository" and "tag" and names no namespace. It stands where the cluster itself starts.
    for (const [, name, tag] of text.matchAll(/^ *repository: *(\S+)\n *tag: *(\S+)$/gm)) {
      if (!DIGEST.test(tag!.split("@")[1] ?? "")) throw new Error(`${name}:${tag}: a program of ours is named by its digest`);
      startImages.add(`${name}:${tag}`); names.add(name!);
    }
    for (const one of text.split(/^---$/m)) {
      const space = one.match(/^(?:metadata: *\{.*\b|  )namespace: *([a-z0-9-]+)/m)?.[1];
      for (const [, image] of one.matchAll(/^ *(?:- )?image: *["']?([^"'\s]+)/gm)) {
        const digest = image!.split("@")[1] ?? "";
        if (!DIGEST.test(digest) || !space) throw new Error(`${image}: a program of ours is named by its digest, in a namespace`);
        if (start.includes(space)) startImages.add(image!); else named.add(digest);
        names.add(nameOf(image!)); spaces.add(space);
      }
    }
  }
  for (const [space, image] of running.map(line => line.split(" ") as [string, string])) {
    const digest = image.split("@")[1] ?? "";
    if (!names.has(nameOf(image)) || !spaces.has(space) || !DIGEST.test(digest)) continue;      // not a program that our files bring here
    if (start.includes(space)) startImages.add(image); else named.add(digest);
  }
  return { startImages: [...startImages], named: [...named] };
}

if (import.meta.main) {
  const [file, trust, to, guardrails, ...programs] = process.argv.slice(2), here = import.meta.dirname, from = `${here}/templates`;
  const read = (path: string): string => readFileSync(path, "utf8"), list = (path: string): string[] => existsSync(path) ? lines(read(path)) : [];
  const own = JSON.parse(read(file!)) as Values;
  const values: Values = { ...own, ...security(read(`${guardrails}/build-versions.yaml`), read(`${guardrails}/blocked.yaml`)), startImages: list(`${here}/start-images/${own.cluster}.txt`), named: list(`${here}/named/${own.cluster}.txt`) };
  const mine = ours(programs.map(read), own.cluster, own.start, list(`${trust}/running.txt`));
  values.startImages.push(...mine.startImages); values.named.push(...mine.named);
  mkdirSync(to!, { recursive: true });
  for (const name of readdirSync(from).sort()) {
    if (name === "sec-01-permit.yaml" && values.cluster !== "production") continue;
    if (name === "sec-01-tools.yaml" && values.platform.length === 0) continue;      // no namespace of our own tools here
    writeFileSync(`${to}/${name}`, render(read(`${from}/${name}`), values, read(`${trust}/trusted_root.json`), read(`${trust}/permit.pub`)));
    console.log(`${to}/${name}`);
  }
}
