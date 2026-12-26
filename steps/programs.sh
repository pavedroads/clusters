# Our own programs: every file of programs/, in the clusters that its first line names.
public_keys() { # with these each cluster signs the passes of its programs. A cluster that is made again has new ones
  local c
  for c in "${CLUSTERS[@]}"; do k "$c" get --raw /openid/v1/jwks | jq --arg c "$c" '{($c): {issuer: "https://kubernetes.default.svc.cluster.local", keys: .keys}}'; done | jq -s add
}

# settings NAMESPACE NAME [kubectl options]    a ConfigMap of ours. Another program may own other lines in it.
settings() { k platform -n "$1" create configmap "$2" "${@:3}" --dry-run=client -o yaml | k platform apply --server-side --force-conflicts --field-manager=clusters -f -; }

what_pave_needs() { # nothing in pave-settings is secret
  k platform create namespace pave --dry-run=client -o yaml | k platform label --local -f - pod-security.kubernetes.io/enforce=restricted -o yaml | k platform apply --server-side -f -
  public_keys > "$TMP/clusters.jwks.json"
  settings pave pave-settings --from-literal="address=http://api.$ADDRESS:$PORT" --from-literal="issuer=http://login.$ADDRESS:$PORT/realms/pavedroads" \
    --from-literal="inside=http://keycloak.sign-in.svc.cluster.local:8080/realms/pavedroads" \
    --from-file=clusters.jwks.json="$TMP/clusters.jwks.json" --from-file=approval.jwks.json=rules/trust/approval.jwks.json
  settings sign-in approval-keys --from-file=approval.jwks.json=rules/trust/approval.jwks.json
  secret platform pave records-copy id=files/records.name secret=files/records      # the copy of every run record goes there. The account can add, and take nothing away
  secret platform pave pave-db-copies id=files/copies-platform.name secret=files/copies-platform      # the same for the copies of Pave's database
  news_key
}

news_key() { # `company-org` locks for Pave what strangers may not read: who was in a team without a line, and each night a copy of the boards. A key that is there stays
  local key=$CLUSTERS_SECRETS/pave/news.pem
  [ -s "$key" ] || ( umask 077; mkdir -p "$(dirname "$key")"; openssl genpkey -algorithm X25519 -out "$key" )
  secret platform pave news-key key=pave/news.pem
  printf 'company-org/settings/pave.pub has to be this, or Pave cannot open it:\n%s\n' "$(openssl pkey -in "$key" -pubout)"
}

key_of_the_staff_door() { # each cluster signs the cookies of its own people. A new key only means that everybody signs in once more
  local c
  for c in "${PLANES[@]}"; do key "staff-door/$c"; secret "$c" openriti-data-plane staff-door "key=staff-door/$c"; done
}

places() { # the clusters of a file
  local all; all=$(sed -n '1s/^# clusters: *//p' "$1")
  [ -n "$all" ] || { echo "$1: the first line has to say where it runs, such as \"# clusters: platform\"" >&2; return 1; }
  echo "$all"
}

ready() { # ready CLUSTER FILE: waits until everything in the file runs
  local kind ns name
  while read -r kind ns name; do
    if [ "$kind" = Cluster ]; then k "$1" -n "$ns" wait "clusters.postgresql.cnpg.io/$name" --for=condition=Ready --timeout=600s; else k "$1" -n "$ns" rollout status "$kind/$name" --timeout=300s; fi
  done < <(k "$1" get -f "$2" -o json | jq -r '(.items // [.])[] | select(.kind | IN("Deployment", "StatefulSet", "DaemonSet", "Cluster")) | "\(.kind) \(.metadata.namespace) \(.metadata.name)"')
}

programs() {
  local f c all=()
  what_pave_needs
  key_of_the_staff_door
  for f in programs/*.yaml; do [ "$f" = programs/portal.yaml ] || all+=("$f"); done      # the portal belongs to OpenRiti's chart: the step "engine" adds that file
  . copies/lib.sh      # was a database lost? It comes back from its copies, and nobody makes an empty one in its place
  for f in "${all[@]}"; do for c in $(places "$f"); do back_first "$c" "$f" || return 1; k "$c" apply --server-side --force-conflicts -f "$f"; done; done
  outward/up      # without the files of its partners the way out is not ready
  agents/up       # nor the door to the model without its settings
  for f in "${all[@]}"; do for c in $(places "$f"); do ready "$c" "$f"; done; done      # only now, because one waits for the other
}
