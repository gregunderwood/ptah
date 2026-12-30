#!/usr/bin/env bash
# PTAH_IMAGE=<image> fixture/stand-ins/guard-without-node.sh
# Gives the plugin's hook two commits, as Claude Code does before it runs a command, on a machine that has no node.

set -euo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/bare-machine.sh"

readonly GUARD_HOOK="$PTAH_CHECKOUT/plugins/ptah/hooks/run-guard.sh"
readonly ATTRIBUTED_COMMIT='git commit -m "feat: sort the notes" --trailer "Co-Authored-By: Claude <noreply@anthropic.com>"'
readonly ORDINARY_COMMIT='git commit -m "feat: sort the notes"'

main() {
  install_launcher
  make_notes_project ~/projects/notes
  cd ~/projects/notes
  type_command "command -v node || echo 'no node here'"

  ask_the_hook "$ATTRIBUTED_COMMIT"
  [[ "$HOOK_ANSWER" == *'"permissionDecision":"deny"'* ]]
  echo "The attributed commit refused."

  ask_the_hook "$ORDINARY_COMMIT"
  [[ -z "$HOOK_ANSWER" ]]
  echo "No objection: the ordinary commit allowed."
}

ask_the_hook() {
  local command=$1
  printf '\nClaude is about to run:\n  %s\n' "$command"
  local started_at finished_at
  started_at="$(date +%s%3N)"
  HOOK_ANSWER="$(write_hook_input "$command" | bash "$GUARD_HOOK")"
  finished_at="$(date +%s%3N)"
  echo "The hook answered in $((finished_at - started_at)) ms:"
  echo "  ${HOOK_ANSWER:-nothing, so the command runs}"
}

write_hook_input() {
  local command=$1
  printf '{"tool_name":"Bash","cwd":"%s","tool_input":{"command":"%s"}}' "$PWD" "${command//\"/\\\"}"
}

become_bare_machine "$@"
main
