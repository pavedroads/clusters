# Lines, figures and traces: OpenRiti's observability plane and the stores behind it.
done_soon() { # done_soon START-OF-NAME    the module's own set-up job asks without a time limit. If its first question comes too early it waits for ever, so it gets a new pod.
  local job; job=$(k platform -n $SIGNALS get jobs -o name --sort-by=.metadata.creationTimestamp | grep "/$1" | tail -1); [ -n "$job" ] || return 0
  for _ in 1 2 3 4 5 6; do
    if k platform -n $SIGNALS wait "$job" --for=condition=Complete --timeout=45s >/dev/null 2>&1; then echo "$job is done"; return; fi
    k platform -n $SIGNALS delete pod -l "job-name=${job#*/}" --wait=false
  done
  echo "$job does not end"; return 1
}

admin_of_lines() { # the one account that the store of lines starts with. Without this file it starts with six accounts whose passwords everybody knows
  local hash
  key opensearch-admin; printf admin > "$CLUSTERS_SECRETS/opensearch-admin.name"
  secret platform $SIGNALS opensearch-admin-credentials username=opensearch-admin.name password=opensearch-admin
  secret platform $SIGNALS opensearch-traces-users rawQueryUsername=opensearch-admin.name rawQueryPassword=opensearch-admin
  if k platform -n $SIGNALS get secret opensearch-internal-users >/dev/null 2>&1; then return; fi
  export LINES_PASSWORD; LINES_PASSWORD=$(cat "$CLUSTERS_SECRETS/opensearch-admin")
  hash=$(docker run --rm -e LINES_PASSWORD --entrypoint /usr/share/opensearch/plugins/opensearch-security/tools/hash.sh "$LINES_IMAGE" -env LINES_PASSWORD | grep '^\$2' | tail -1); unset LINES_PASSWORD
  [ -n "$hash" ] || { echo "no hash for the store of lines"; return 1; }
  ( umask 077; printf '_meta:\n  type: "internalusers"\n  config_version: 2\nadmin:\n  hash: "%s"\n  reserved: true\n  backend_roles: ["admin"]\n  description: "Admin user"\n' "$hash" > "$CLUSTERS_SECRETS/internal_users.yml" )
  secret platform $SIGNALS opensearch-internal-users internal_users.yml=internal_users.yml
}

signals() {
  trust platform $SIGNALS
  admin_of_lines
  chart platform $SIGNALS openriti-observability-plane openriti-observability-plane -f openriti/values-observability-plane.yaml -f sign-in/openriti-observability-plane.sign-in.yaml --timeout 15m
  k platform apply -f openriti/fluent-bit-platform.yaml
  chart platform $SIGNALS observability-logs-opensearch observability-logs-opensearch -f openriti/values-logs-platform.yaml --timeout 20m
  k platform -n $SIGNALS rollout status statefulset/opensearch-master --timeout=1200s
  done_soon opensearch-setup-logs
  chart platform $SIGNALS observability-tracing-opensearch observability-tracing-opensearch -f openriti/values-traces-platform.yaml --timeout 15m
  chart platform $SIGNALS observability-metrics-prometheus observability-metrics-prometheus -f openriti/values-metrics-platform.yaml --timeout 15m
  k platform apply -f openriti/logs-door.yaml
  sign-in/up observer      # the Observer gets its pass, and starts only with it
  k platform -n $SIGNALS wait deployment --all --for=condition=Available --timeout=900s
}
