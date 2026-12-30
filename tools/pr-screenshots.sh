#!/usr/bin/env bash
# ptah screenshots [--plan <file>] [--item <id>]... <pr>
# ptah screenshots [--app <name>] [--after-only] [--history] <pr> <page>...
# With no pages, shoots each screenshots item of the PR's showcase plan, or only the --item ones, and posts one comment per item.
# Each item is shot on its own app, the default one unless the plan names another; pages given by hand are shot on --app's.
# A page given as <before>=<after>, such as reports=reports/runtime, is one that moved.
# Posts before-and-after desktop and phone screenshots of a PR's pages, each taken on a throwaway app started as the project's ptah config says.
# When and how to use it: the showcase reference in the ptah plugin.

set -euo pipefail

readonly USAGE="Usage: ptah screenshots [--plan <file>] [--item <id>]... <pr>   or   ptah screenshots [--app <name>] [--after-only] [--history] <pr> <page>|<before>=<after>...   e.g. ptah screenshots --history 139 reports/monthly"
readonly TOOLS_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
source "$TOOLS_ROOT/tools/lib/project.sh"
readonly FULL_PAGE_SCREENSHOT="$TOOLS_ROOT/tools/lib/full-page-screenshot.mjs"
readonly SCREENSHOT_ITEMS="$TOOLS_ROOT/tools/showcase/screenshot-items.mjs"
readonly AD_HOC_ITEM_ID="pr-screenshots"
readonly SIDE_BY_SIDE_DESKTOP_WIDTH=400
readonly SIDE_BY_SIDE_PHONE_WIDTH=180
readonly AFTER_ONLY_DESKTOP_WIDTH=560
readonly AFTER_ONLY_PHONE_WIDTH=200

source "$TOOLS_ROOT/tools/lib/console.sh"
source "$TOOLS_ROOT/tools/lib/failure.sh"
source "$TOOLS_ROOT/tools/lib/pull-request-media.sh"
source "$TOOLS_ROOT/tools/lib/base-checkout.sh"
source "$TOOLS_ROOT/tools/lib/stack-lock.sh"
source "$TOOLS_ROOT/tools/lib/app-stack.sh"

readonly TOOL_NAME="screenshots"

PULL_REQUEST=""
SERVER_PORT=""
WEB_PORT=""
COMMAND_LINE_PAGES=()
REQUESTED_ITEMS=()
PLAN_FILE=""
PLAN_SOURCE=()
AD_HOC_OPTIONS=()
ITEM_IDS=()
ITEM_APPS=()
ITEM_MARKERS=()
ITEM_IS_AFTER_ONLY=()
ITEM_HAS_HISTORY=()
ITEM_PAGES=()
WORK_DIR=""
BASE_SHA=""
IS_HOLDING_APP_PORTS=false
DESKTOP_WIDTH=""
PHONE_WIDTH=""

main() {
  parse_arguments "$@"
  cd "$PROJECT_ROOT"
  require_pull_request_checked_out
  require_media_storage
  WORK_DIR="$(mktemp -d -t pr-screenshots.XXXXXX)"
  trap remove_work_dir EXIT
  choose_items
  require_each_app_configured
  require_base_worktree_if_needed

  shoot_each_app
  publish_screenshots
  post_comments
  record_manifest_items
}

