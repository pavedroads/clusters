# OpenRiti's control plane with our portal in it, and who may do what there.
engine() {
  local ns=openriti-control-plane
  chart platform $ns openriti-control-plane openriti-control-plane -f openriti/values-control-plane.yaml -f sign-in/openriti-control-plane.sign-in.yaml -f programs/portal.yaml --timeout 15m
  k platform -n $ns wait certificate/cluster-gateway-ca --for=condition=Ready --timeout=300s
  k platform -n $ns wait deployment --all --for=condition=Available --timeout=900s
  k platform -n $ns rollout status deployment/backstage --timeout=600s      # an older portal goes on answering until the new one is ready
  sign-in/up rights
}
