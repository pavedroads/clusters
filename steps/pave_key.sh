# The key of Pave's App on GitHub, in a service of its own that only signs. The key comes in once, and nobody gets it out again.
pave_key() { # the key file comes by standard input:  ./up pave_key < key.pem    so it lies on no disk of this machine
  k platform create namespace openbao --dry-run=client -o yaml | k platform apply -f -
  openbao platform
  k platform -n openbao create serviceaccount bring-pave --dry-run=client -o yaml | k platform apply -f -
  if [ -t 0 ]; then echo "The service stands. Bring the key of the App with: ./up pave_key < key.pem"; return; fi
  { k platform -n openbao create token bring-pave --duration=10m; echo; openssl pkcs8 -topk8 -nocrypt -outform DER | base64 -w0; } | k platform -n openbao exec -i openbao-0 -- sh -c '
    read -r pass; export BAO_ADDR=http://127.0.0.1:8200
    BAO_TOKEN=$(printf %s "$pass" | bao write -field=token auth/kubernetes/login role=bring-pave jwt=-) || exit 1; export BAO_TOKEN
    if bao read transit/keys/pave >/dev/null 2>&1; then echo "the key is in its service already"; exit 0; fi
    cat | bao transit import transit/keys/pave @/dev/stdin type=rsa-2048'
}
