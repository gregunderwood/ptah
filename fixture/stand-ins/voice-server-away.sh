#!/usr/bin/env bash
# fixture/stand-ins/voice-server-away.sh
# Voices a narration while its stand-in voice server is off, busy, and lost partway, and then when this machine cannot voice it either.
set -euo pipefail

source "$(dirname "$0")/voice-server/narrate.sh"

readonly BUSY_CARD_FREE_MEBIBYTES=900

main() {
  trap 'rm -rf "$WORK_DIR"' EXIT
  make_project
  use_stand_in_server
  install_stand_in_chatterbox "$XDG_DATA_HOME/ptah"
  export NODE_OPTIONS="--import $VOICE_STAND_INS/plenty-of-memory.mjs"

  echo "The server is off"
  STAND_IN_SERVER=off narrate while-off
  start_part "The server is short of memory"
  STAND_IN_FREE_MEBIBYTES="$BUSY_CARD_FREE_MEBIBYTES" narrate while-busy
  start_part "The connection drops partway"
  STAND_IN_CLIPS_BEFORE_DROP=2 narrate while-dropping
  start_part "Nothing can voice it"
  rm -r "$XDG_DATA_HOME/ptah/chatterbox"
  expect_refusal
}

start_part() {
  echo
  echo "$1"
}

expect_refusal() {
  if STAND_IN_SERVER=off narrate with-nothing; then
    echo "It was voiced, though nothing could voice it" >&2
    exit 1
  fi
}

main
