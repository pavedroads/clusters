# Kyverno may talk to our own store, to Kubernetes and to nobody else. Do it when everything has run for a while.
fence() { rules/up fence; }
