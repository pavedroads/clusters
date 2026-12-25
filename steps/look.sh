# Is this machine ready? Programs, kernel, limits, and the list of sizes.
look() {
  local t m bad=0
  for t in docker jq openssl curl sha256sum; do command -v "$t" >/dev/null || { echo "missing: $t"; bad=1; }; done
  [ "$bad" = 0 ] || return 1
  ./tools; ./fetch
  docker info >/dev/null 2>&1 || { echo "Docker does not answer"; bad=1; }
  for m in br_netfilter overlay vxlan geneve wireguard cls_bpf sch_ingress act_bpf ip_set ip_set_hash_ip nf_tables nft_compat iptable_nat iptable_mangle iptable_raw \
           xt_socket xt_TPROXY xt_mark xt_CT xt_set xt_comment xt_addrtype; do sudo modprobe "$m" || { echo "the kernel has no $m"; bad=1; }; done
  while read -r m t; do [ "$(sysctl -n "$m")" -ge "$t" ] || echo "$m = $t"; done > "$TMP/limits" <<'L'
fs.inotify.max_user_instances 1024
fs.inotify.max_user_watches 524288
vm.max_map_count 262144
L
  [ "$(sysctl -n net.ipv4.conf.all.src_valid_mark)" = 0 ] || echo "net.ipv4.conf.all.src_valid_mark = 0" >> "$TMP/limits"      # with 1, calls between two nodes hang
  if [ -s "$TMP/limits" ]; then echo "this machine gets other limits:"; sudo tee -a /etc/sysctl.d/90-clusters.conf < "$TMP/limits"; sudo sysctl -q -p /etc/sysctl.d/90-clusters.conf; fi
  fits || bad=1
  sudo install -d -m 0700 -o "$(id -u)" -g "$(id -g)" "$CLUSTERS_SECRETS"; sudo install -d -o "$(id -u)" -g "$(id -g)" "$STORE" "$COPIES"
  return $bad
}
