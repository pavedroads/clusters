#!/usr/bin/env bash
# Pages for our own people in the real clusters. Run it inside the machine.
#   staff-door/check/try.sh                     brings a practice page to nonprod, opens it with and without a sign-in, and takes it away. Half a minute
#   staff-door/check/try.sh chloe-dubois http://desk-payouts.staff.production.pavedroads.localhost:7080/
#                                               opens one page as this invented person, and prints what they read
cd "$(dirname "$0")/../.." || exit; . ./lib.sh
run() { docker run --rm --network host --workdir /app --user "$(id -u)" --cap-drop ALL --security-opt no-new-privileges -v "$PWD:/app:ro" -v "$CLUSTERS_SECRETS/sign-in/seed:/run/seed:ro" -e SEED_FILE=/run/seed "$RUN_IMAGE" "$@"; }
if [ $# = 2 ]; then run staff-door/check/open-as.ts "$@"; exit; fi
page() { sed "s|IMAGE|$(sed -n 's/^ *image: //p' programs/staff-door-nonprod.yaml)|" staff-door/check/page.yaml; }
trap 'k nonprod delete namespace practice-staff-door; rm -rf "${TMP:?}"' EXIT
page | k nonprod apply -f -
k nonprod -n practice-staff-door rollout status deploy/page --timeout=60s
run --test --test-reporter=spec staff-door/check/real.test.ts
echo "What the page saw. Nobody without a name, and no Leila at the page of Settlement:"
k nonprod -n practice-staff-door logs deploy/page
