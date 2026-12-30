#!/usr/bin/env bash
# PTAH_IMAGE=<image> PTAH_HOME_VOLUME=<a new volume> fixture/stand-ins/voice-in-a-container.sh
# Installs the local voice into the launcher's volume, then finds it again from a new container. Downloads several gigabytes.

set -euo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/bare-machine.sh"

main() {
  install_launcher
  make_notes_project ~/projects/notes
  cd ~/projects/notes
  type_command "ptah voice check | grep chatterbox"
  type_command "ptah voice setup"
  echo "The voice installed, in the volume $PTAH_HOME_VOLUME."
  type_command "ptah voice check | grep chatterbox"
  type_command "ptah run hostname"
  echo "In another container, the voice found again."
}

become_bare_machine "$@"
main
