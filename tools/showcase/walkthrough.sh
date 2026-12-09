#!/usr/bin/env bash
# ptah walkthrough [--plan <file>] <pr> [name...]
# ptah walkthrough --local [--plan <file>] [name...]
# ptah walkthrough --local --box <address> <demo>...
# Records the showcase plan's walkthroughs, or the named ones, with the project's recorder, uploads them with a player page, and posts them on the PR.
# A name is a plan item's id or a walkthrough's file name without its suffix; each is recorded under its plan id.
# With --local it records them and writes the player page, and uploads and posts nothing; with no plan or names it records every walkthrough.
# With --box it records the named demos on a dev box the adapter lists, with no stack, and writes an mp4 and a GIF for each, uploading nothing.
# When and how to use it: the showcase reference in the ptah plugin.

set -euo pipefail

readonly USAGE="Usage: ptah walkthrough [--plan <file>] <pr> [name...]   or   ptah walkthrough --local [--plan <file>] [name...]   or   ptah walkthrough --local --box <address> <demo>..."
readonly TOOLS_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
source "$TOOLS_ROOT/tools/lib/project.sh"
readonly TOOL_NAME="walkthrough"
readonly COMMENT_MARKER="<!-- showcase-walkthrough -->"
readonly WALKTHROUGHS_SOURCE="$PTAH_WALKTHROUGHS_FOLDER"
readonly WALKTHROUGH_SUFFIX="$PTAH_WALKTHROUGHS_SUFFIX"
readonly RECORDINGS_FOLDER="$PROJECT_ROOT/$PTAH_WALKTHROUGHS_RECORDINGS_FOLDER"
readonly PLAYER_TEMPLATE="$TOOLS_ROOT/tools/pr-video/player.html"
readonly MEDIA_SCRIPT="$TOOLS_ROOT/tools/showcase/walkthrough-media.mjs"
readonly CHECK_BOX_SCRIPT="$TOOLS_ROOT/tools/showcase/check-box.mjs"
readonly DEMOS_SOURCE="$PTAH_DEMOS_FOLDER"
readonly DEMO_SUFFIX="$PTAH_DEMOS_SUFFIX"
readonly DEMO_RECORDINGS_FOLDER="$PROJECT_ROOT/$PTAH_DEMOS_RECORDINGS_FOLDER"

source "$TOOLS_ROOT/tools/lib/console.sh"
source "$TOOLS_ROOT/tools/lib/failure.sh"
source "$TOOLS_ROOT/tools/lib/ffmpeg.sh"
source "$TOOLS_ROOT/tools/lib/pull-request-media.sh"
source "$TOOLS_ROOT/tools/lib/stack-lock.sh"

PULL_REQUEST=""
IS_LOCAL=false
PLAN_FILE=""
BOX_ADDRESS=""
REQUESTED_NAMES=()
WALKTHROUGHS=()
WALKTHROUGH_IDS=()
WORK_DIR=""
PLAYER_FOLDER=""
FFMPEG_PATH=""

main() {
  parse_arguments "$@"
  cd "$PROJECT_ROOT"
  if [[ -n "$BOX_ADDRESS" ]]; then
    record_demos_on_box
    return
  fi
  record_walkthroughs_on_stack
}

