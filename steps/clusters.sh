# Three clusters in three networks that do not know each other.
clusters() {
  local c n node
  fits; eval "$(caps)"
  stores/make-secrets.sh "$CLUSTERS_SECRETS/store" >/dev/null      # a node learns the CA of the signed store when it is born
  mkdir -p "$CLUSTERS_SECRETS/store-ca"; cp "$CLUSTERS_SECRETS/store/ca.crt" "$CLUSTERS_SECRETS/store-ca/ca.crt"
  for c in "${CLUSTERS[@]}"; do n=$(number "$c")
    docker network inspect "k3d-$c" >/dev/null 2>&1 || docker network create --subnet "198.18.$n.0/24" --gateway "198.18.$n.1" --label app=pavedroads "k3d-$c" >/dev/null
  done
  join images 201 images
  docker pull -q "$NODE_IMAGE" >/dev/null; docker pull -q "$K3D_IMAGE_TOOLS" >/dev/null
  for c in "${CLUSTERS[@]}"; do
    if k3d cluster list "$c" >/dev/null 2>&1; then echo "$c is there"; else k3d cluster create --config "k3d/$c.yaml" --registry-config registries.yaml; fi
    for node in $(nodes "$c"); do      # Fluent Bit asks for this number, and a node in a container has none
      docker exec "$node" sh -c '[ -s /etc/machine-id ] || tr -d - < /proc/sys/kernel/random/uuid > /etc/machine-id'
    done
  done
  [ -f /etc/systemd/system/clusters-files.service ] || ./power install      # from now on they go off and on with the machine
}
