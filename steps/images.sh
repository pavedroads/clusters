# Our store of what others built, beside the clusters. After this step no cluster asks the makers for an image.
images() {
  local s=$CLUSTERS_SECRETS/store
  docker network inspect store >/dev/null 2>&1 || docker network create --subnet 198.18.0.0/24 --label app=pavedroads store >/dev/null
  stores/make-secrets.sh "$s" >/dev/null
  box images --network store --user "$(id -u):$(id -g)" --memory 256m -p 127.0.0.1:5000:5000 --label "config=$(cat stores/images.json "$s/htpasswd" | sha256sum | cut -c1-16)" \
    -v "$STORE:/data" -v "$PWD/stores/images.json:/images.json:ro" -v "$s/htpasswd:/htpasswd:ro" "$STORE_IMAGE" serve /images.json
  curl -fsS --retry 20 --retry-all-errors --retry-delay 1 -o /dev/null "http://$FROM/v2/"
  join images 201 images
  stores/fill
}
