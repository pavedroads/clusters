#!/usr/bin/env bash
# start-images.sh CONTEXT NAMESPACE...: every image that runs or will run in these namespaces, word for word as the pods name it. Also what a chart starts only once, when it is installed.
# For the list rules/start-images/<cluster>.txt. Read what it prints before you put it there: whatever stands on that list starts without a signature.
set -euo pipefail
c=$1; shift
images() { jq -r '(.items // [.])[] | (.spec.jobTemplate.spec.template.spec? // .spec.template.spec? // .spec) | (.containers[]?, .initContainers[]?) | .image'; }
{
  for n in "$@"; do
    kubectl --context "$c" -n "$n" get pods,deployments,statefulsets,daemonsets,cronjobs,jobs -o json < /dev/null | images
    helm --kube-context "$c" -n "$n" list -q < /dev/null | while read -r name; do
      helm --kube-context "$c" -n "$n" get hooks "$name" < /dev/null | kubectl --context "$c" -n "$n" create --dry-run=client -o json -f - 2>/dev/null | jq 'select(.metadata.annotations["helm.sh/hook"] | test("^test") | not)' | images || true
    done
  done
  # k3s makes a pod of its own for each volume on the node, and removes it again.
  kubectl --context "$c" -n kube-system get configmap local-path-config --ignore-not-found -o json < /dev/null | jq -r '.data["helperPod.yaml"] // ""' | sed -n 's/^ *image: *"\{0,1\}\([^" ]*\).*/\1/p'
} | sort -u
