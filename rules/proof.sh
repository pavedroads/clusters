#!/usr/bin/env bash
# proof.sh CONTEXT: does the Kyverno in this cluster check a signature of GitHub without the internet?
# It asks with a public image of somebody else, so it works before we have signed anything. The pods are only shown to the cluster (--dry-run=server).
# First: ./up signed_store, rules/up kyverno, and
#   docker exec filler /nodejs/bin/node /app/filler/bring.ts ghcr.io/kyverno/test-images/cosign@sha256:d83c5ae586a555ce51bcd693529193548a34b0242ef07e8415b95da3e1302371 pavedroads/public-test
set -euo pipefail
cd "$(dirname "$0")"
k=(kubectl --context "$1"); bad=0
image=store.pavedroads.internal/pavedroads/public-test@sha256:d83c5ae586a555ce51bcd693529193548a34b0242ef07e8415b95da3e1302371
root=$(jq -c . trust/trusted_root.json | jq -Rs 'rtrimstr("\n")')
trap '"${k[@]}" delete imagevalidatingpolicies proof-right proof-version proof-branch proof-owner --ignore-not-found > /dev/null; "${k[@]}" delete namespace proof-right proof-version proof-branch proof-owner --ignore-not-found --wait=false > /dev/null' EXIT

rule() { # rule NAME SIGNER BRANCH OWNER
  "${k[@]}" create namespace "proof-$1" --dry-run=client -o yaml | "${k[@]}" apply -f - > /dev/null
  "${k[@]}" apply --server-side -f - > /dev/null <<YAML
apiVersion: policies.kyverno.io/v1
kind: ImageValidatingPolicy
metadata:
  name: proof-$1
spec:
  validationActions: [Deny]
  failurePolicy: Fail
  evaluation: {background: {enabled: false}}
  webhookConfiguration: {timeoutSeconds: 15}
  autogen: {podControllers: {controllers: []}}
  validationConfigurations: {mutateDigest: false, verifyDigest: true, required: true}
  matchConstraints:
    namespaceSelector:
      matchExpressions:
        - {key: kubernetes.io/metadata.name, operator: In, values: [proof-$1]}
    resourceRules:
      - {apiGroups: [''], apiVersions: [v1], operations: [CREATE], resources: [pods]}
  matchImageReferences:
    - glob: 'store.pavedroads.internal/**'
  attestations:
    - name: record
      intoto: {type: https://slsa.dev/provenance/v1}
  attestors:
    - name: signer
      cosign:
        keyless:
          identities:
            - issuer: https://token.actions.githubusercontent.com
              subjectRegExp: '$2'
          additionalExtensions:
            sourceRepositoryOwnerIdentifier: '$4'
            sourceRepositoryRef: $3
            buildTrigger: push
            runnerEnvironment: github-hosted
        trustedRoot: {value: $root}
  validations:
    - expression: images.containers.all(i, verifyAttestationSignatures(i, attestations.record, [attestors.signer]) > 0)
      message: "proof: no record of this signer."
YAML
}
right='^https://github\.com/kyverno/test-images/\.github/workflows/cosign\.yml@refs/heads/main$'
rule right "$right" refs/heads/main 68448710
rule version '^https://github\.com/kyverno/test-images/\.github/workflows/cosign\.yml@refs/tags/(v1\.0\.0)$' refs/heads/main 68448710
rule branch "$right" refs/heads/other 68448710
rule owner "$right" refs/heads/main 372887418
"${k[@]}" wait imagevalidatingpolicies proof-right proof-version proof-branch proof-owner --for=jsonpath='{.status.conditionStatus.ready}'=true --timeout=120s > /dev/null

for name in right version branch owner; do
  said=$("${k[@]}" -n "proof-$name" run try --image="$image" --restart=Never --dry-run=server 2>&1) && got=starts || got=refused
  want=refused; if [ $name = right ]; then want=starts; fi
  case "$name $got $said" in
    "right starts "* | *" refused "*"proof: no record of this signer"*) echo "ok   $name: $got" ;;
    *) echo "BAD  $name: $got, expected: $want. $(head -c 600 <<< "$said")"; bad=1 ;;
  esac
done
exit $bad