record_walkthroughs_on_stack() {
  require_walkthroughs_configured
  require_publishing_ready
  FFMPEG_PATH="$(find_ffmpeg)"
  choose_walkthroughs
  take_stack_lock e2e
  WORK_DIR="$(mktemp -d -t walkthrough.XXXXXX)"
  trap tear_down EXIT

  record_walkthroughs
  write_player
  convert_videos_to_gifs
  if $IS_LOCAL; then
    say_nothing_posted
    return
  fi
  publish_media "$PLAYER_FOLDER"/*
  post_walkthrough_comment
  update_manifest
}

parse_arguments() {
  while [[ "${1:-}" == --* ]]; do
    case "$1" in
      --local) IS_LOCAL=true && PULL_REQUEST="local" ;;
      --plan) PLAN_FILE="$(realpath "${2:?$USAGE}")" && shift ;;
      --box) BOX_ADDRESS="${2:?$USAGE}" && shift ;;
      *) usage_error ;;
    esac
    shift
  done
  if [[ -n "$BOX_ADDRESS" ]]; then
    parse_demo_arguments "$@"
    return
  fi
  if ! $IS_LOCAL; then
    [[ $# -ge 1 && "$1" =~ ^[0-9]+$ ]] || usage_error
    PULL_REQUEST="$1"
    shift
  fi
  REQUESTED_NAMES=("$@")
}

parse_demo_arguments() {
  $IS_LOCAL || fail "a box records only under --local, which uploads and posts nothing"
  [[ -z "$PLAN_FILE" ]] || fail "a box records demos by name, not a showcase plan's walkthroughs"
  [[ $# -ge 1 ]] || usage_error
  REQUESTED_NAMES=("$@")
}

require_publishing_ready() {
  if $IS_LOCAL; then
    HEAD_SHA="$(git -C "$PROJECT_ROOT" rev-parse HEAD)"
    return
  fi
  require_pull_request_checked_out
  require_media_storage
}

require_walkthroughs_configured() {
  [[ -n "$PTAH_WALKTHROUGHS_RECORD" && -n "$WALKTHROUGHS_SOURCE" ]] ||
    fail "ptah.config needs the walkthroughs section before walkthroughs can be recorded"
}

usage_error() {
  echo "$USAGE" >&2
  exit 2
}

choose_walkthroughs() {
  local plan_source=()
  if [[ -n "$PLAN_FILE" ]]; then
    plan_source=(--plan "$PLAN_FILE")
  elif ! $IS_LOCAL; then
    plan_source=(--pull-request "$PULL_REQUEST")
  elif [[ ${#REQUESTED_NAMES[@]} -eq 0 ]]; then
    name_every_walkthrough
  fi
  local chosen
  chosen="$(PTAH_WALKTHROUGHS_FOLDER="$WALKTHROUGHS_SOURCE" PTAH_WALKTHROUGHS_SUFFIX="$WALKTHROUGH_SUFFIX" \
    node "$MEDIA_SCRIPT" choose "${plan_source[@]}" "${REQUESTED_NAMES[@]}")" ||
    fail "could not choose the walkthroughs, for the reason above"
  local id name
  while IFS=$'\t' read -r id name; do
    [[ -f "$WALKTHROUGHS_SOURCE/$name$WALKTHROUGH_SUFFIX" ]] ||
      fail "there is no walkthrough $WALKTHROUGHS_SOURCE/$name$WALKTHROUGH_SUFFIX"
    WALKTHROUGH_IDS+=("$id")
    WALKTHROUGHS+=("$name")
    echo "  $id: $WALKTHROUGHS_SOURCE/$name$WALKTHROUGH_SUFFIX"
  done <<<"$chosen"
}

# A local run with no plan to read records every walkthrough in the folder.
name_every_walkthrough() {
  local script
  for script in "$WALKTHROUGHS_SOURCE"/*"$WALKTHROUGH_SUFFIX"; do
    REQUESTED_NAMES+=("$(basename "$script" "$WALKTHROUGH_SUFFIX")")
  done
}

# Cleared first, so a walkthrough left out of this run cannot be posted from an older one.
# The project's recorder gets the scripts as arguments and writes one folder per walkthrough into its recordings folder.
record_walkthroughs() {
  say "Recording ${WALKTHROUGHS[*]}"
  rm -rf "$RECORDINGS_FOLDER"
  local scripts=()
  local name
  for name in "${WALKTHROUGHS[@]}"; do
    scripts+=("$WALKTHROUGHS_SOURCE/$name$WALKTHROUGH_SUFFIX")
  done
  FFMPEG="$FFMPEG_PATH" PTAH_RECORDINGS_FOLDER="$RECORDINGS_FOLDER" \
    bash -c "$PTAH_WALKTHROUGHS_RECORD"' "$@"' _ "${scripts[@]}" >"$WORK_DIR/stack.log" 2>&1 ||
    fail_with_log "a walkthrough failed, so there is nothing worth posting" stack.log
  grep -E " s at the (review|present) tempo|^  (scene|the walkthrough) " "$WORK_DIR/stack.log" || true
}

# Kept in dist, not the work folder, so the player can still be opened locally after this script ends.
write_player() {
  PLAYER_FOLDER="$PROJECT_ROOT/dist/showcase/$PULL_REQUEST/walkthrough-player"
  say "Writing the player page to $PLAYER_FOLDER"
  rm -rf "$PLAYER_FOLDER"
  mkdir -p "$PLAYER_FOLDER"
  cp "$PLAYER_TEMPLATE" "$PLAYER_FOLDER/index.html"
  local named_ids=() index
  for index in "${!WALKTHROUGHS[@]}"; do
    named_ids+=("${WALKTHROUGHS[$index]}=${WALKTHROUGH_IDS[$index]}")
  done
  PTAH_WALKTHROUGHS_FOLDER="$WALKTHROUGHS_SOURCE" PTAH_WALKTHROUGHS_SUFFIX="$WALKTHROUGH_SUFFIX" \
    node "$MEDIA_SCRIPT" player "$RECORDINGS_FOLDER" "$PLAYER_FOLDER" "$PULL_REQUEST" "${HEAD_SHA:0:7}" "${named_ids[@]}"
}

convert_videos_to_gifs() {
  say "Converting the walkthroughs to GIFs"
  local video
  for video in "$PLAYER_FOLDER"/*.mp4; do
    "$FFMPEG_PATH" -v error -y -i "$video" -vf "$SHOWCASE_GIF_FILTER" "${video%.mp4}.gif"
    echo "  $(basename "${video%.mp4}.gif")"
  done
}

post_walkthrough_comment() {
  say "Posting the walkthroughs on PR #$PULL_REQUEST"
  node "$MEDIA_SCRIPT" comment "$PLAYER_FOLDER" "$(media_url_base)" "$COMMENT_MARKER" >"$WORK_DIR/comment.md"
  post_marked_comment "$COMMENT_MARKER" "$WORK_DIR/comment.md"
}

update_manifest() {
  local manifest="$PROJECT_ROOT/dist/showcase/$PULL_REQUEST/manifest.json"
  node "$MEDIA_SCRIPT" manifest "$PLAYER_FOLDER" "$(media_url_base)" "$COMMENT_MARKER" "$manifest"
  say "Updated $manifest"
}

say_nothing_posted() {
  say "Nothing posted or uploaded. The player page:"
  echo "  $PLAYER_FOLDER/index.html"
}

# No stack and no lock: a demo drives the box's own app, and leaves it as the viewer last saw it.
record_demos_on_box() {
  require_demos_configured
  node "$CHECK_BOX_SCRIPT" "$BOX_ADDRESS" || exit 1
  choose_demos
  FFMPEG_PATH="$(find_ffmpeg)"
  WORK_DIR="$(mktemp -d -t walkthrough.XXXXXX)"
  trap tear_down EXIT

  record_demos
  convert_demos_to_gifs
  say_where_the_demos_are
}

require_demos_configured() {
  [[ -n "$PTAH_DEMOS_RECORD" && -n "$DEMOS_SOURCE" ]] ||
    fail "ptah.config needs the demos section before demos can be recorded on a box"
}

# A stack walkthrough sets up and clears its own data, which a real box must never have done to it.
choose_demos() {
  local name
  for name in "${REQUESTED_NAMES[@]}"; do
    [[ "$name" != */* ]] || fail "$name is a path; give a demo by its name in $DEMOS_SOURCE"
    ! is_stack_walkthrough "$name" ||
      fail "$name is a stack walkthrough; a box records only demos from $DEMOS_SOURCE"
    [[ -f "$DEMOS_SOURCE/$name$DEMO_SUFFIX" ]] || fail "there is no demo $DEMOS_SOURCE/$name$DEMO_SUFFIX"
    echo "  $name: $DEMOS_SOURCE/$name$DEMO_SUFFIX"
  done
}

