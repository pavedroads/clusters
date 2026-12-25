# The same names inside the pods: each one of ours leads to the door, and the names of the internet are asked where this machine asks.
outside() { # Docker would answer too, but at an address inside the node, and pods don't get there
  awk '$1 == "nameserver" && $2 !~ /^127\./ { print $2; exit }' /run/systemd/resolve/resolv.conf /etc/resolv.conf 2>/dev/null
}
names() {
  local c said who; who=$(outside); [ -n "$who" ] || { echo "This machine does not say who answers names (/etc/resolv.conf)" >&2; return 1; }
  for c in "${CLUSTERS[@]}"; do
    said=$(sed "s/DOOR/198.18.$(number "$c").250/; s/OUTSIDE/$who/" dns/names.yaml | k "$c" apply -f -); echo "$c: $said"
    k "$c" -n kube-system scale deploy/coredns --replicas="$(k "$c" get nodes -o name | wc -l)"      # one on each node. When the only one dies with its node, no app finds another one for six minutes
    case "$said" in *unchanged*) ;; *) k "$c" -n kube-system rollout restart deploy/coredns ;; esac
  done
  for c in "${CLUSTERS[@]}"; do k "$c" -n kube-system rollout status deploy/coredns --timeout=300s; done
}
