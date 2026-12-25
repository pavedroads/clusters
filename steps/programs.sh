# Our own programs: every file of programs/, in the clusters that its first line names.
public_keys() { # with these each cluster signs the passes of its programs. A cluster that is made again has new ones
  local c
  for c in "${CLUSTERS[@]}"; do k "$c" get --raw /openid/v1/jwks | jq --arg c "$c" '{($c): {issuer: "https://kubernetes.default.svc.cluster.local", keys: .keys}}'; done | jq -s add
}

settings_of_pave() { # what Pave's programs may know of this place. Nothing in it is secret
  local ns
  k platform create namespace pave --dry-run=client -o yaml | k platform label --local -f - pod-security.kubernetes.io/enforce=restricted -o yaml | k platform apply -f -
  public_keys > "$TMP/clusters.jwks.json"
  for ns in pave flux-system; do
    k platform -n "$ns" create configmap pave-settings --dry-run=client -o yaml \
      --from-literal="address=http://api.$ADDRESS:$PORT" --from-literal="issuer=http://login.$ADDRESS:$PORT/realms/pavedroads" \
      --from-file=clusters.jwks.json="$TMP/clusters.jwks.json" --from-file=approval.jwks.json=rules/trust/approval.jwks.json | k platform apply -f -
  done
  k platform -n sign-in create configmap approval-keys --from-file=approval.jwks.json=rules/trust/approval.jwks.json --dry-run=client -o yaml | k platform apply -f -
}

programs() {
  local f
  settings_of_pave
  for f in programs/*.yaml; do [ "$f" = programs/portal.yaml ] || program "$f"; done      # the portal belongs to OpenRiti's chart: the step "engine" adds that file
}
