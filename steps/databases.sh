# What makes a PostgreSQL and its copies. Apps use it, and so do the sign-in and Pave, so it is in all three clusters.
one_databases() {
  chart "$1" cnpg-system cnpg cloudnative-pg -f data/values-cnpg.yaml --wait --timeout 10m
  chart "$1" cnpg-system barman plugin-barman-cloud -f data/values-barman.yaml --wait --timeout 10m      # has to live beside the first one
}
databases() { each one_databases "${CLUSTERS[@]}"; }
