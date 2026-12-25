#!/usr/bin/env bash
# would-start.sh CONTEXT [FILE...]: would everything that runs in this cluster start again right now? And everything that these files and the installed charts would start?
# Changes nothing: every pod is only shown to the cluster once more. Rules that only warn (rules/up try) count here like rules that refuse.
# Prints what would be refused, and why. Ends with 1 when there is something.
set -uo pipefail
c=$1; shift; bad=0; all=0; k=(kubectl --context "$c")
show() { # show any|rule: reads pods, one on a line. "rule": only a no of our own rules counts, because a pod that never ran may lack something else
  local pod said right
  while read -r pod; do
    all=$((all + 1)); right=yes
    # A full room says nothing about the check: Kubernetes counts last, after every rule has answered. The pod that runs there leaves its place first.
    said=$("${k[@]}" create --dry-run=server -f - <<< "$pod" 2>&1 > /dev/null) || { [ "$1" = rule ] || grep -q 'is forbidden: exceeded quota: ' <<< "$said" || right=no; }
    if [ $right = no ] || grep -q SEC-01 <<< "$said"; then bad=$((bad + 1)); printf '%s\n    %s\n' "$(jq -r '.metadata.namespace + "/" + .metadata.name' <<< "$pod")" "$(head -c 600 <<< "$said")"; fi
  done
}
# Whatever makes pods, turned into the pod that it would make. The account stays away: some charts make it only for the moment.
pods() {
  "${k[@]}" "$@" create --dry-run=client -o json -f - 2>/dev/null | jq -c '(.items // [.])[] | . as $it | (.spec.jobTemplate.spec.template? // .spec.template?) | select(.spec.containers?)
    | {apiVersion: "v1", kind: "Pod", metadata: {name: ("new-" + $it.metadata.name)[0:63] | sub("[-.]+$"; ""), namespace: $it.metadata.namespace, labels: .metadata.labels}, spec: (.spec | del(.serviceAccountName, .serviceAccount) | .automountServiceAccountToken = false)}'
}

show any < <("${k[@]}" get pods --all-namespaces --field-selector status.phase=Running -o json | jq -c '.items[]
  | {apiVersion: "v1", kind: "Pod", metadata: {name: ("again-" + .metadata.name)[0:63] | sub("[-.]+$"; ""), namespace: .metadata.namespace, labels: .metadata.labels}, spec: (.spec | del(.nodeName, .ephemeralContainers))}')
runs=$all
show rule < <(
  for file; do pods < "$file"; done
  helm --kube-context "$c" list --all-namespaces -o json | jq -r '.[] | .namespace + " " + .name' | while read -r space name; do      # the hooks too: programs that run once, when a chart is installed
    { helm --kube-context "$c" -n "$space" get manifest "$name"; echo ---; helm --kube-context "$c" -n "$space" get hooks "$name"; } < /dev/null | pods -n "$space"
  done)
echo "$runs pods that run and $((all - runs)) that files and charts would start looked at, $bad would be refused"
[ "$bad" = 0 ] && [ "$runs" != 0 ] && [ "$all" != "$runs" ]
