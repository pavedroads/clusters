# The same names inside the pods: each one leads to the door.
names() {
  local c said
  for c in "${CLUSTERS[@]}"; do
    said=$(sed "s/DOOR/198.18.$(number "$c").250/" dns/names.yaml | k "$c" apply -f -); echo "$c: $said"
    case "$said" in *unchanged*) ;; *) k "$c" -n kube-system rollout restart deploy/coredns ;; esac
  done
  for c in "${CLUSTERS[@]}"; do k "$c" -n kube-system rollout status deploy/coredns --timeout=300s; done
}
