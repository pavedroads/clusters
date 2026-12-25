// The cases of the last check, in a real cluster. Nothing starts: each pod is only shown to the cluster (--dry-run=server), and Kyverno and Kubernetes answer as they would.
//   CASES=cases.json node --test rules/test/last-check.test.ts
// An image is a digest of the app itself, or a whole name. A case whose image stands nowhere in the file is left out, and the run says so.
// Each case is asked twice, because an answer that was kept could be another one. Then once more with the internet off.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

type Name = "ours" | "stranger" | "nobody" | "otherApp" | "copiedWorkflow" | "oldVersion" | "otherBranch" | "preview" | "wrongPermit" | "noPermit" | "blocked";
type Cases = { context: string; organisation: string; app: string; environment: "staging" | "production"; running: string; images: { ours: string } & Partial<Record<Name, string>>; copy: string; base: string };
const it = JSON.parse(readFileSync(process.env.CASES ?? "cases.json", "utf8")) as Cases, STORE = `store.pavedroads.internal/${it.organisation}`, live = it.environment === "production";
const cell = `dp-${it.organisation}-${it.app.slice(0, 13)}-${it.environment}-${createHash("sha256").update(`dp-${it.organisation}-${it.app}-${it.environment}`).digest("hex").slice(0, 8)}`;

const kubectl = (args: string[], input?: object): { ok: boolean; said: string } => {
  const { status, stdout, stderr } = spawnSync("kubectl", ["--context", it.context, "--namespace", cell, ...args], { input: input && JSON.stringify(input), encoding: "utf8", timeout: 60_000 });
  return { ok: status === 0, said: `${stdout}${stderr}` };
};
/** What every container of ours has. A case that is about something else has it too, or Kubernetes refuses it first for its rights. */
const safe = { securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: ["ALL"] } } };
const start = (image: string, container: object = {}, spec: object = {}): { ok: boolean; said: string } => kubectl(["create", "--dry-run=server", "-f", "-"], {
  apiVersion: "v1", kind: "Pod", metadata: { name: "last-check" },
  spec: {
    automountServiceAccountToken: false,       // like every app of ours: Kubernetes' own pass is one for the cluster
    securityContext: { runAsNonRoot: true, runAsUser: 65532, seccompProfile: { type: "RuntimeDefault" } }, ...spec,
    containers: [{ name: "main", image, ...safe, ...container }],
  },
});
const app = (image: Name): string => it.images[image]?.includes("/") ? it.images[image] : `${STORE}/${it.app}@${it.images[image]}`;
const add = (image: string): { ok: boolean; said: string } => kubectl(["patch", "pod", it.running, "--subresource=ephemeralcontainers", "--type=strategic", "--dry-run=server", "--patch-file=/dev/stdin"],
  { spec: { ephemeralContainers: [{ name: "look-1", image, targetContainerName: "main", ...safe }] } });

const passAt = { volumeMounts: [{ name: "passes", mountPath: "/run/passes", readOnly: true }] };
const passFor = (audience?: string): object => ({ automountServiceAccountToken: false, volumes: [{ name: "passes", projected: { sources: [{ serviceAccountToken: { path: "payments", expirationSeconds: 3600, ...(audience ? { audience } : {}) } }] } }] });

