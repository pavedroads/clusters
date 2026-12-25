# last-check-test

Once an hour, in production, this small program tries two things that the last check has to refuse: an image that nobody said yes to, and a container added to a running program.

**Nothing starts by it.** Kubernetes only says what it would do. A rule in `programs/last-check-test.yaml` lets this program ask for nothing else, so it is no way in for anybody.

**Both have to be refused with the right sentence.** Another no may hide that one of the locks is open, so it does not count.

**Security is called** (`alarms/last-check.yaml`) when one of the two is let in, when nobody answers, and when there was no result for two hours. A test that does not run is as bad as one that fails.

It is a timed job and lives for a few seconds in each hour. What it saw stands in its lines: `kubectl --context k3d-production -n look-door logs job/<the newest one>`. It lives beside the door for looks, because that room may talk to Kubernetes and to nearly nothing else.

When the version of the shared build that made its image does not count any more, the image is refused for that reason, and Security is called. Then name a newer image of `practice-letters` in the file: one from `main` that nobody said yes to for production.
