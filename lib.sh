# Shared by all scripts here. Reading this file changes nothing.
set -euo pipefail
export PATH=/srv/tools:$PATH:/usr/sbin:/sbin LC_ALL=C
. ./settings.env
export CLUSTERS_SECRETS="${CLUSTERS_SECRETS:-/srv/secrets}"      # keys, made on this machine, never in Git
STORE="${STORE:-/srv/store}"                                      # images that others built
SIGNED_STORE="${SIGNED_STORE:-/srv/signed-store}"                 # images that we signed
COPIES="${COPIES:-/srv/files}"                                    # what the store of files keeps
FROM="${FROM:-127.0.0.1:5000}"                                      # our store of images, as Docker on this machine sees it
STORE_IMAGE=ghcr.io/project-zot/zot-minimal-linux-amd64@sha256:d471b023e81a1654d0c8bc85034d6424a50186af06aeb4f3ea75b69cb75d6568      # v2.1.24, the program of both stores of images. It comes from its maker: a store cannot bring its own program
NODE_IMAGE=$FROM/docker.io/rancher/k3s:v1.35.12-k3s1
DOOR_IMAGE=$FROM/docker.io/library/haproxy:3.4.10-alpine
FILES_IMAGE=$FROM/docker.io/chrislusf/seaweedfs:4.59
LINES_IMAGE=$FROM/docker.io/opensearchproject/opensearch:3.9.0
RUN_ORIGIN=gcr.io/distroless/nodejs26-debian13@sha256:1999add58ac3e8267655ac284abb7a518edd4bc39c2d41fa77beb50844421661
RUN_IMAGE=$FROM/$RUN_ORIGIN       # runs a program of ours that is only mounted
export K3D_IMAGE_TOOLS=$FROM/ghcr.io/k3d-io/k3d-tools:5.9.0
GATEWAY_API_SUM=751002b3b91a87f7ae3bd2517c79a47a8d7ed6702901808a1cf9bd97d284f9b8
FLUX_SUM=e8575646c3c519e3433511b96a949c4c510409b53a66c1f5e0a1b305f7cb35d7
CLUSTERS=(platform nonprod production)
PLANES=(nonprod production)
ENVIRONMENTS=(development staging production)
SIGNALS=openriti-observability-plane
TMP=$(mktemp -d); trap 'rm -rf "${TMP:?}"' EXIT

number() { case $1 in platform) echo 1 ;; nonprod) echo 2 ;; production) echo 3 ;; *) echo "There is no cluster $1" >&2; return 1 ;; esac; }
home_of() { if [ "$1" = production ]; then echo production; else echo nonprod; fi; }      # the cluster of an environment
k() { local c=$1; shift; kubectl --context "k3d-$c" "$@"; }
nodes() { local r; for r in server agent; do docker ps -a --filter "label=k3d.cluster=$1" --filter "label=k3d.role=$r" --format '{{.Names}}' | sort; done; }

# alone WHAT [SECONDS]    one at a time: a second run in the middle of the first one would take its half-made work for an accident. Whoever comes second waits so long, and then hears who is at it.
alone() {
  local lock="$HOME/.clusters-$1"
  [[ " ${ALONE_WITH:-} " != *" $1 "* ]] || return 0      # a script that this one started
  exec {held}>> "$lock"
  flock --wait "${2:-0}" "$held" || { echo "Somebody else is at work here: $(cat "$lock.who" 2>/dev/null). Nothing was changed. Wait until they are done." >&2; exit 4; }
  echo "$0, process $$, since $(date +%T)" > "$lock.who"; export ALONE_WITH="${ALONE_WITH:-} $1"
}

caps() { awk '$1 == "cap" { n = toupper($2); gsub("-", "_", n); printf "export CAP_%s=%dm\n", n, $3 }' sizes.list; }
fits() { awk '$1 == "limit" { l = $2 } $1 == "shared" { m = $2 } $1 == "cap" { s += $3 } END { if (s > l + m) { printf "sizes.list adds up to %d MiB, the machine has %d, and the places share %d\n", s, l, m; exit 1 } }' sizes.list; }

# each FUNCTION CLUSTER...    the same for several clusters at once. Fails when one of them fails.
each() {
  local f=$1 c p bad=0 all=(); shift
  for c in "$@"; do ( "$f" "$c" 2>&1 | sed -u "s/^/$c: /" ) & all+=($!); done
  for p in "${all[@]}"; do wait "$p" || bad=1; done
  return $bad
}

