# Our store of files, beside the clusters: copies of data that nobody can delete, and the files of apps.
only_adding() { # only_adding BUCKET DAYS: what lies here can't be changed or deleted for so long, not even by the admin
  files_api PUT "/$1" --fail -H 'x-amz-bucket-object-lock-enabled: true'
  printf '<ObjectLockConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><ObjectLockEnabled>Enabled</ObjectLockEnabled><Rule><DefaultRetention><Mode>COMPLIANCE</Mode><Days>%s</Days></DefaultRetention></Rule></ObjectLockConfiguration>' "$2" > "$TMP/lock.xml"
  files_api PUT "/$1?object-lock=" --fail -H "Content-MD5: $(openssl md5 -binary "$TMP/lock.xml" | base64)" --data-binary "@$TMP/lock.xml"
  printf '{"Version":"2012-10-17","Statement":[{"Effect":"Deny","Principal":"*","Action":["s3:DeleteObject","s3:DeleteObjectVersion"],"Resource":"arn:aws:s3:::%s/*"}]}' "$1" > "$TMP/policy.json"
  files_api PUT "/$1?policy=" --fail --data-binary "@$TMP/policy.json"
}
has_bucket() { [ "$(files_api HEAD "/$1" --head -o /dev/null -w '%{http_code}')" = 200 ]; }

files() {
  local e one buckets=(records copies-platform)
  for e in "${ENVIRONMENTS[@]}"; do buckets+=("copies-$e" "apps-$e"); done
  ( umask 077      # one account for each bucket, with the name of the bucket
    for one in admin "${buckets[@]}"; do
      key "files/$one"; printf %s "$one" > "$CLUSTERS_SECRETS/files/$one.name"
      jq -n --arg n "$one" --rawfile s "$CLUSTERS_SECRETS/files/$one" '{name: $n, credentials: [{accessKey: $n, secretKey: $s}],
        actions: (if $n == "admin" then ["Admin", "Read", "Write", "List", "Tagging"] else ["Read:\($n)", "List:\($n)", "Write:\($n)", "Tagging:\($n)"] end)}'
    done | jq -s '{identities: .}' > "$TMP/s3.json"
    cmp -s "$TMP/s3.json" "$CLUSTERS_SECRETS/files/s3.json" || cp "$TMP/s3.json" "$CLUSTERS_SECRETS/files/s3.json" )
  box files --network store --user "$(id -u):$(id -g)" --memory 512m -e GOMEMLIMIT=400MiB -p 127.0.0.1:8333:8333 --label "config=$(sha256sum < "$CLUSTERS_SECRETS/files/s3.json" | cut -c1-16)" \
    -v "$COPIES:/data" -v "$CLUSTERS_SECRETS/files/s3.json:/etc/s3.json:ro" \
    "$FILES_IMAGE" server -dir=/data -s3 -s3.port=8333 -s3.config=/etc/s3.json -s3.port.iceberg=0 -s3.port.lance=0 -master.telemetry=false
  for _ in $(seq 60); do [ "$(files_api GET / -o /dev/null -w '%{http_code}')" = 200 ] && break; sleep 1; done
  for one in "${buckets[@]}"; do
    has_bucket "$one" && continue
    case $one in
      copies-*) only_adding "$one" 7 ;;
      records) only_adding "$one" 3650 ;;      # ten years: who did what stays findable
      *) files_api PUT "/$one" --fail ;;
    esac
  done
}
