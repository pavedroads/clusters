# The store of secret values and OpenRiti's data plane in "nonprod" and "production".
account_for_copies() { # where the golden paths look for it
  local e=$1
  jq -nc --arg id "copies-$e" --rawfile secret "$CLUSTERS_SECRETS/files/copies-$e" '{id: $id, secret: $secret}' | shelve "$e" platform/copies once
}

filter_of_link() { # a program between the agent and Kubernetes. It has to stand before the agent is sent to it
  local c=$1
  k "$c" apply -f link/narrow.yaml
  k "$c" -n openriti-data-plane wait certificate/link-filter --for=condition=Ready --timeout=120s
  k "$c" -n openriti-data-plane rollout status deploy/link-filter --timeout=300s
  k "$c" -n openriti-data-plane get secret link-filter-tls -o jsonpath='{.data.tls\.crt}' | base64 -d > "$TMP/filter-ca.$c"
}

one_plane() {
  local c=$1 e more=()
  if [ "$NARROW_LINK" = yes ]; then
    filter_of_link "$c"
    trust "$c" openriti-data-plane --from-file=filter-ca.crt="$TMP/filter-ca.$c" --from-file=kubeconfig=link/kubeconfig
    more=(-f link/values-narrow.yaml)
  else trust "$c" openriti-data-plane; fi
  openbao "$c"
  k "$c" apply -f "openbao/stores-$c.yaml"
  k "$c" wait clustersecretstore --all --for=condition=Ready --timeout=300s
  for e in "${ENVIRONMENTS[@]}"; do if [ "$(home_of "$e")" = "$c" ]; then account_for_copies "$e"; fi; done
  chart "$c" openriti-data-plane openriti-data-plane openriti-data-plane -f "openriti/values-data-plane-$c.yaml" "${more[@]}" --timeout 15m
  k "$c" apply -f gateway/staff.yaml -f link/extra-role.yaml
  if [ "$c" = production ]; then k "$c" apply -f link/data-stays.yaml; fi
  k "$c" -n openriti-data-plane wait deployment --all --for=condition=Available --timeout=900s
}
planes() { each one_plane "${PLANES[@]}"; }