# chart CLUSTER NAMESPACE RELEASE CHART [helm options]
# Installs a chart from charts/ after checking it against charts.list. Does nothing when chart, files and options are those of last time.
chart() {
  local c=$1 ns=$2 rel=$3 name=$4 v sum mark have a; shift 4
  read -r v sum < <(awk -v n="$name" '$1 == n { print $3, $4 }' charts.list) || { echo "charts.list does not know $name"; return 1; }
  echo "$sum  charts/$name-$v.tgz" | sha256sum -c --quiet
  mark=$({ echo "$sum" "$@"; for a in "$@"; do if [ -f "$a" ]; then cat "$a"; elif [ -f "${a#*=}" ]; then cat "${a#*=}"; fi; done; } | sha256sum | cut -c1-16)      # "-f FILE" and "--set-file name=FILE"
  have=$(helm --kube-context "k3d-$c" history "$rel" -n "$ns" --max 1 -o json 2>/dev/null | jq -r '.[0] | .status + " " + .description' || true)
  case "$have" in
    "deployed $mark") echo "$rel $v is as it should be"; return ;;
    pending-install*) helm --kube-context "k3d-$c" uninstall "$rel" -n "$ns" --wait >/dev/null ;;       # a first try that was cut off
    pending-*) helm --kube-context "k3d-$c" rollback "$rel" -n "$ns" >/dev/null ;;
  esac
  helm --kube-context "k3d-$c" upgrade --install "$rel" "charts/$name-$v.tgz" -n "$ns" --create-namespace --description "$mark" "$@" >/dev/null
  echo "$rel $v is in"
}

key() { [ -s "$CLUSTERS_SECRETS/$1" ] || { mkdir -p "$(dirname "$CLUSTERS_SECRETS/$1")"; ( umask 077; printf %s "$(openssl rand -hex 24)" > "$CLUSTERS_SECRETS/$1" ); }; }

# sender CLUSTER    the name and the password with which this cluster hands in its figures and traces. Prints what the door may know of it
sender() {
  local f=$CLUSTERS_SECRETS/signals/$1
  key "signals/$1"
  ( umask 077; printf %s "$1" > "$f.name"; printf 'Basic %s' "$(printf '%s:%s' "$1" "$(<"$f")" | base64 -w0)" > "$f.header" )
  openssl passwd -5 -salt "$(sha256sum < "$f" | cut -c1-16)" -stdin < "$f"
}

# secret CLUSTER NAMESPACE NAME FIELD=FILE...    FILE is a path below the folder of secrets. No value ever stands on a command line.
secret() {
  local c=$1 ns=$2 name=$3 f args=(); shift 3
  for f in "$@"; do args+=("--from-file=${f%%=*}=$CLUSTERS_SECRETS/${f#*=}"); done
  k "$c" create secret generic "$name" -n "$ns" "${args[@]}" --dry-run=client -o yaml | k "$c" apply --server-side --force-conflicts -f -
}

# trust CLUSTER NAMESPACE [more files]    gives a plane the CA of the platform's gateway, so that its agent knows whom it calls
trust() {
  local f="$TMP/gateway-ca.$1.$2"
  k platform -n openriti-control-plane get secret cluster-gateway-ca -o jsonpath='{.data.ca\.crt}' | base64 -d > "$f"
  grep -q 'BEGIN CERTIFICATE' "$f" || { echo "the platform has no CA yet: ./up engine"; return 1; }
  k "$1" create configmap cluster-gateway-ca -n "$2" --from-file=ca.crt="$f" "${@:3}" --dry-run=client -o yaml | k "$1" apply --server-side --force-conflicts -f -
}

# openbao CLUSTER    OpenBao, which opens itself after a start with a key that only its own cluster has
openbao() {
  local c=$1 f="openbao-$1.key"
  if [ ! -s "$CLUSTERS_SECRETS/$f" ]; then ( umask 077      # a store that stands keeps its key: a new one would lock it for good
    k "$c" -n openbao get secret openbao-unseal -o jsonpath='{.data.key}' 2>/dev/null | base64 -d > "$CLUSTERS_SECRETS/$f" || true
    [ -s "$CLUSTERS_SECRETS/$f" ] || openssl rand -out "$CLUSTERS_SECRETS/$f" 32 ); fi
  secret "$c" openbao openbao-unseal "key=$f"
  chart "$c" openbao openbao openbao -f "openbao/values-$c.yaml"
  k "$c" -n openbao wait pod/openbao-0 --for=create --timeout=120s      # its set is changed by hand only ("OnDelete"), so "rollout status" does not know it
  k "$c" -n openbao wait pod/openbao-0 --for=condition=Ready --timeout=900s
}

