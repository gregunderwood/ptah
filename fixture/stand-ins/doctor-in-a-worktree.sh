#!/usr/bin/env bash
# fixture/stand-ins/doctor-in-a-worktree.sh
# Runs ptah doctor on a copy of the fixture project, with nx pointed at another checkout and with ptah named and used in a workflow.

set -euo pipefail

readonly PTAH_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
readonly WORK_DIR="$(mktemp -d -t doctor-in-a-worktree.XXXXXX)"
readonly WORKTREE="$WORK_DIR/notes-app"
readonly WORKFLOW="$WORKTREE/.github/workflows/gate.yml"
trap 'rm -rf "$WORK_DIR"' EXIT

main() {
  # The fixture alone, whatever this machine's own Claude Code settings hold.
  export CLAUDE_CONFIG_DIR="$WORK_DIR/claude"
  cp -r "$PTAH_ROOT/fixture" "$WORKTREE"
  echo '{}' >"$WORKTREE/nx.json"
  mkdir -p "$(dirname "$WORKFLOW")"

  show "nx still points at the main checkout"
  NX_WORKSPACE_ROOT_PATH=/srv/notes-app-main run_doctor

  show "the variable cleared in the same command"
  unset NX_WORKSPACE_ROOT_PATH
  run_doctor 'unset NX_WORKSPACE_ROOT_PATH && '

  show "a workflow with a list of project names"
  write_workflow_step 'for project in notes-app ptah; do gh repo view "$project"; done'
  run_doctor

  show "a workflow that runs ptah"
  write_workflow_step 'npm test && ptah doctor'
  run_doctor
}

show() {
  printf '\n\033[1m# %s\033[0m\n' "$1"
}

write_workflow_step() {
  printf 'jobs:\n  gate:\n    steps:\n      - run: %s\n' "$1" >"$WORKFLOW"
  tail -n 1 "$WORKFLOW"
}

run_doctor() {
  echo "$ ${1:-}ptah doctor"
  local exit_code=0
  PTAH_PROJECT_ROOT="$WORKTREE" "$PTAH_ROOT/bin/ptah" doctor 2>&1 || exit_code=$?
  echo "exit $exit_code"
}

main
