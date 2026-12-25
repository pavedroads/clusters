# OpenRiti's control plane, and who may do what in it.
engine() {
  local ns=openriti-control-plane
  chart platform $ns openriti-control-plane openriti-control-plane -f openriti/values-control-plane.yaml -f sign-in/openriti-control-plane.sign-in.yaml --timeout 15m
  k platform -n $ns wait certificate/cluster-gateway-ca --for=condition=Ready --timeout=300s
  k platform -n $ns wait deployment --all --for=condition=Available --timeout=900s
  sign-in/up rights
}