parse_arguments() {
  while [[ "${1:-}" == --* ]]; do
    case "$1" in
      --after-only | --history) AD_HOC_OPTIONS+=("$1") ;;
      --app) AD_HOC_OPTIONS+=("$1" "${2:?$USAGE}") && shift ;;
      --plan) PLAN_FILE="$(realpath "${2:?$USAGE}")" && shift ;;
      --item) REQUESTED_ITEMS+=("${2:?$USAGE}") && shift ;;
      *) fail_with_usage ;;
    esac
    shift
  done
  [[ $# -ge 1 && "$1" =~ ^[0-9]+$ ]] || fail_with_usage
  PULL_REQUEST="$1"
  shift
  COMMAND_LINE_PAGES=("$@")
  PLAN_SOURCE=(--pull-request "$PULL_REQUEST")
  [[ -z "$PLAN_FILE" ]] || PLAN_SOURCE=(--plan "$PLAN_FILE")
  if [[ ${#COMMAND_LINE_PAGES[@]} -gt 0 ]]; then
    [[ -z "$PLAN_FILE" && ${#REQUESTED_ITEMS[@]} -eq 0 ]] || fail_with_usage
  else
    [[ ${#AD_HOC_OPTIONS[@]} -eq 0 ]] || fail_with_usage
  fi
}

fail_with_usage() {
  echo "$USAGE" >&2
  exit 2
}

require_each_app_configured() {
  local app
  for app in $(list_item_apps); do
    use_app "$app"
    require_screenshots_configured
  done
}

require_base_worktree_if_needed() {
  local is_after_only
  for is_after_only in "${ITEM_IS_AFTER_ONLY[@]}"; do
    [[ "$is_after_only" == true ]] || require_base_worktree_allowed
  done
}

require_screenshots_configured() {
  [[ -n "$PTAH_APP_START" && -n "$SERVER_PORT" && -n "$WEB_PORT" ]] ||
    fail "ptah.config needs a start command and screenshots ports for $(describe_app) before screenshots can be taken"
}

# In the order the plan first names them, each once.
list_item_apps() {
  printf '%s\n' "${ITEM_APPS[@]}" | awk '!seen[$0]++'
}

use_app() {
  load_app_config "$1"
  SERVER_PORT="$PTAH_SCREENSHOTS_SERVER_PORT"
  WEB_PORT="$PTAH_SCREENSHOTS_WEB_PORT"
}

# One app's stack at a time, each under the lock on its own ports.
shoot_each_app() {
  trap tear_down EXIT
  local app
  for app in $(list_item_apps); do
    use_app "$app"
    take_stack_lock "screenshots-$SERVER_PORT"
    require_free_port "$SERVER_PORT"
    require_free_port "$WEB_PORT"
    IS_HOLDING_APP_PORTS=true
    shoot_items_without_history_then_with "$app"
    IS_HOLDING_APP_PORTS=false
  done
}

# Pages on the command line win; otherwise the plan says which pages each item shows, and how.
choose_items() {
  local item_lines
  if [[ ${#COMMAND_LINE_PAGES[@]} -gt 0 ]]; then
    item_lines="$(node "$SCREENSHOT_ITEMS" ad-hoc "${AD_HOC_OPTIONS[@]}" --out "$WORK_DIR/items.json" \
      -- "${COMMAND_LINE_PAGES[@]}")" ||
      fail "could not read the pages given"
  else
    say "Reading the screenshots items from the showcase plan"
    item_lines="$(node "$SCREENSHOT_ITEMS" plan "${PLAN_SOURCE[@]}" "${REQUESTED_ITEMS[@]/#/--item=}" \
      --out "$WORK_DIR/items.json")" ||
      fail "could not read the screenshots items from the plan"
  fi
  local id app marker is_after_only has_history pages
  while IFS=$'\t' read -r id app marker is_after_only has_history pages; do
    ITEM_IDS+=("$id")
    ITEM_APPS+=("$app")
    ITEM_MARKERS+=("$marker")
    ITEM_IS_AFTER_ONLY+=("$is_after_only")
    ITEM_HAS_HISTORY+=("$has_history")
    ITEM_PAGES+=("$pages")
    echo "  $id: $pages, $(describe_mode "$is_after_only")$(describe_history "$has_history")"
  done <<<"$item_lines"
}

describe_mode() {
  if [[ "$1" == true ]]; then echo "after only"; else echo "before and after"; fi
}

describe_history() {
  [[ "$1" == true ]] && echo ", with seeded history" || true
}

# Seeded history fills the app's data, so items with it and items without it each get an app of their own.
shoot_items_without_history_then_with() {
  local app=$1
  local has_history
  for has_history in false true; do
    shoot_items_with_history_setting "$app" "$has_history"
  done
}

shoot_items_with_history_setting() {
  local app=$1 has_history=$2
  local before_items=() after_items=()
  local index
  for index in "${!ITEM_IDS[@]}"; do
    [[ "${ITEM_APPS[$index]}" == "$app" && "${ITEM_HAS_HISTORY[$index]}" == "$has_history" ]] || continue
    after_items+=("$index")
    [[ "${ITEM_IS_AFTER_ONLY[$index]}" == true ]] || before_items+=("$index")
  done
  SHOULD_SEED_HISTORY="$has_history"
  if [[ ${#before_items[@]} -gt 0 ]]; then
    check_out_base_once
    shoot_checkout "$BASE_CHECKOUT" before "${before_items[@]}"
  fi
  if [[ ${#after_items[@]} -gt 0 ]]; then
    shoot_checkout "$PROJECT_ROOT" after "${after_items[@]}"
  fi
}

check_out_base_once() {
  [[ -z "$BASE_CHECKOUT" ]] || return 0
  BASE_SHA="$(find_pull_request_merge_base "$PULL_REQUEST")" ||
    fail "cannot find PR #$PULL_REQUEST's merge-base, for the reason above"
  say "Checking out the base, ${BASE_SHA:0:7}, for the before screenshots"
  check_out_base_worktree "$BASE_SHA" pr-screenshots
}

# The adapter's start command seeds history itself when PTAH_SEED_HISTORY is 1.
shoot_checkout() {
  local checkout=$1 side=$2
  local item_indexes=("${@:3}")
  say "Screenshots of $side$(describe_history "$SHOULD_SEED_HISTORY")$(describe_on_app), from $(git -C "$checkout" rev-parse --short HEAD)"
  start_app "$checkout" "$side" "http://localhost:$WEB_PORT$PTAH_APP_READY_PATH"
  take_screenshots "$side" "${item_indexes[@]}"
  stop_app
}

take_screenshots() {
  local side=$1
  local item_indexes=("${@:2}")
  say "Taking screenshots"
  local index page pages
  for index in "${item_indexes[@]}"; do
    mkdir -p "$(item_shots_folder "$index")"
    read -ra pages <<<"${ITEM_PAGES[$index]}"
    for page in "${pages[@]}"; do
      take_screenshot "$index" "$page" desktop "$side"
      take_screenshot "$index" "$page" phone "$side"
    done
  done
}

item_shots_folder() {
  local index=$1
  echo "$WORK_DIR/shots/${ITEM_IDS[$index]}"
}

take_screenshot() {
  local index=$1 page=$2 form_factor=$3 side=$4
  local file
  file="$(item_shots_folder "$index")/$(image_name "$page" "$form_factor" "$side")"
  local side_path
  side_path="$(path_on_side "$page" "$side")"
  node "$FULL_PAGE_SCREENSHOT" "$form_factor" "http://localhost:$WEB_PORT/${side_path#/}" "$file" \
    "$WORK_DIR/chrome-profile-$(describe_app_label "$side")" 2>>"$WORK_DIR/chrome.log" ||
    fail_with_log "no screenshot of $page at $form_factor width" chrome.log
  echo "  ${ITEM_IDS[$index]}: $page, $form_factor, $side"
}

read_form_factor_widths() {
  read -r DESKTOP_WIDTH PHONE_WIDTH < <(SCRIPT="$FULL_PAGE_SCREENSHOT" node --input-type=module \
    -e 'const { FORM_FACTORS } = await import(process.env.SCRIPT); console.log(FORM_FACTORS.desktop.width, FORM_FACTORS.phone.width);')
}

path_on_side() {
  local page=$1 label=$2
  if [[ "$label" == before ]]; then
    echo "${page%%=*}"
  else
    echo "${page#*=}"
  fi
}

image_name() {
  local after_path form_factor=$2 label=$3
  after_path="$(path_on_side "$1" after)"
  after_path="${after_path#/}"
  echo "${after_path//\//-}-$form_factor-$label.png"
}

page_heading() {
  local page=$1 is_after_only=$2
  local before_path after_path
  before_path="$(path_on_side "$page" before)"
  after_path="$(path_on_side "$page" after)"
  if [[ "$before_path" == "$after_path" || "$is_after_only" == true ]]; then
    echo "### \`/${after_path#/}\`"
  else
    echo "### \`/${after_path#/}\`, before at \`/${before_path#/}\`"
  fi
}

# Uploaded as a tree, since each item's folder keeps its shots apart from another item's over the same page.
publish_screenshots() {
  say "Uploading to s3://$MEDIA_BUCKET/$MEDIA_FOLDER"
  upload_folder "$WORK_DIR/shots" "$MEDIA_CACHE_CONTROL"
}

post_comments() {
  say "Posting the screenshots on PR #$PULL_REQUEST"
  read_form_factor_widths
  local index
  for index in "${!ITEM_IDS[@]}"; do
    write_comment_body "$index" >"$WORK_DIR/comment-$index.md"
    post_marked_comment "${ITEM_MARKERS[$index]}" "$WORK_DIR/comment-$index.md"
  done
}

record_manifest_items() {
  say "Recording them in the showcase manifest"
  node "$SCREENSHOT_ITEMS" manifest --items "$WORK_DIR/items.json" --shots "$WORK_DIR/shots" \
    --media-url "$(media_url_base)" --commit "$HEAD_SHA" --pull-request "$PULL_REQUEST"
}

write_comment_body() {
  local index=$1
  local image_base is_after_only="${ITEM_IS_AFTER_ONLY[$index]}"
  image_base="$(media_url_base)/${ITEM_IDS[$index]}"
  echo "${ITEM_MARKERS[$index]}"
  echo "## Screenshots"
  echo
  describe_plan_item "$index"
  describe_what_was_taken "$is_after_only"
  local page pages
  read -ra pages <<<"${ITEM_PAGES[$index]}"
  for page in "${pages[@]}"; do
    echo
    page_heading "$page" "$is_after_only"
    echo
    if [[ "$is_after_only" == true ]]; then
      write_after_only_table "$image_base" "$page"
    else
      write_before_and_after_table "$image_base" "$page"
    fi
  done
}

describe_plan_item() {
  local index=$1
  [[ "${ITEM_IDS[$index]}" != "$AD_HOC_ITEM_ID" ]] || return 0
  echo "For the showcase plan's \`${ITEM_IDS[$index]}\` item."
  echo
}

describe_what_was_taken() {
  local is_after_only=$1
  local stack="on a throwaway app started by the project's adapter, with headless Chrome, each the full height of the page. Stored in the PR media bucket, which keeps them for $MEDIA_RETENTION_DAYS days."
  if [[ "$is_after_only" == true ]]; then
    echo "Taken at \`${HEAD_SHA:0:7}\` by \`ptah screenshots\` $stack"
  else
    echo "Before is the base, \`${BASE_SHA:0:7}\`; after is this PR, \`${HEAD_SHA:0:7}\`. Taken by \`ptah screenshots\` $stack"
  fi
}

write_before_and_after_table() {
  local image_base=$1 page=$2
  echo "| | Before | After |"
  echo "| --- | --- | --- |"
  echo "| Desktop, $DESKTOP_WIDTH px | $(image_tag "$image_base" "$page" desktop before "$SIDE_BY_SIDE_DESKTOP_WIDTH") | $(image_tag "$image_base" "$page" desktop after "$SIDE_BY_SIDE_DESKTOP_WIDTH") |"
  echo "| Phone, $PHONE_WIDTH px | $(image_tag "$image_base" "$page" phone before "$SIDE_BY_SIDE_PHONE_WIDTH") | $(image_tag "$image_base" "$page" phone after "$SIDE_BY_SIDE_PHONE_WIDTH") |"
}

write_after_only_table() {
  local image_base=$1 page=$2
  echo "| Desktop, $DESKTOP_WIDTH px | Phone, $PHONE_WIDTH px |"
  echo "| --- | --- |"
  echo "| $(image_tag "$image_base" "$page" desktop after "$AFTER_ONLY_DESKTOP_WIDTH") | $(image_tag "$image_base" "$page" phone after "$AFTER_ONLY_PHONE_WIDTH") |"
}

image_tag() {
  local image_base=$1 page=$2 form_factor=$3 label=$4 width=$5
  echo "<img src=\"$image_base/$(image_name "$page" "$form_factor" "$label")\" width=\"$width\">"
}

remove_work_dir() {
  rm -rf "$WORK_DIR"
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
