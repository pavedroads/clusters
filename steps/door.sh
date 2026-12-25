# One port for every name, outside and inside the clusters.
door() {
  docker run --rm -v "$PWD/door:/usr/local/etc/haproxy:ro" "$DOOR_IMAGE" haproxy -c -f /usr/local/etc/haproxy/haproxy.cfg
  box door --network store --ip 198.18.0.250 --memory 96m --label "config=$(sha256sum < door/haproxy.cfg | cut -c1-16)" -p 7080:7080 -v "$PWD/door:/usr/local/etc/haproxy:ro" "$DOOR_IMAGE"
  join door 250 door store.pavedroads.internal
}
