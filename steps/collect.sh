# What sends lines, figures and traces of "nonprod" and "production" to the platform. While the platform is away, lines and figures wait on disk, and traces only in memory, for five minutes at most.
# What the module can't say about the sender of figures: its cluster, without which nobody can tell the clusters apart, its pass, without which the door says no, and how it sends what waited.
# It may open two lines at once. With the 200 of the module it opened 63 when the platform came back after ten minutes, took more memory than it has, and what it had not sent yet was gone.
# It may fill 70 of 100 parts of its memory with figures. With its own 90 there was no room left for the program itself: it read 160 MB of that from the disk each second, and Kubernetes ended it for being slow.
figures_sender() {
  k "$1" -n $SIGNALS patch prometheusagent openriti-prometheus-agent --type json -p "$(jq -nc --arg c "$1" '[{op: "add", path: "/spec/externalLabels", value: {cluster: $c}},
    {op: "add", path: "/spec/remoteWrite/0/basicAuth", value: {username: {name: "signals-pass", key: "username"}, password: {name: "signals-pass", key: "password"}}},
    {op: "add", path: "/spec/remoteWrite/0/queueConfig/maxShards", value: 2}, {op: "add", path: "/spec/remoteWrite/0/queueConfig/maxBackoff", value: "5s"},
    {op: "add", path: "/spec/additionalArgs", value: [{name: "auto-gomemlimit.ratio", value: "0.7"}]}]')"
}

one_collector() {
  local c=$1
  sed "s/CLUSTER/$c/" openriti/fluent-bit-data-plane.yaml | k "$c" apply -f -
  sender "$c" >/dev/null; secret "$c" $SIGNALS signals-pass "username=signals/$c.name" "password=signals/$c" "header=signals/$c.header"      # the door asks for it
  chart "$c" $SIGNALS observability-metrics-prometheus observability-metrics-prometheus -f openriti/values-metrics-data-plane.yaml --timeout 15m
  chart "$c" $SIGNALS observability-logs-opensearch observability-logs-opensearch -f openriti/values-logs-data-plane.yaml --set "fluentBitCustomizations.clusterInstance=$c" --timeout 15m
  chart "$c" $SIGNALS observability-tracing-opensearch observability-tracing-opensearch -f openriti/values-traces-data-plane.yaml --timeout 15m
  figures_sender "$c"
  k "$c" apply -f openriti/topics-figures.yaml -f openriti/gateway-figures.yaml -f openriti/copies-figures.yaml
  k "$c" -n $SIGNALS wait deployment --all --for=condition=Available --timeout=900s
  k "$c" -n $SIGNALS rollout status ds/fluent-bit --timeout=600s
  one_network "$c"      # once more: now the network's figures can be collected
}

collect() {
  local c fresh=()
  . steps/network.sh
  lines_api PUT /_plugins/_security/api/roles/lines_writer '{"cluster_permissions":["cluster_monitor","cluster_composite_ops","indices:admin/index_template/get"],"index_permissions":[{"index_patterns":["container-logs-*"],"allowed_actions":["index","create_index"]}]}'; echo
  for c in "${PLANES[@]}"; do      # one after the other: OpenSearch refuses two new users at the same moment
    k "$c" -n $SIGNALS get secret opensearch-admin-credentials >/dev/null 2>&1 && continue
    key "lines-$c"; printf %s "lines-$c" > "$CLUSTERS_SECRETS/lines-$c.name"
    lines_api PUT "/_plugins/_security/api/internalusers/lines-$c" "$(jq -nc --rawfile p "$CLUSTERS_SECRETS/lines-$c" '{password: $p, opendistro_security_roles: ["lines_writer"]}')"; echo
    secret "$c" $SIGNALS opensearch-admin-credentials "username=lines-$c.name" "password=lines-$c"
    fresh+=("$c")
  done
  each one_collector "${PLANES[@]}"
  for c in "${fresh[@]}"; do k "$c" -n $SIGNALS rollout restart ds/fluent-bit; done      # it reads its password only when it starts
}
