#!/usr/bin/env bash
# ptah api-examples [--plan <file>] <pr>
# ptah api-examples --local <base-ref> --plan <file>
# Runs the api-examples requests from a PR's showcase plan on a throwaway copy of the app at the merge-base and at head, and posts them.
# When and how to use it: the showcase reference in the ptah plugin.

set -euo pipefail

readonly USAGE="Usage: ptah api-examples [--plan <file>] <pr>   or   ptah api-examples --local <base-ref> --plan <file>"
readonly TOOLS_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
source "$TOOLS_ROOT/tools/lib/project.sh"
readonly SERVER_PORT="$PTAH_API_EXAMPLES_SERVER_PORT"
readonly WEB_PORT="$PTAH_API_EXAMPLES_WEB_PORT"
readonly COMMENT_MARKER="<!-- showcase-api-examples -->"
readonly API_CAPTURE="$TOOLS_ROOT/tools/showcase/api-capture.mjs"

source "$TOOLS_ROOT/tools/lib/console.sh"
source "$TOOLS_ROOT/tools/lib/failure.sh"
source "$TOOLS_ROOT/tools/lib/pull-request-media.sh"
source "$TOOLS_ROOT/tools/lib/base-checkout.sh"
source "$TOOLS_ROOT/tools/lib/showcase-capture.sh"
source "$TOOLS_ROOT/tools/lib/stack-lock.sh"
source "$TOOLS_ROOT/tools/lib/app-stack.sh"

readonly TOOL_NAME="api-examples"

WORK_DIR=""

main() {
  parse_capture_arguments "$@"
  require_plan_and_no_specs
  require_api_examples_configured
  cd "$PROJECT_ROOT"
  WORK_DIR="$(mktemp -d -t api-capture.XXXXXX)"
  trap tear_down EXIT

  find_head_and_base
  read_planned_requests
  take_stack_lock "api-examples-$SERVER_PORT"
  require_free_port "$SERVER_PORT"
  require_free_port "$WEB_PORT"

  check_out_base_worktree "$BASE_SHA" api-capture
  capture_checkout "$BASE_CHECKOUT" before
  capture_checkout "$PROJECT_ROOT" after
  if $IS_LOCAL; then
    write_local_report api.json
  else
    publish_report api.json
  fi
}

require_plan_and_no_specs() {
  [[ ${#NAMED_ARGUMENTS[@]} -eq 0 ]] || fail_with_usage
  ! $IS_LOCAL || [[ -n "$PLAN_FILE" ]] || fail_with_usage
}

read_planned_requests() {
  node "$API_CAPTURE" items "${PLAN_SOURCE[@]}" --out "$WORK_DIR/items.json" ||
    fail "could not read the api-examples items from the plan"
}

require_api_examples_configured() {
  [[ -n "$PTAH_APP_START" && -n "$SERVER_PORT" && -n "$WEB_PORT" ]] ||
    fail "ptah.config needs app.start and app.ports.apiExamples before API examples can be captured"
}

capture_checkout() {
  local checkout=$1 label=$2
  say "API examples $label, from $(git -C "$checkout" rev-parse --short HEAD)"
  start_app "$checkout" "$label" "http://127.0.0.1:$SERVER_PORT$PTAH_APP_API_READY_PATH"
  say "Sending the planned requests"
  node "$API_CAPTURE" run --items "$WORK_DIR/items.json" --port "$SERVER_PORT" --out "$WORK_DIR/$label.json" ||
    fail "the requests could not be sent to the $label app"
  stop_app
}

write_report() {
  local data_url=$1
  node "$API_CAPTURE" report --items "$WORK_DIR/items.json" \
    --before "$WORK_DIR/before.json" --after "$WORK_DIR/after.json" \
    --base-commit "$BASE_SHA" --head-commit "$HEAD_SHA" \
    --pull-request "$PULL_REQUEST" --data-url "$data_url" --out-dir "$WORK_DIR"
}

is_report_postable() {
  true
}

tear_down() {
  local exit_status=$?
  say "Tearing down"
  tear_down_app
  remove_worktree "$BASE_WORKTREE"
  rm -rf "$WORK_DIR"
  forget_stack_leftovers
  exit "$exit_status"
}

main "$@"
