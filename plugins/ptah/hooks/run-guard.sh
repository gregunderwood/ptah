#!/usr/bin/env bash
# Runs the command guard with this machine's node, or in ptah's container when it has none. The hook's input is read by whichever runs.

set -uo pipefail

readonly GUARD="$(dirname "${BASH_SOURCE[0]}")/guard-commands.mjs"
readonly NO_OBJECTION='{}'

# Exit code 2 would block the command, so a guard that gives no answer ends in a warning and never in its own exit code.
main() {
  local answer
  answer="$(run_guard)"
  case "$answer" in
    "$NO_OBJECTION") ;;
    '{"hookSpecificOutput":'*) echo "$answer" ;;
    *) warn_command_unchecked ;;
  esac
  exit 0
}

run_guard() {
  if command -v node >/dev/null; then
    node "$GUARD" --confirm
  else
    ptah guard-command --confirm
  fi
}

warn_command_unchecked() {
  echo '{"systemMessage":"ptah: this command was not checked against the hard rules, because the guard gave no answer, either with node or through the ptah launcher and its image. Run ptah --version in a shell to see why."}'
}

main
