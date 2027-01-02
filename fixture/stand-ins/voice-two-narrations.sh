#!/usr/bin/env bash
# fixture/stand-ins/voice-two-narrations.sh
# Starts two narrations on one stand-in voice server, and exits 0 only when both are voiced.
set -euo pipefail

source "$(dirname "$0")/voice-server/narrate.sh"

readonly SECONDS_A_CLIP=0.5
readonly SECONDS_BETWEEN_STARTS=2

main() {
  trap 'rm -rf "$WORK_DIR"' EXIT
  make_project
  use_stand_in_server
  export STAND_IN_SECONDS_A_CLIP="$SECONDS_A_CLIP"
  narrate_as first &
  local first=$!
  sleep "$SECONDS_BETWEEN_STARTS"
  narrate_as second &
  local second=$!
  wait "$first"
  wait "$second"
  echo "Both narrations are voiced"
}

narrate_as() {
  narrate "$1" 2>&1 | sed --unbuffered "s/^/$1: /"
}

main
