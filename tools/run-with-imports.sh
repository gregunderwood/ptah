#!/usr/bin/env bash
# ptah exec -- <command> [arguments...]
# Runs a project's own command with ptah's modules importable, such as a Playwright run by hand or a scenario tool that imports ptah.

set -euo pipefail

readonly USAGE="Usage: ptah exec -- <command> [arguments...]"
readonly TOOLS_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
readonly TOOL_NAME="exec"
source "$TOOLS_ROOT/tools/lib/failure.sh"
source "$TOOLS_ROOT/tools/lib/project-imports.sh"

main() {
  [[ "${1:-}" != "--" ]] || shift
  if [[ $# -eq 0 ]]; then
    echo "$USAGE" >&2
    exit 2
  fi
  require_ptah_imports_supported
  run_with_ptah_imports "$@"
}

main "$@"