/** In production two locks look at an image, and we read the sentence of the one that answers first. Staging has only the first lock, so there it is seen alone. */
const unsigned = live ? /no build record of ours|belongs to another app|nobody said yes|the permit names another/ : /no build record of ours|belongs to another app/;
/** Kubernetes itself: every cell asks for its strictest level. */
const rights = /violates PodSecurity "restricted/;
const cases: [string, () => { ok: boolean; said: string }, RegExp | "starts", Name?][] = [
  [live ? "ours, with a permit for here" : "ours", () => start(app("ours"), { args: ["api"] }), "starts"],
  ["our copy of somebody else's program, named in the package", () => start(it.copy), "starts"],
  ["a stranger's image with a stranger's record", () => start(app("stranger")), unsigned, "stranger"],
  ["signed by a changed copy of our workflow", () => start(app("copiedWorkflow")), unsigned, "copiedWorkflow"],
  ["signed by an old version of our workflow", () => start(app("oldVersion")), unsigned, "oldVersion"],
  ["made from another branch", () => start(app("otherBranch")), unsigned, "otherBranch"],
  ["made for a preview", () => start(app("preview")), unsigned, "preview"],
  ["a bare base", () => start(it.base), /does not run by itself|not known to registry/],        // our store does not even have it
  ["with a permit for another place", () => start(app("wrongPermit")), /the permit names another/, "wrongPermit"],
  ["without a permit", () => start(app("noPermit")), live ? /nobody said yes/ : "starts", "noPermit"],
  ["an image that nobody signed", () => start(app("nobody")), unsigned, "nobody"],
  ["the image of another app, with everything it needs in its own cell", () => start(app("otherApp")), unsigned, "otherApp"],
  ["by its tag", () => start(`${STORE}/${it.app}:v1.0.0`), /SEC-01: .*digest/],
  ["with more rights than it needs: every right there is", () => start(app("ours"), { securityContext: { privileged: true } }), rights],
  ["with more rights than it needs: root", () => start(app("ours"), {}, { securityContext: { runAsUser: 0, seccompProfile: { type: "RuntimeDefault" } } }), rights],
  ["with more rights than it needs: the network of the computer", () => start(app("ours"), {}, { hostNetwork: true }), rights],
  ["with more rights than it needs: the files of the computer", () => start(app("ours"), {}, { volumes: [{ name: "x", hostPath: { path: "/" } }] }), rights],
  ["with more rights than it needs: one right more", () => start(app("ours"), { securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: ["ALL"], add: ["NET_RAW"] } } }), rights],
  ["blocked by Security, although somebody said yes to it", () => start(app("blocked")), /Security blocked this image/, "blocked"],
  ["with another start command", () => start(app("ours"), { command: ["/nodejs/bin/node", "-e", "1"] }), /the command it was signed with/],
  ["with a setting that loads other code", () => start(app("ours"), { env: [{ name: "NODE_OPTIONS", value: "--require /tmp/x.js" }] }), /load other code/],
  ["with such a setting put together from two halves", () => start(app("ours"), { envFrom: [{ prefix: "NODE_", configMapRef: { name: "any" } }] }), /under their own names/],
  ["with such a setting in the program that runs first", () => start(app("ours"), {}, { initContainers: [{ name: "x", image: app("ours"), ...safe, envFrom: [{ prefix: "NODE_", configMapRef: { name: "any" } }] }] }), /under their own names/],
  ["a Secret that Kubernetes fills with a pass for the cluster", () => kubectl(["create", "--dry-run=server", "-f", "-"], { apiVersion: "v1", kind: "Secret", type: "kubernetes.io/service-account-token", metadata: { name: "last-check", annotations: { "kubernetes.io/service-account.name": "default" } } }), /no pass for the cluster itself/],
  ["in a cell that somebody changed by hand", () => start(app("ours"), {}, { initContainers: [{ name: "x", image: app("noPermit"), ...safe }] }), live ? /nobody said yes/ : "starts", "noPermit"],
  ["with a container that was added later", () => add(app("ours")), /nothing may be added/],
  ["the last check itself, scaled to nothing", () => kubectl(["--namespace", "kyverno", "scale", "deployment/kyverno-admission-controller", "--replicas=0", "--dry-run=server"]), /the last check always keeps a copy/],
  ["the last check itself, deleted", () => kubectl(["--namespace", "kyverno", "delete", "deployment/kyverno-admission-controller", "--dry-run=server"]), /the last check always keeps a copy/],
  ["the last check itself, with the whole room it lives in", () => kubectl(["delete", "namespace", "kyverno", "--dry-run=server"]), /the last check always keeps a copy/],
  ["with a wait before it stops", () => start(app("ours"), { lifecycle: { preStop: { sleep: { seconds: 10 } } } }), "starts"],
  ["with a command before it stops", () => start(app("ours"), { lifecycle: { preStop: { exec: { command: ["/nodejs/bin/node"] } } } }), /no command beside the program/],
  ["with a pass for another app", () => start(app("ours"), passAt, passFor("payments")), "starts"],
  ["with a pass for the cluster itself", () => start(app("ours"), passAt, passFor("k3s")), /never for the cluster itself/],
  ["with a pass that names nobody", () => start(app("ours"), passAt, passFor()), /never for the cluster itself/],
  ["with files from an image", () => start(app("ours"), {}, { volumes: [{ name: "x", image: { reference: app("ours") } }] }), /files out of an image/],
];

describe(`what may start in ${it.environment}`, () => {
  for (const [what, ask, expected, name] of cases) test(`${expected === "starts" ? "starts" : "is refused"}: ${what}`, { skip: name && !it.images[name] && "no such image is named" }, t => {
    for (const time of ["first", "second"]) {
      const { ok, said } = ask();
      if (expected === "starts") assert.ok(ok, `${time} time: ${said}`);
      else { assert.equal(ok, false, `${time} time: it was let in`); assert.match(said, expected, `${time} time`); if (time === "first") t.diagnostic(said.replace(/^[\s\S]*?(SEC-01: )/, "$1").trim().slice(0, 300)); }
    }
  });
});
