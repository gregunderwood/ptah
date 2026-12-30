#!/usr/bin/env bash
# ptah exec -- <command> [arguments...]
# Runs a project's own command with ptah's modules importable, such as a Playwright run by hand or a scenario tool that imports ptah.

set -euo pipefail

readonly USAGE="Usage: ptah exec -- <command> [arguments...]"
readonly TOOLS_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
readonly TOOL_NAME="exec"
readonly EXIT_NOT_RUNNABLE=126
readonly EXIT_NOT_FOUND=127
source "$TOOLS_ROOT/tools/lib/failure.sh"
source "$TOOLS_ROOT/tools/lib/project-imports.sh"

main() {
  [[ "${1:-}" != "--" ]] || shift
  if [[ $# -eq 0 ]]; then
    echo "$USAGE" >&2
    exit 2
  fi
  require_ptah_imports_supported
  require_command "$1"
  become_command_with_ptah_imports "$@"
}

require_command() {
  type -P -- "$1" >/dev/null && return
  if [[ "$1" == */* && -e "$1" ]]; then
    refuse_command "$1" "is not a program that can be run" "$EXIT_NOT_RUNNABLE"
  fi
  refuse_command "$1" "was not found" "$EXIT_NOT_FOUND"
}

refuse_command() {
  local command=$1 reason=$2 exit_code=$3
  echo "ptah $TOOL_NAME: $command $reason" >&2
  exit "$exit_code"
}

main "$@"
