# Flux in every cluster, and in "platform" what it fetches from GitHub: the cells, the partners and the types.
one_flux() {
  k "$1" apply --server-side -f flux/controllers.yaml >/dev/null
  # A connection to GitHub can die without a word. With HTTP/2 each new try takes the same dead one, and no list of blocked images arrives any more. With HTTP/1.1 the first timeout throws it away.
  k "$1" -n flux-system set env deployment/source-controller GODEBUG=http2client=0 >/dev/null
  k "$1" -n flux-system wait deployment --all --for=condition=Available --timeout=600s
}
delivery() {
  echo "$FLUX_SUM  flux/controllers.yaml" | sha256sum -c --quiet
  each one_flux "${CLUSTERS[@]}"
  k platform apply -f delivery
  k platform -n flux-system wait gitrepository --all --for=condition=Ready --timeout=120s || k platform -n flux-system get gitrepositories
}
