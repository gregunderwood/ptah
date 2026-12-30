#!/usr/bin/env bash
# ptah red-green [--plan <file>] <pr> [<spec>...]
# ptah red-green --local <base-ref> (--plan <file> | <spec>...)
# Proves a PR's regression specs fail at its merge-base and pass at head, and posts the proof.
# When and how to use it: the showcase reference in the ptah plugin.

set -euo pipefail

readonly USAGE="Usage: ptah red-green [--plan <file>] <pr> [<spec>...]   or   ptah red-green --local <base-ref> (--plan <file> | <spec>...)"
readonly TOOLS_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
source "$TOOLS_ROOT/tools/lib/project.sh"
readonly COMMENT_MARKER="<!-- showcase-red-green -->"
readonly RED_GREEN="$TOOLS_ROOT/tools/showcase/red-green.mjs"

source "$TOOLS_ROOT/tools/lib/console.sh"
source "$TOOLS_ROOT/tools/lib/failure.sh"
source "$TOOLS_ROOT/tools/lib/pull-request-media.sh"
source "$TOOLS_ROOT/tools/lib/base-checkout.sh"
source "$TOOLS_ROOT/tools/lib/showcase-capture.sh"

readonly TOOL_NAME="red-green"

WORK_DIR=""
IS_PROVEN=true

main() {
  parse_capture_arguments "$@"
  require_plan_or_specs
  cd "$PROJECT_ROOT"
  WORK_DIR="$(mktemp -d -t red-green.XXXXXX)"
  trap tear_down EXIT

  require_base_worktree_allowed
  find_head_and_base
  read_specs
  check_out_base_worktree "$BASE_SHA" red-green
  copy_specs_into_base
  run_specs "$BASE_CHECKOUT" base
  run_specs "$PROJECT_ROOT" head
  if $IS_LOCAL; then
    write_local_report red-green.json
    $IS_PROVEN || echo "$TOOL_NAME: not every spec is red at the base and green at head." >&2
  else
    publish_report red-green.json
  fi
  $IS_PROVEN || exit "$EXIT_NOT_EVIDENCE"
}

require_plan_or_specs() {
  ! $IS_LOCAL || [[ -n "$PLAN_FILE" || ${#NAMED_ARGUMENTS[@]} -gt 0 ]] || fail_with_usage
}

read_specs() {
  local spec_source=("${PLAN_SOURCE[@]}")
  [[ ${#NAMED_ARGUMENTS[@]} -eq 0 ]] || spec_source=("${NAMED_ARGUMENTS[@]}")
  node "$RED_GREEN" items "${spec_source[@]}" --checkout "$PROJECT_ROOT" --out "$WORK_DIR/items.json" ||
    fail "could not find the specs to prove"
}

copy_specs_into_base() {
  local spec
  while read -r spec; do
    mkdir -p "$(dirname "$BASE_CHECKOUT/$spec")"
    cp "$PROJECT_ROOT/$spec" "$BASE_CHECKOUT/$spec"
  done < <(node -e 'for (const item of require(process.argv[1])) for (const spec of item.specs) console.log(spec)' "$WORK_DIR/items.json")
}

run_specs() {
  local checkout=$1 label=$2
  say "Running the specs at $label, $(git -C "$checkout" rev-parse --short HEAD)"
  node "$RED_GREEN" run --items "$WORK_DIR/items.json" --checkout "$checkout" \
    --out "$WORK_DIR/$label.json" --log "$WORK_DIR/$label-vitest.log" ||
    fail "the specs could not be run at $label"
}

write_report() {
  local data_url=$1
  local report_status=0
  node "$RED_GREEN" report --items "$WORK_DIR/items.json" \
    --base "$WORK_DIR/base.json" --head "$WORK_DIR/head.json" \
    --base-commit "$BASE_SHA" --head-commit "$HEAD_SHA" \
    --data-url "$data_url" --out-dir "$WORK_DIR" || report_status=$?
  [[ $report_status -eq 0 || $report_status -eq $EXIT_NOT_EVIDENCE ]] || fail "could not write the report"
  [[ $report_status -eq 0 ]] || IS_PROVEN=false
}

is_report_postable() {
  $IS_PROVEN
}

tear_down() {
  local exit_status=$?
  remove_worktree "$BASE_WORKTREE"
  rm -rf "$WORK_DIR"
  exit "$exit_status"
}

main "$@"
