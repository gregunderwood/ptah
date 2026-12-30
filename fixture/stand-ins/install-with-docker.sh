#!/usr/bin/env bash
# PTAH_IMAGE=<image> fixture/stand-ins/install-with-docker.sh
# Installs the launcher with the README's command on a machine without ptah's tools, then runs ptah in a project.

set -euo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/bare-machine.sh"

main() {
  echo "This machine has $(docker --version), and:"
  list_missing_tools
  echo "So none of ptah's tools are here."

  type_command "$(read_install_command)"
  type_command "ls -l ~/.local/bin"
  echo "The launcher installed, and nothing else."

  make_notes_project ~/projects/notes
  type_command "cd ~/projects/notes"
  type_command "ptah --version"
  type_command "ptah config check"
  type_command "ptah doctor"
  echo "And the doctor has run."
}

become_bare_machine "$@"
main
