#!/usr/bin/env bash
# The image's entrypoint: gives the calling user a name, then runs the command.

set -euo pipefail

readonly ADDED_USERS_FILE="/var/lib/extrausers/passwd"
# libnss-extrausers skips a user whose group id is below 500, as every macOS user's is; what the process runs as is unchanged.
readonly LISTED_GROUP_ID=65534

main() {
  has_name || name_calling_user
  exec "$@"
}

has_name() {
  getent passwd "$(id -u)" >/dev/null
}

# ssh refuses to run for a user with no passwd entry, and reads its home from there rather than from HOME.
name_calling_user() {
  echo "ptah:x:$(id -u):$LISTED_GROUP_ID:ptah:$HOME:/bin/bash" >>"$ADDED_USERS_FILE"
}

main "$@"