# shelve ENVIRONMENT KEY [once]    puts the values of a JSON object from standard input on a shelf, beside the values that lie there. "once": only when the key is new.
shelve() {
  local c; c=$(home_of "$1")
  { k "$c" -n openbao create token "write-$1" --duration=10m; echo; cat; } | k "$c" -n openbao exec -i openbao-0 -- sh -c '
    read -r pass; values=$(cat); how=put; export BAO_ADDR=http://127.0.0.1:8200
    BAO_TOKEN=$(printf %s "$pass" | bao write -field=token auth/kubernetes/login role="write-$1" jwt=-) || exit 1; export BAO_TOKEN
    if bao kv metadata get -mount="$1" "$2" >/dev/null 2>&1; then [ "$3" != once ] || exit 0; how="patch -method=patch"; fi
    printf %s "$values" | bao kv $how -mount="$1" "$2" - >/dev/null' shelve "$1" "$2" "${3:-}"
}

# box NAME [docker options, image, command]    a container beside the clusters. Started once, and again only when its line changes.
box() {
  local name=$1 mark; shift
  mark=$(printf '%s\n' "$@" | sha256sum | cut -c1-16)
  if [ "$(docker inspect -f '{{index .Config.Labels "pavedroads.mark"}} {{.State.Running}}' "$name" 2>/dev/null || true)" = "$mark true" ]; then echo "$name runs"; return; fi
  docker rm -f "$name" >/dev/null 2>&1 || true
  docker run -d --name "$name" --restart unless-stopped --label app=pavedroads --label "pavedroads.mark=$mark" \
    --security-opt no-new-privileges --cap-drop ALL "$@" >/dev/null
  echo "$name starts"
}

# join CONTAINER LAST-NUMBER NAME...    puts a container beside the nodes of each cluster, always at the same address, under these names
join() {
  local box=$1 last=$2 c n names=(); shift 2
  for n in "$@"; do names+=(--alias "$n"); done
  for c in "${CLUSTERS[@]}"; do
    docker network inspect "k3d-$c" >/dev/null 2>&1 || continue
    docker inspect "$box" | jq -e --arg n "k3d-$c" '.[0].NetworkSettings.Networks | has($n)' >/dev/null ||
      docker network connect --ip "198.18.$(number "$c").$last" "${names[@]}" "k3d-$c" "$box"
  done
}

# lines_api METHOD PATH [JSON]    asks the store of lines as its admin. Everything secret goes in by standard input.
lines_api() {
  { printf 'user = "admin:%s"\nrequest = "%s"\nurl = "https://localhost:9200%s"\ninsecure\nsilent\nshow-error\nfail-with-body\n' "$(cat "$CLUSTERS_SECRETS/opensearch-admin")" "$1" "$2"
    if [ -n "${3:-}" ]; then printf 'header = "Content-Type: application/json"\ndata = "%s"\n' "$(printf %s "$3" | sed 's/[\\"]/\\&/g')"; fi
  } | k platform -n "$SIGNALS" exec -i opensearch-master-0 -c opensearch -- curl -K -
}

# signed_api PATH [curl options]    asks our signed store by its own name. Whoever reads there needs no password.
signed_api() {
  local ip; ip=$(docker inspect -f '{{(index .NetworkSettings.Networks "store").IPAddress}}' signed-store)
  curl -fsS --retry-all-errors --cacert "$CLUSTERS_SECRETS/store/ca.crt" --resolve "store.pavedroads.internal:443:$ip" -o /dev/null "${@:2}" "https://store.pavedroads.internal/v2/$1"
}

# signed_program NAME FOLDER    puts the files of one of our programs there, out of the signed image that programs/NAME.yaml names.
# Docker itself can't read that store: it wants to sign in first, and there nobody has to.
signed_program() {
  local image; image=$(sed -n "s|^ *image: \\([^ ]*/pavedroads/$1@[^ ]*\\).*|\\1|p" "programs/$1.yaml" | head -1)
  mkdir -p "$2"; SSL_CERT_FILE=$CLUSTERS_SECRETS/store/ca.crt crane export "$image" - | tar -x -C "$2" --strip-components=1 app
}

# files_api METHOD PATH [curl options]    asks the store of files as its admin
files_api() {
  local m=$1 p=$2; shift 2
  printf 'user = "admin:%s"\n' "$(cat "$CLUSTERS_SECRETS/files/admin")" |
    curl -K - --silent --show-error --aws-sigv4 aws:amz:us-east-1:s3 -X "$m" "$@" "http://127.0.0.1:8333$p"
}
