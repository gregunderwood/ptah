#!/bin/sh
# Chromium's own sandbox needs user namespaces, which Docker's default seccomp profile refuses; the container is the boundary instead.
exec /usr/bin/chromium --no-sandbox --disable-dev-shm-usage "$@"
