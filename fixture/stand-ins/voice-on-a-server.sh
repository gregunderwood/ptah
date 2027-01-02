#!/usr/bin/env bash
# fixture/stand-ins/voice-on-a-server.sh
# Voices a real narration on the voice server that ssh knows as voice-server, then again with no server set, reusing every clip.
set -euo pipefail

source "$(dirname "$0")/voice-server/narrate.sh"

main() {
  trap 'rm -rf "$WORK_DIR"' EXIT
  make_project
  echo "On the voice server"
  narrate
  echo
  echo "With no server set"
  PTAH_VOICE_HOST=none narrate
}

main
