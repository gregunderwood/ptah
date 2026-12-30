#!/usr/bin/env bash
# Runs the command guard with this machine's node, or in ptah's container when it has none. The hook's input is read by whichever runs.

set -uo pipefail

readonly GUARD="$(dirname "${BASH_SOURCE[0]}")/guard-commands.mjs"

# Exit code 2 would block the command, so a guard that cannot run ends in a warning and never in its own exit code.
main() {
  run_guard || warn_command_unchecked
  exit 0
}

run_guard() {
  if command -v node >/dev/null; then
    node "$GUARD"
  else
    ptah guard-command
  fi
}

warn_command_unchecked() {
  echo '{"systemMessage":"ptah: this command was not checked against the hard rules, because the guard could run neither with node nor with the ptah launcher and its image. Run ptah --version in a shell to see why."}'
}

main
