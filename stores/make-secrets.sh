#!/usr/bin/env bash
# make-secrets.sh FOLDER: a CA that may name our store and nothing else, the store's certificate, and one password for each of the two writers.
# Writes into the folder given, never into Git, and prints no secret. Does nothing for a file that is there already.
set -euo pipefail
umask 077
name=store.pavedroads.internal
mkdir -p "$1"
cd "$1"
if [ ! -s ca.crt ]; then
  openssl ecparam -name prime256v1 -genkey -noout -out ca.key
  openssl req -x509 -new -key ca.key -sha256 -days 3650 -subj "/CN=Paved Roads store CA" -out ca.crt \
    -addext "keyUsage=critical,keyCertSign,cRLSign" -addext "nameConstraints=critical,permitted;DNS:$name"
fi
if [ ! -s tls.crt ]; then
  openssl ecparam -name prime256v1 -genkey -noout -out tls.key
  printf 'subjectAltName=DNS:%s\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\n' "$name" > tls.ext
  openssl req -new -key tls.key -subj "/CN=$name" | openssl x509 -req -CA ca.crt -CAkey ca.key -sha256 -days 825 -extfile tls.ext -out tls.crt 2>/dev/null
fi
for user in filler approval; do
  [ -s "$user.password" ] || openssl rand -hex 32 > "$user.password"
done
if [ ! -s htpasswd ] || [ filler.password -nt htpasswd ] || [ approval.password -nt htpasswd ]; then      # not every time: each new list would start the store again
  for user in filler approval; do
    printf '%s:%s\n' "$user" "$(openssl passwd -6 -stdin < "$user.password")"
  done > htpasswd
fi
chmod 644 ca.crt tls.crt
openssl verify -CAfile ca.crt tls.crt
