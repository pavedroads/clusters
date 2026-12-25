// node filler/bring.ts <registry>/<name>@sha256:<digest> pavedroads/<name>: brings one image with its proofs into our own store by hand, for a test.
// That it lies there means nothing. The clusters look at the proofs.
import { readFileSync } from "node:fs";
import { copyImage } from "./fill.ts";
import { Registry } from "./registry.ts";

const [what = "", name = ""] = process.argv.slice(2), { STORE, STORE_PASSWORD_FILE } = process.env;
const [, host, repo, digest] = what.match(/^([a-z0-9.:-]+)\/(.+)@(sha256:[0-9a-f]{64})$/) ?? [];
if (!host || !/^pavedroads\/[a-z0-9][a-z0-9/._-]*$/.test(name) || !STORE || !STORE_PASSWORD_FILE) throw new Error("bring.ts <registry>/<name>@sha256:<digest> pavedroads/<name>, with STORE and STORE_PASSWORD_FILE set");
const from = new Registry(`https://${host === "docker.io" ? "registry-1.docker.io" : host}`), to = new Registry(STORE, { user: "filler", password: readFileSync(STORE_PASSWORD_FILE, "utf8").trim() });
const way = { from, to, machines: ["linux/amd64"], rename: () => name };
await copyImage(way, repo!, digest!);
const proofs = await from.attached(repo!, digest!);
for (const proof of proofs) await copyImage(way, repo!, proof.digest);
console.log(`${name}@${digest}: the image and ${proofs.length} proofs`);
