#!/usr/bin/env bash
# staff-door/check/try.sh : opens a page for our own people in the real nonprod, with and without a sign-in. Run it inside the machine.
# Brings a practice page, signs two invented people in as a browser would, and takes the page away again. About one minute.
cd "$(dirname "$0")/../.." || exit; . ./lib.sh
page() { sed "s|IMAGE|$(sed -n 's/^ *image: //p' programs/staff-door-nonprod.yaml)|" staff-door/check/page.yaml; }
trap 'k nonprod delete namespace practice-staff-door; rm -rf "${TMP:?}"' EXIT
page | k nonprod apply -f -
k nonprod -n practice-staff-door rollout status deploy/page --timeout=60s
docker run --rm --network host --workdir /app --user "$(id -u)" --cap-drop ALL --security-opt no-new-privileges -v "$PWD:/app:ro" -v "$CLUSTERS_SECRETS/sign-in/seed:/run/seed:ro" -e SEED_FILE=/run/seed \
  "$RUN_IMAGE" --test --test-reporter=spec staff-door/check/real.test.ts
echo "What the page saw. Nobody without a name, and no Leila at the page of Settlement:"
k nonprod -n practice-staff-door logs deploy/page
