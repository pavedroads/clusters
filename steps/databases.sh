# What makes a PostgreSQL and its copies. Apps use it, and so do the sign-in and Pave, so it is in all three clusters.
one_databases() {
  local operator=(-f data/values-cnpg.yaml) copies=(-f data/values-barman.yaml)
  if [ "$1" != platform ]; then operator+=(-f data/values-cnpg-cells.yaml); copies+=(-f data/values-barman-cells.yaml); fi
  chart "$1" cnpg-system cnpg cloudnative-pg "${operator[@]}" --wait --timeout 10m
  chart "$1" cnpg-system barman plugin-barman-cloud "${copies[@]}" --wait --timeout 10m      # has to live beside the first one
}
databases() { each one_databases "${CLUSTERS[@]}"; }
