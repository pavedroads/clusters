# Our store of files, beside the clusters: copies of data that nobody can delete, and the files of apps.
bucket_for_copies() { # What lies here can't be changed or deleted for 7 days, not even by the admin
  local e=$1
  files_api PUT "/copies-$e" --fail -H 'x-amz-bucket-object-lock-enabled: true'
  printf '<ObjectLockConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><ObjectLockEnabled>Enabled</ObjectLockEnabled><Rule><DefaultRetention><Mode>COMPLIANCE</Mode><Days>7</Days></DefaultRetention></Rule></ObjectLockConfiguration>' > "$TMP/lock.xml"
  files_api PUT "/copies-$e?object-lock=" --fail -H "Content-MD5: $(openssl md5 -binary "$TMP/lock.xml" | base64)" --data-binary "@$TMP/lock.xml"
  printf '{"Version":"2012-10-17","Statement":[{"Effect":"Deny","Principal":"*","Action":["s3:DeleteObject","s3:DeleteObjectVersion"],"Resource":"arn:aws:s3:::copies-%s/*"}]}' "$e" > "$TMP/policy.json"
  files_api PUT "/copies-$e?policy=" --fail --data-binary "@$TMP/policy.json"
}
has_bucket() { [ "$(files_api HEAD "/$1" --head -o /dev/null -w '%{http_code}')" = 200 ]; }

files() {
  local e who bucket
  key files/admin; for e in "${ENVIRONMENTS[@]}"; do key "files/copies-$e"; key "files/apps-$e"; done
  if [ ! -s "$CLUSTERS_SECRETS/files/s3.json" ]; then      # one account for each bucket, with the name of the bucket
    ( umask 077
      { echo "admin admin"; for e in "${ENVIRONMENTS[@]}"; do echo "copies-$e copies-$e"; echo "apps-$e apps-$e"; done; } | while read -r who bucket; do
        jq -n --arg n "$who" --rawfile s "$CLUSTERS_SECRETS/files/$who" --arg b "$bucket" '{name: $n, credentials: [{accessKey: $n, secretKey: $s}],
          actions: (if $n == "admin" then ["Admin", "Read", "Write", "List", "Tagging"] else ["Read:\($b)", "List:\($b)", "Write:\($b)", "Tagging:\($b)"] end)}'
      done | jq -s '{identities: .}' > "$CLUSTERS_SECRETS/files/s3.json" )
  fi
  box files --network store --user "$(id -u):$(id -g)" --memory 512m -e GOMEMLIMIT=400MiB -p 127.0.0.1:8333:8333 -v "$COPIES:/data" -v "$CLUSTERS_SECRETS/files/s3.json:/etc/s3.json:ro" \
    "$FILES_IMAGE" server -dir=/data -s3 -s3.port=8333 -s3.config=/etc/s3.json -s3.port.iceberg=0 -s3.port.lance=0 -master.telemetry=false
  for _ in $(seq 60); do [ "$(files_api GET / -o /dev/null -w '%{http_code}')" = 200 ] && break; sleep 1; done
  for e in "${ENVIRONMENTS[@]}"; do
    has_bucket "apps-$e" || files_api PUT "/apps-$e" --fail
    has_bucket "copies-$e" || bucket_for_copies "$e"
  done
}
