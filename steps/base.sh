# What OpenRiti stands on: Gateway API, certificates, gateways, and secret values that come from a store.
one_base() {
  local ns=openriti-data-plane what=data-plane
  if [ "$1" = platform ]; then ns=openriti-control-plane; what=platform; fi
  k "$1" apply --server-side -f crds/gateway-api-v1.5.1.yaml >/dev/null
  k "$1" apply -f "openriti/namespaces-$what.yaml"
  chart "$1" cert-manager cert-manager cert-manager -f base/values-cert-manager.yaml --wait --timeout 15m
  chart "$1" "$ns" kgateway-crds kgateway-crds
  chart "$1" "$ns" kgateway kgateway -f base/values-kgateway.yaml --wait --timeout 15m
  sed "s/COPIES/$(k "$1" get nodes -o name | wc -l)/" "gateway/$what.yaml" | k "$1" apply -f -
  if [ "$1" != platform ]; then chart "$1" external-secrets external-secrets external-secrets -f base/values-external-secrets.yaml --wait --timeout 15m; fi
}
base() { echo "$GATEWAY_API_SUM  crds/gateway-api-v1.5.1.yaml" | sha256sum -c --quiet; each one_base "${CLUSTERS[@]}"; }
