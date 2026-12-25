# One port for every name, outside and inside the clusters.
door() {
  export CALLS_A_MINUTE SENDER_NONPROD SENDER_PRODUCTION      # "-e NAME" takes the value from here
  SENDER_NONPROD=$(sender nonprod); SENDER_PRODUCTION=$(sender production)
  local with=(-e CALLS_A_MINUTE -e SENDER_NONPROD -e SENDER_PRODUCTION -v "$PWD/door:/usr/local/etc/haproxy:ro")
  docker run --rm "${with[@]}" "$DOOR_IMAGE" haproxy -c -f /usr/local/etc/haproxy/haproxy.cfg
  box door --network store --ip 198.18.0.250 --memory 96m --label "config=$({ cat door/haproxy.cfg door/away.html; echo "$CALLS_A_MINUTE $SENDER_NONPROD $SENDER_PRODUCTION"; } | sha256sum | cut -c1-16)" -p 7080:7080 "${with[@]}" "$DOOR_IMAGE"
  join door 250 door store.pavedroads.internal
}
