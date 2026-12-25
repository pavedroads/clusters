// The 24 cases of the last check, in a real cluster. Nothing starts: each pod is only shown to the cluster (--dry-run=server), and Kyverno and Kubernetes answer as they would.
//   CASES=cases.json node --test rules/test/last-check.test.ts
// Each case is asked twice, because an answer that was kept could be another one. Then once more with the internet off.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

type Cases = { context: string; organisation: string; app: string; running: string; images: Record<"ours" | "stranger" | "copiedWorkflow" | "oldVersion" | "otherBranch" | "preview" | "wrongPermit" | "noPermit" | "blocked", string>; copy: string; base: string };
const it = JSON.parse(readFileSync(process.env.CASES ?? "cases.json", "utf8")) as Cases, STORE = `store.pavedroads.internal/${it.organisation}`;
const cell = `dp-${it.organisation}-${it.app.slice(0, 13)}-production-${createHash("sha256").update(`dp-${it.organisation}-${it.app}-production`).digest("hex").slice(0, 8)}`;

const kubectl = (args: string[], input?: object): { ok: boolean; said: string } => {
  const { status, stdout, stderr } = spawnSync("kubectl", ["--context", it.context, "--namespace", cell, ...args], { input: input && JSON.stringify(input), encoding: "utf8", timeout: 60_000 });
  return { ok: status === 0, said: `${stdout}${stderr}` };
};
const start = (image: string, container: object = {}, spec: object = {}): { ok: boolean; said: string } => kubectl(["create", "--dry-run=server", "-f", "-"], {
  apiVersion: "v1", kind: "Pod", metadata: { name: "last-check" },
  spec: {
    securityContext: { runAsNonRoot: true, runAsUser: 65532, seccompProfile: { type: "RuntimeDefault" } }, ...spec,
    containers: [{ name: "main", image, securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: ["ALL"] } }, ...container }],
  },
});
const app = (image: keyof Cases["images"]): string => `${STORE}/${it.app}@${it.images[image]}`;
const add = (image: string): { ok: boolean; said: string } => kubectl(["patch", "pod", it.running, "--subresource=ephemeralcontainers", "--type=strategic", "--dry-run=server", "--patch-file=/dev/stdin"],
  { spec: { ephemeralContainers: [{ name: "look-1", image, targetContainerName: "main" }] } });

const passAt = { volumeMounts: [{ name: "passes", mountPath: "/run/passes", readOnly: true }] };
const passFor = (audience?: string): object => ({ automountServiceAccountToken: false, volumes: [{ name: "passes", projected: { sources: [{ serviceAccountToken: { path: "payments", expirationSeconds: 3600, ...(audience ? { audience } : {}) } }] } }] });

const cases: [string, () => { ok: boolean; said: string }, RegExp | "starts"][] = [
  ["ours, with a permit for here", () => start(app("ours"), { args: ["api"] }), "starts"],
  ["our copy of somebody else's program, named in the package", () => start(it.copy), "starts"],
  ["a stranger's image with a stranger's record", () => start(app("stranger")), /no build record of ours/],
  ["signed by a changed copy of our workflow", () => start(app("copiedWorkflow")), /no build record of ours/],
  ["signed by an old version of our workflow", () => start(app("oldVersion")), /no build record of ours/],
  ["made from another branch", () => start(app("otherBranch")), /no build record of ours|another branch/],
  ["made for a preview", () => start(app("preview")), /no build record of ours/],
  ["a bare base", () => start(it.base), /does not run by itself/],
  ["with a permit for another place", () => start(app("wrongPermit")), /the permit names another/],
  ["without a permit", () => start(app("noPermit")), /nobody said yes/],
  ["blocked by Security, although somebody said yes to it", () => start(app("blocked")), /Security blocked this image/],
  ["with another start command", () => start(app("ours"), { command: ["/nodejs/bin/node", "-e", "1"] }), /the command it was signed with/],
  ["with a setting that loads other code", () => start(app("ours"), { env: [{ name: "NODE_OPTIONS", value: "--require /tmp/x.js" }] }), /load other code/],
  ["with such a setting put together from two halves", () => start(app("ours"), { envFrom: [{ prefix: "NODE_", configMapRef: { name: "any" } }] }), /under their own names/],
  ["with such a setting in the program that runs first", () => start(app("ours"), {}, { initContainers: [{ name: "x", image: app("ours"), envFrom: [{ prefix: "NODE_", configMapRef: { name: "any" } }] }] }), /under their own names/],
  ["a Secret that Kubernetes fills with a pass for the cluster", () => kubectl(["create", "--dry-run=server", "-f", "-"], { apiVersion: "v1", kind: "Secret", type: "kubernetes.io/service-account-token", metadata: { name: "last-check", annotations: { "kubernetes.io/service-account.name": "default" } } }), /no pass for the cluster itself/],
  ["in a cell that somebody changed by hand", () => start(app("ours"), {}, { initContainers: [{ name: "x", image: app("noPermit") }] }), /nobody said yes/],
  ["with a container that was added later", () => add(app("ours")), /nothing may be added/],
  ["with a wait before it stops", () => start(app("ours"), { lifecycle: { preStop: { sleep: { seconds: 10 } } } }), "starts"],
  ["with a command before it stops", () => start(app("ours"), { lifecycle: { preStop: { exec: { command: ["/nodejs/bin/node"] } } } }), /no command beside the program/],
  ["with a pass for another app", () => start(app("ours"), passAt, passFor("payments")), "starts"],
  ["with a pass for the cluster itself", () => start(app("ours"), passAt, passFor("k3s")), /never for the cluster itself/],
  ["with a pass that names nobody", () => start(app("ours"), passAt, passFor()), /never for the cluster itself/],
  ["with files from an image", () => start(app("ours"), {}, { volumes: [{ name: "x", image: { reference: app("ours") } }] }), /files out of an image/],
];

describe("what may start in production", () => {
  for (const [what, ask, expected] of cases) test(`${expected === "starts" ? "starts" : "is refused"}: ${what}`, () => {
    for (const time of ["first", "second"]) {
      const { ok, said } = ask();
      if (expected === "starts") assert.ok(ok, `${time} time: ${said}`);
      else { assert.equal(ok, false, `${time} time: it was let in`); assert.match(said, expected, `${time} time`); }
    }
  });
});
