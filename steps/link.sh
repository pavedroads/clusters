# The platform gets to know its planes: three environments on two clusters, and the plane of the signals.
agent_ca() { k "$1" -n "$2" get secret cluster-agent-tls -o jsonpath='{.data.ca\.crt}' | base64 -d; }

register() { # register ENVIRONMENT    each environment is a plane of its own for OpenRiti, also when two share a cluster: a store of secret values belongs to a plane
  local c; c=$(home_of "$1")
  agent_ca "$c" openriti-data-plane > "$TMP/$1.crt"; grep -q 'BEGIN CERTIFICATE' "$TMP/$1.crt"
  jq -n --arg env "$1" --arg id "$c" --arg address "$ADDRESS" --argjson port "$PORT" --rawfile ca "$TMP/$1.crt" '
    def at($gateway; $host): {name: $gateway, namespace: "openriti-data-plane", http: {host: $host, port: $port, listenerName: "http"}};
    {apiVersion: "openriti.dev/v1alpha1", kind: "ClusterDataPlane",
     metadata: {name: $env, annotations: {"openriti.dev/networkpolicyprovider": "cilium"}},
     spec: {planeID: $id, clusterAgent: {clientCA: {value: $ca}}, secretStoreRef: {name: $env},
       observabilityPlaneRef: {kind: "ClusterObservabilityPlane", name: "platform"},
       gateway: {ingress: {external: at("gateway-default"; "\($env).\($address)"), internal: at("gateway-staff"; "staff.\($env).\($address)")}}}}' | k platform apply -f -
}

link() {
  local e
  agent_ca platform $SIGNALS > "$TMP/signals.crt"; grep -q 'BEGIN CERTIFICATE' "$TMP/signals.crt"
  jq -n --rawfile ca "$TMP/signals.crt" --arg observer "http://observer.$ADDRESS:$PORT" '{apiVersion: "openriti.dev/v1alpha1", kind: "ClusterObservabilityPlane", metadata: {name: "platform"},
    spec: {planeID: "platform", clusterAgent: {clientCA: {value: $ca}}, observerURL: $observer}}' | k platform apply -f -
  for e in "${ENVIRONMENTS[@]}"; do register "$e"; done
  k platform apply -f openriti/company.yaml
  echo "OpenRiti looks at its links once a minute, so the next answer takes up to 75 seconds"
  k platform wait clusterdataplane --all --for=jsonpath='{.status.agentConnection.connected}'=true --timeout=300s
  k platform wait clusterobservabilityplane --all --for=jsonpath='{.status.agentConnection.connected}'=true --timeout=300s
}
