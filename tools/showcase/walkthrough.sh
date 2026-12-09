#!/usr/bin/env bash
# ptah walkthrough [--plan <file>] <pr> [name...]
# ptah walkthrough --local [--plan <file>] [name...]
# Records the showcase plan's walkthroughs, or the named ones, with the project's recorder, uploads them with a player page, and posts them on the PR.
# A name is a plan item's id or a walkthrough's file name without its suffix; each is recorded under its plan id.
# With --local it records them and writes the player page, and uploads and posts nothing; with no plan or names it records every walkthrough.
# When and how to use it: the showcase reference in the ptah plugin.

set -euo pipefail

readonly USAGE="Usage: ptah walkthrough [--plan <file>] <pr> [name...]   or   ptah walkthrough --local [--plan <file>] [name...]"
readonly TOOLS_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
source "$TOOLS_ROOT/tools/lib/project.sh"
readonly TOOL_NAME="walkthrough"
readonly COMMENT_MARKER="<!-- showcase-walkthrough -->"
readonly WALKTHROUGHS_SOURCE="$PTAH_WALKTHROUGHS_FOLDER"
readonly WALKTHROUGH_SUFFIX="$PTAH_WALKTHROUGHS_SUFFIX"
readonly RECORDINGS_FOLDER="$PROJECT_ROOT/$PTAH_WALKTHROUGHS_RECORDINGS_FOLDER"
readonly PLAYER_TEMPLATE="$TOOLS_ROOT/tools/pr-video/player.html"
readonly MEDIA_SCRIPT="$TOOLS_ROOT/tools/showcase/walkthrough-media.mjs"

source "$TOOLS_ROOT/tools/lib/console.sh"
source "$TOOLS_ROOT/tools/lib/failure.sh"
source "$TOOLS_ROOT/tools/lib/ffmpeg.sh"
source "$TOOLS_ROOT/tools/lib/pull-request-media.sh"
source "$TOOLS_ROOT/tools/lib/stack-lock.sh"

PULL_REQUEST=""
IS_LOCAL=false
PLAN_FILE=""
REQUESTED_NAMES=()
WALKTHROUGHS=()
WALKTHROUGH_IDS=()
WORK_DIR=""
PLAYER_FOLDER=""
FFMPEG_PATH=""

main() {
  parse_arguments "$@"
  cd "$PROJECT_ROOT"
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
  if [[ "${1:-}" == --local ]]; then
    IS_LOCAL=true
    PULL_REQUEST="local"
    shift
  fi
  if [[ "${1:-}" == --plan ]]; then
    PLAN_FILE="$(realpath "${2:?$USAGE}")"
    shift 2
  fi
  if ! $IS_LOCAL; then
    [[ $# -ge 1 && "$1" =~ ^[0-9]+$ ]] || usage_error
    PULL_REQUEST="$1"
    shift
  fi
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

tear_down() {
  local exit_status=$?
  rm -rf "$WORK_DIR"
  exit "$exit_status"
}

main "$@"
