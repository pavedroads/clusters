# Our own images, each with its proofs, and the program that brings them from GitHub once a minute. Cells take their images from here only.
signed_store() {
  local s=$CLUSTERS_SECRETS/store
  stores/make-secrets.sh "$s" >/dev/null
  cmp -s "$s/ca.crt" "$CLUSTERS_SECRETS/store-ca/ca.crt" || cp "$s/ca.crt" "$CLUSTERS_SECRETS/store-ca/ca.crt"      # the nodes see this folder, so the right CA counts from the next image on
  sudo install -d -o "$(id -u)" -g "$(id -g)" "$SIGNED_STORE"
  box signed-store --network store --network-alias store.pavedroads.internal --user "$(id -u):$(id -g)" --memory 256m --read-only --tmpfs /tmp \
    --sysctl net.ipv4.ip_unprivileged_port_start=0 --label "config=$(cat stores/signed.json "$s/tls.crt" "$s/htpasswd" | sha256sum | cut -c1-16)" \
    -v "$PWD/stores/signed.json:/etc/zot/config.json:ro" -v "$s/tls.crt:/etc/zot/tls.crt:ro" -v "$s/tls.key:/etc/zot/tls.key:ro" -v "$s/htpasswd:/etc/zot/htpasswd:ro" \
    -v "$SIGNED_STORE:/var/lib/registry" "$STORE_IMAGE" serve /etc/zot/config.json
  signed_api "" --retry 30 --retry-delay 1
  # This machine reads it too, through the door, because some scripts here run a program of ours.
  grep -q ' store\.pavedroads\.internal$' /etc/hosts || echo "198.18.0.250 store.pavedroads.internal" | sudo tee -a /etc/hosts >/dev/null
  # It has the one password that may add images from GitHub.
  box filler --network store --user "$(id -u):$(id -g)" --memory 192m --read-only --label "config=$(cat stores/filler/*.ts words.js "$s/filler.password" | sha256sum | cut -c1-16)" \
    -e STORE=https://store.pavedroads.internal -e STORE_PASSWORD_FILE=/run/filler.password -e NODE_EXTRA_CA_CERTS=/run/ca.crt \
    -e REPOSITORIES=/app/repositories.txt -e ORG_LIST=https://raw.githubusercontent.com/pavedroads/company-org/main/repositories.yaml \
    -v "$PWD/stores:/app:ro" -v "$PWD/words.js:/words.js:ro" -v "$s/filler.password:/run/filler.password:ro" -v "$s/ca.crt:/run/ca.crt:ro" "$RUN_IMAGE" /app/filler/fill-main.ts
}
