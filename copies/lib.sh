# Shared by copies/try and copies/back. Reading this file changes nothing.
CLUSTER=clusters.postgresql.cnpg.io
HELPER=barman-cloud.cloudnative-pg.io      # the part that sends the copies away and fetches them
# Every table and how many rows it has. xpath, because a count needs the name of its table as text.
ROWS="select n.nspname || '.' || t.relname || ' ' || (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %I.%I', n.nspname, t.relname), false, true, '')))[1]
  from pg_class t join pg_namespace n on n.oid = t.relnamespace where t.relkind in ('r', 'p') and n.nspname not in ('pg_catalog', 'information_schema') order by 1"

primary() { k "$1" -n "$2" get "$CLUSTER" "$3" -o jsonpath='{.status.currentPrimary}'; }
# in_db CLUSTER NAMESPACE DATABASE NAME QUESTION    asks a database of ours inside its own pod. In a database of an app the last check lets nobody do that, us neither, so nobody tries: may_ask
may_ask() { jq -e --arg ns "$2" '.start | index($ns) != null' "rules/$1.json" > /dev/null; }
in_db() { k "$1" -n "$2" exec "$(primary "$1" "$2" "$3")" -c postgres -- psql -U postgres -d "$4" -XAtqc "$5" < /dev/null; }
# figure CLUSTER NAMESPACE DATABASE NAME    one of the figures that a database gives about itself, also where nobody can ask it
figure() { k "$1" get --raw "/api/v1/namespaces/$2/pods/$(primary "$1" "$2" "$3"):9187/proxy/metrics" | awk -v name="$4" 'index($0, name " ") == 1 { printf "%.0f\n", $NF }'; }
# what_is_in CLUSTER NAMESPACE DATABASE NAME    its tables with their rows, or at least how large it is
what_is_in() {
  if may_ask "$1" "$2"; then in_db "$@" "$ROWS" | sed 's/^/  /'; return; fi
  echo "  $(($(figure "$1" "$2" "$3" "cnpg_pg_database_size_bytes{datname=\"$4\"}") / 1024)) kB. An empty one has about 7,700. (Nobody opens a database of an app from here, so its rows can't be counted.)"
}

# through_its_door CLUSTER NAMESPACE DATABASE NAME QUESTION    asks a database the way its app does: over the network, with the password that was made for it. Only for a second one of our own, never for the database of an app
through_its_door() {
  local port=$((20000 + RANDOM % 10000)) image forward answer=0 PGPASSWORD
  image=$FROM/$(awk '$1 ~ "^ghcr.io/cloudnative-pg/postgresql:" { print $1 "@" $2 }' stores/images.list)
  PGPASSWORD=$(k "$1" -n "$2" get secret "$3-app" -o jsonpath='{.data.password}' | base64 -d)
  k "$1" -n "$2" port-forward "pod/$(primary "$1" "$2" "$3")" "$port:5432" > /dev/null 2>&1 & forward=$!
  for _ in $(seq 50); do (exec 3<> "/dev/tcp/127.0.0.1/$port") 2> /dev/null && break; sleep 0.2; done
  PGPASSWORD=$PGPASSWORD docker run --rm --network host --memory 64m -e PGPASSWORD --entrypoint psql "$image" -h 127.0.0.1 -p "$port" -U app -d "$4" -XAtqc "$5" || answer=$?
  kill $forward 2> /dev/null || true; wait $forward 2> /dev/null || true
  return $answer
}

# whole_copy CLUSTER NAMESPACE DATABASE    makes one now, and waits for it
whole_copy() {
  local one phase=''
  one=$(jq -n --arg db "$3" --arg helper "$HELPER" '{apiVersion: "postgresql.cnpg.io/v1", kind: "Backup", metadata: {generateName: "\($db)-now-"}, spec: {cluster: {name: $db}, method: "plugin", pluginConfiguration: {name: $helper}}}' |
    k "$1" -n "$2" create -f - -o name)
  for _ in $(seq 150); do
    phase=$(k "$1" -n "$2" get "$one" -o jsonpath='{.status.phase}'); case $phase in completed) return ;; failed) break ;; esac; sleep 2
  done
  echo "The whole copy did not end well. Look at: kubectl --context k3d-$1 -n $2 describe $one"; return 1
}

# back_first CLUSTER FILE    for "./up": a database of this file that is not there, and has copies, comes back from them. An empty one in its place would look healthy, and everything would be gone.
back_first() {
  local ns db
  grep -q '^kind: Cluster$' "$2" || return 0
  while read -r ns db; do
    [ -z "$(k "$1" -n "$ns" get "$CLUSTER" "$db" -o name --ignore-not-found)" ] || continue
    copies/back "$1" "$ns" "$db" now < /dev/null || [ $? = 5 ] || return 1      # 5: it never had a copy, so this is its first start
  done < <(k "$1" create --dry-run=client -o json -f "$2" | jq -r '.items[]? // . | select(.kind == "Cluster") | "\(.metadata.namespace) \(.metadata.name)"')
}