is_stack_walkthrough() {
  [[ -n "$WALKTHROUGHS_SOURCE" && -f "$WALKTHROUGHS_SOURCE/$1$WALKTHROUGH_SUFFIX" ]]
}

record_demos() {
  say "Recording ${REQUESTED_NAMES[*]} on $BOX_ADDRESS"
  local scripts=()
  local name
  for name in "${REQUESTED_NAMES[@]}"; do
    rm -rf "$DEMO_RECORDINGS_FOLDER/$name"
    scripts+=("$DEMOS_SOURCE/$name$DEMO_SUFFIX")
  done
  FFMPEG="$FFMPEG_PATH" PTAH_BOX_URL="$BOX_ADDRESS" PTAH_RECORDINGS_FOLDER="$DEMO_RECORDINGS_FOLDER" \
    bash -c "$PTAH_DEMOS_RECORD"' "$@"' _ "${scripts[@]}" >"$WORK_DIR/demos.log" 2>&1 ||
    fail_with_log "a demo failed on $BOX_ADDRESS, which is left as the demo left it" demos.log
  grep -E " s at the (review|present) tempo|^  (scene|the walkthrough) " "$WORK_DIR/demos.log" || true
}

convert_demos_to_gifs() {
  say "Converting the demos to GIFs"
  local name video
  for name in "${REQUESTED_NAMES[@]}"; do
    video="$DEMO_RECORDINGS_FOLDER/$name/$name.mp4"
    [[ -f "$video" ]] || fail "the demo $name left no $video"
    "$FFMPEG_PATH" -v error -y -i "$video" -vf "$SHOWCASE_GIF_FILTER" "${video%.mp4}.gif"
  done
}

say_where_the_demos_are() {
  say "Nothing posted or uploaded. The recordings:"
  local name
  for name in "${REQUESTED_NAMES[@]}"; do
    echo "  $DEMO_RECORDINGS_FOLDER/$name/$name.mp4"
    echo "  $DEMO_RECORDINGS_FOLDER/$name/$name.gif"
  done
}

tear_down() {
  local exit_status=$?
  rm -rf "$WORK_DIR"
  exit "$exit_status"
}

main "$@"
