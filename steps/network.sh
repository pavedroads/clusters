# Cilium in "nonprod" and "production": closed walls, sealed calls between nodes, and figures for each call.
one_network() {
  local more=()
  if k "$1" get crd servicemonitors.monitoring.coreos.com >/dev/null 2>&1; then more=(--set hubble.metrics.serviceMonitor.enabled=true); fi      # the step "collect" brings this kind
  chart "$1" kube-system cilium cilium -f cilium/values.yaml "${more[@]}"
  k "$1" -n kube-system rollout status ds/cilium ds/cilium-envoy --timeout=900s
  k "$1" -n kube-system rollout status deploy/cilium-operator deploy/hubble-relay --timeout=600s
  k "$1" wait node --all --for=condition=Ready --timeout=300s
}
network() { each one_network "${PLANES[@]}"; k platform wait node --all --for=condition=Ready --timeout=300s; }
