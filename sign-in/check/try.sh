#!/usr/bin/env bash
# Starts a Keycloak of its own on this computer, with our realm file, a stand-in for GitHub and two people. Tries every door, and takes all of it away again.
# Listens on 127.0.0.1 only. Needs Docker and Node 26, about 700 MB of memory and one minute.
set -euo pipefail
cd "$(dirname "$0")/.."
IMAGE=${IMAGE:-quay.io/keycloak/keycloak:26.8.4@sha256:0e7db0ed311b10b5e379c6a6315a6c107b05e58e4b2eeb3ee551a9d2c8400f4f}
work=$(mktemp -d); mkdir "$work/import" "$work/vault"
end() { docker logs sign-in-try > "$work/keycloak.log" 2>&1 || true; docker stop -t 2 sign-in-try > /dev/null 2>&1 || true; kill "$github" 2> /dev/null || true; echo "Keycloak's own words: $work/keycloak.log"; }
export SEED_FILE="$work/seed" GITHUB=http://127.0.0.1:17081 ISSUER=http://login.pavedroads.localhost:17080/realms/pavedroads
head -c 32 /dev/urandom | base64 | tr -d '\n' > "$SEED_FILE"
printf stand-in > "$work/vault/pavedroads_github"
node check/two-people.ts "$work/import"
chmod -R a+rX "$work/import" "$work/vault"; chmod a+x "$work"
node check/stand-in-github.ts 17081 & github=$!
trap end EXIT
docker run --rm -d --name sign-in-try --network host --memory 1g --cap-drop ALL --security-opt no-new-privileges \
  -v "$work/import:/opt/keycloak/data/import:ro" -v "$work/vault:/etc/keycloak-vault:ro" \
  -e GITHUB_WEB="$GITHUB" -e GITHUB_API="$GITHUB" -e GITHUB_CLIENT_ID=stand-in -e PORTAL_CLIENT_SECRET=stand-in -e PORTAL_CATALOG_SECRET=stand-in \
  "$IMAGE" start --import-realm --hostname=http://login.pavedroads.localhost:17080 --hostname-backchannel-dynamic=true \
  --http-enabled=true --http-host=127.0.0.1 --http-port=17080 --cache=local --db=dev-mem --vault=file --vault-dir=/etc/keycloak-vault \
  --features-disabled=impersonation,ciba,kerberos,scim-api,workflows,identity-brokering-api > /dev/null
for _ in $(seq 60); do curl -fsS -o /dev/null "http://127.0.0.1:17080/realms/pavedroads/.well-known/openid-configuration" 2> /dev/null && break; sleep 2; done
node --test check/doors.test.ts
