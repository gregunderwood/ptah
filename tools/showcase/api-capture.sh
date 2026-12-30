#!/usr/bin/env bash
# ptah api-examples [--plan <file>] <pr>
# ptah api-examples --local <base-ref> --plan <file>
# Runs the api-examples requests from a PR's showcase plan on a throwaway copy of the app at the merge-base and at head, and posts them.
# Each item's requests go to its own app, the default one unless the plan names another, one app's stack at a time.
# When and how to use it: the showcase reference in the ptah plugin.

set -euo pipefail

readonly USAGE="Usage: ptah api-examples [--plan <file>] <pr>   or   ptah api-examples --local <base-ref> --plan <file>"
readonly TOOLS_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
source "$TOOLS_ROOT/tools/lib/project.sh"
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
SERVER_PORT=""
WEB_PORT=""
ITEM_APPS=()
IS_HOLDING_APP_PORTS=false

main() {
  parse_capture_arguments "$@"
  require_plan_and_no_specs
  cd "$PROJECT_ROOT"
  WORK_DIR="$(mktemp -d -t api-capture.XXXXXX)"
  trap tear_down EXIT

  find_head_and_base
  read_planned_requests
  require_each_app_configured
  capture_each_app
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
  local item_apps
  item_apps="$(node "$API_CAPTURE" items "${PLAN_SOURCE[@]}" --out "$WORK_DIR/items.json")" ||
    fail "could not read the api-examples items from the plan"
  mapfile -t ITEM_APPS <<<"$item_apps"
}

require_each_app_configured() {
  local app
  for app in "${ITEM_APPS[@]}"; do
    use_app "$app"
    require_api_examples_configured
  done
}

require_api_examples_configured() {
  [[ -n "$PTAH_APP_START" && -n "$SERVER_PORT" && -n "$WEB_PORT" ]] ||
    fail "ptah.config needs a start command and apiExamples ports for $(describe_app) before API examples can be captured"
}

use_app() {
  load_app_config "$1"
  SERVER_PORT="$PTAH_API_EXAMPLES_SERVER_PORT"
  WEB_PORT="$PTAH_API_EXAMPLES_WEB_PORT"
}

capture_each_app() {
  local app
  for app in "${ITEM_APPS[@]}"; do
    use_app "$app"
    take_stack_lock "api-examples-$SERVER_PORT"
    require_free_port "$SERVER_PORT"
    require_free_port "$WEB_PORT"
    IS_HOLDING_APP_PORTS=true
    [[ -n "$BASE_CHECKOUT" ]] || check_out_base_worktree "$BASE_SHA" api-capture
    capture_checkout "$BASE_CHECKOUT" before
    capture_checkout "$PROJECT_ROOT" after
    IS_HOLDING_APP_PORTS=false
  done
}

capture_checkout() {
  local checkout=$1 label=$2
  say "API examples $label$(describe_on_app), from $(git -C "$checkout" rev-parse --short HEAD)"
  local ready_urls
  mapfile -t ready_urls < <(list_api_ready_urls "$checkout")
  start_app "$checkout" "$label" "${ready_urls[@]}"
  say "Sending the planned requests"
  node "$API_CAPTURE" run --items "$WORK_DIR/items.json" --app "$PTAH_APP_NAME" --port "$SERVER_PORT" \
    --out "$WORK_DIR/$label.json" ||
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
  # Until this run holds an app's stack and has found it free, the ports belong to another run.
  if $IS_HOLDING_APP_PORTS; then tear_down_app; fi
  remove_worktree "$BASE_WORKTREE"
  rm -rf "$WORK_DIR"
  forget_stack_leftovers
  exit "$exit_status"
}

main "$@"
