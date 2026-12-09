#!/usr/bin/env bash
# ptah screenshots [--after-only] [--history] <pr> <page>...
# A page given as <before>=<after>, such as reports=reports/runtime, is one that moved.
# Posts before-and-after desktop and phone screenshots of a PR's pages, each taken on a throwaway app started as the project's ptah config says.
# When and how to use it: the showcase reference in the ptah plugin.

set -euo pipefail

readonly USAGE="Usage: ptah screenshots [--after-only] [--history] <pr> <page>|<before>=<after>...   e.g. ptah screenshots --history 139 reports/monthly"
readonly TOOLS_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
source "$TOOLS_ROOT/tools/lib/project.sh"
readonly SERVER_PORT="$PTAH_SCREENSHOTS_SERVER_PORT"
readonly WEB_PORT="$PTAH_SCREENSHOTS_WEB_PORT"
readonly COMMENT_MARKER="<!-- pr-screenshots -->"
readonly FULL_PAGE_SCREENSHOT="$TOOLS_ROOT/tools/lib/full-page-screenshot.mjs"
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
PAGES=()
IS_AFTER_ONLY=false
WORK_DIR=""
BASE_SHA=""
DESKTOP_WIDTH=""
PHONE_WIDTH=""

main() {
  parse_arguments "$@"
  cd "$PROJECT_ROOT"
  require_screenshots_configured
  require_pull_request_checked_out
  require_media_storage
  take_stack_lock "screenshots-$SERVER_PORT"
  require_free_port "$SERVER_PORT"
  require_free_port "$WEB_PORT"

  WORK_DIR="$(mktemp -d -t pr-screenshots.XXXXXX)"
  trap tear_down EXIT

  if ! $IS_AFTER_ONLY; then
    check_out_base
    shoot_checkout "$BASE_CHECKOUT" before
  fi
  shoot_checkout "$PROJECT_ROOT" after
  publish_screenshots
  post_comment
}

parse_arguments() {
  while [[ "${1:-}" == --* ]]; do
    case "$1" in
      --after-only) IS_AFTER_ONLY=true ;;
      --history) SHOULD_SEED_HISTORY=true ;;
      *)
        echo "$USAGE" >&2
        exit 2
        ;;
    esac
    shift
  done
  if [[ $# -lt 2 || ! "$1" =~ ^[0-9]+$ ]]; then
    echo "$USAGE" >&2
    exit 2
  fi
  PULL_REQUEST="$1"
  shift
  PAGES=("$@")
}

require_screenshots_configured() {
  [[ -n "$PTAH_APP_START" && -n "$SERVER_PORT" && -n "$WEB_PORT" ]] ||
    fail "ptah.config needs app.start and app.ports.screenshots before screenshots can be taken"
}

check_out_base() {
  BASE_SHA="$(find_pull_request_merge_base "$PULL_REQUEST")" ||
    fail "cannot find PR #$PULL_REQUEST's merge-base, for the reason above"
  say "Checking out the base, ${BASE_SHA:0:7}, for the before screenshots"
  check_out_base_worktree "$BASE_SHA" pr-screenshots
}

# The adapter's start command seeds history itself when PTAH_SEED_HISTORY is 1.
shoot_checkout() {
  local checkout=$1 label=$2
  say "Screenshots of $label, from $(git -C "$checkout" rev-parse --short HEAD)"
  start_app "$checkout" "$label" "http://localhost:$WEB_PORT$PTAH_APP_READY_PATH"
  take_screenshots "$label"
  stop_app
}

take_screenshots() {
  local label=$1
  say "Taking screenshots"
  mkdir -p "$WORK_DIR/shots"
  local page
  for page in "${PAGES[@]}"; do
    take_screenshot "$page" desktop "$label"
    take_screenshot "$page" phone "$label"
  done
}

take_screenshot() {
  local page=$1 form_factor=$2 label=$3
  local file="$WORK_DIR/shots/$(image_name "$page" "$form_factor" "$label")"
  local side_path
  side_path="$(path_on_side "$page" "$label")"
  node "$FULL_PAGE_SCREENSHOT" "$form_factor" "http://localhost:$WEB_PORT/${side_path#/}" "$file" \
    "$WORK_DIR/chrome-profile-$label" 2>>"$WORK_DIR/chrome.log" ||
    fail_with_log "no screenshot of $page at $form_factor width" chrome.log
  echo "  $page, $form_factor, $label"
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
  local page=$1
  local before_path after_path
  before_path="$(path_on_side "$page" before)"
  after_path="$(path_on_side "$page" after)"
  if [[ "$before_path" == "$after_path" ]] || $IS_AFTER_ONLY; then
    echo "### \`/${after_path#/}\`"
  else
    echo "### \`/${after_path#/}\`, before at \`/${before_path#/}\`"
  fi
}

publish_screenshots() {
  publish_media "$WORK_DIR"/shots/*.png
}

post_comment() {
  say "Posting the screenshots on PR #$PULL_REQUEST"
  read_form_factor_widths
  write_comment_body >"$WORK_DIR/comment.md"
  post_marked_comment "$COMMENT_MARKER" "$WORK_DIR/comment.md"
}

write_comment_body() {
  local image_base
  image_base="$(media_url_base)"
  echo "$COMMENT_MARKER"
  echo "## Screenshots"
  echo
  describe_what_was_taken
  local page
  for page in "${PAGES[@]}"; do
    echo
    page_heading "$page"
    echo
    if $IS_AFTER_ONLY; then
      write_after_only_table "$image_base" "$page"
    else
      write_before_and_after_table "$image_base" "$page"
    fi
  done
}

describe_what_was_taken() {
  local stack="on a throwaway app started by the project's adapter, with headless Chrome, each the full height of the page. Stored in the PR media bucket, which keeps them for $MEDIA_RETENTION_DAYS days."
  if $IS_AFTER_ONLY; then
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

tear_down() {
  local exit_status=$?
  say "Tearing down"
  tear_down_app
  remove_worktree "$BASE_CHECKOUT"
  rm -rf "$WORK_DIR"
  forget_stack_leftovers
  exit "$exit_status"
}

main "$@"
