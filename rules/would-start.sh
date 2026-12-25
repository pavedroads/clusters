#!/usr/bin/env bash
# would-start.sh CONTEXT: would everything that runs in this cluster start again right now? Changes nothing: every pod is only shown to the cluster once more.
# Rules that only warn (rules/up try) count here like rules that refuse.
# Prints what would be refused, and why. Ends with 1 when there is something.
set -uo pipefail
k="kubectl --context $1"; bad=0; all=0
while read -r pod; do
  all=$((all + 1))
  where=$(jq -r '.metadata.namespace + "/" + .metadata.name' <<< "$pod")
  if ! said=$($k create --dry-run=server -f - <<< "$pod" 2>&1 > /dev/null) || grep -q SEC-01 <<< "$said"; then bad=$((bad + 1)); printf '%s\n    %s\n' "$where" "$(head -c 600 <<< "$said")"; fi
done < <($k get pods --all-namespaces --field-selector status.phase=Running -o json | jq -c '.items[]
  | {apiVersion: "v1", kind: "Pod", metadata: {name: ("again-" + .metadata.name)[0:63] | sub("[-.]+$"; ""), namespace: .metadata.namespace, labels: .metadata.labels}, spec: (.spec | del(.nodeName, .ephemeralContainers))}')
echo "$all pods looked at, $bad would be refused"
[ "$bad" = 0 ] && [ "$all" != 0 ]
