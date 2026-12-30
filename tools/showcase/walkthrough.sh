#!/usr/bin/env bash
# ptah walkthrough [--app <name>] [--plan <file>] <pr> [name...]
# ptah walkthrough --local [--voiced] [--app <name>] [--plan <file>] [name...]
# ptah walkthrough --local --box <address> <demo>...
# ptah walkthrough --local --fast-scenes <recording folder> [scene title...]
# Records the showcase plan's walkthroughs, or the named ones, with the project's recorder, uploads them with a player page, and posts them on the PR.
# A name is a plan item's id or a walkthrough's file name without its suffix; each is recorded under its plan id.
# Each plan item is recorded by its own app's recorder, from that app's folder; a file name given by hand is --app's, the default app's unless named.
# Each video on a PR speaks its captions as each step happens; one that cannot be voiced is posted silent, with a warning.
# With --local it records them and writes the player page, and uploads and posts nothing; with no plan or names it records every walkthrough of --app's; the videos are silent unless --voiced is given.
# With --box it records the named demos on a dev box the adapter lists, with no stack, and writes an mp4 and a GIF for each, uploading nothing.
# With --fast-scenes it renders a finished recording again with exactly the scenes named playing fast, from its real-time video and timeline, recording nothing.
# When and how to use it: the showcase reference in the ptah plugin.

set -euo pipefail

readonly USAGE="Usage: ptah walkthrough [--app <name>] [--plan <file>] <pr> [name...]   or   ptah walkthrough --local [--voiced] [--app <name>] [--plan <file>] [name...]   or   ptah walkthrough --local --box <address> <demo>...   or   ptah walkthrough --local --fast-scenes <recording folder> [scene title...]"
readonly TOOLS_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
source "$TOOLS_ROOT/tools/lib/project.sh"
readonly TOOL_NAME="walkthrough"
readonly COMMENT_MARKER="<!-- showcase-walkthrough -->"
readonly PLAYER_TEMPLATE="$TOOLS_ROOT/tools/pr-video/player.html"
readonly MEDIA_SCRIPT="$TOOLS_ROOT/tools/showcase/walkthrough-media.mjs"
readonly RENDER_AGAIN_SCRIPT="$TOOLS_ROOT/tools/walkthrough/render-again.mjs"
readonly SCENE_LINES=" s at the (review|present) tempo|^  (scene|the walkthrough|  caption) "
readonly CHECK_BOX_SCRIPT="$TOOLS_ROOT/tools/showcase/check-box.mjs"
readonly DEMOS_SOURCE="$PTAH_DEMOS_FOLDER"
readonly DEMO_SUFFIX="$PTAH_DEMOS_SUFFIX"
readonly DEMO_RECORDINGS_FOLDER="$PROJECT_ROOT/$PTAH_DEMOS_RECORDINGS_FOLDER"

source "$TOOLS_ROOT/tools/lib/console.sh"
source "$TOOLS_ROOT/tools/lib/failure.sh"
source "$TOOLS_ROOT/tools/lib/ffmpeg.sh"
source "$TOOLS_ROOT/tools/lib/project-imports.sh"
source "$TOOLS_ROOT/tools/lib/spoken-recording.sh"
source "$TOOLS_ROOT/tools/lib/pull-request-media.sh"
source "$TOOLS_ROOT/tools/lib/stack-lock.sh"

PULL_REQUEST=""
IS_LOCAL=false
PLAN_FILE=""
BOX_ADDRESS=""
RECORDING_FOLDER=""
FAST_SCENE_TITLES=()
REQUESTED_APP=""
REQUESTED_NAMES=()
WALKTHROUGHS=()
WALKTHROUGH_IDS=()
WALKTHROUGH_APPS=()
WALKTHROUGH_SCRIPTS=()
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
  if [[ -n "$RECORDING_FOLDER" ]]; then
    render_recording_again
    return
  fi
  record_walkthroughs_on_stack
}

record_walkthroughs_on_stack() {
  require_publishing_ready
  FFMPEG_PATH="$(find_ffmpeg)"
  choose_walkthroughs
  take_stack_lock e2e
  WORK_DIR="$(mktemp -d -t walkthrough.XXXXXX)"
  trap tear_down EXIT

  record_walkthroughs
  convert_videos_to_gifs
  if is_recording_spoken; then speak_walkthroughs; fi
  write_player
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
      --voiced) IS_VOICED_LOCALLY=true ;;
      --plan) PLAN_FILE="$(realpath "${2:?$USAGE}")" && shift ;;
      --app) REQUESTED_APP="${2:?$USAGE}" && shift ;;
      --box) BOX_ADDRESS="${2:?$USAGE}" && shift ;;
      --fast-scenes) RECORDING_FOLDER="${2:?$USAGE}" && shift ;;
      *) usage_error ;;
    esac
    shift
  done
  if $IS_VOICED_LOCALLY; then require_voicing_a_local_run; fi
  if [[ -n "$RECORDING_FOLDER" ]]; then
    parse_fast_scene_arguments "$@"
    return
  fi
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

require_voicing_a_local_run() {
  $IS_LOCAL || fail "--voiced is for --local; a PR's walkthroughs are always voiced"
  [[ -z "$BOX_ADDRESS$RECORDING_FOLDER" ]] || fail "--voiced goes with walkthroughs only; ptah demo speaks a demo's clips itself"
}

parse_demo_arguments() {
  $IS_LOCAL || fail "a box records only under --local, which uploads and posts nothing"
  [[ -z "$PLAN_FILE" ]] || fail "a box records demos by name, not a showcase plan's walkthroughs"
  [[ -z "$REQUESTED_APP" ]] || fail "a box records demos, which belong to no app"
  [[ $# -ge 1 ]] || usage_error
  REQUESTED_NAMES=("$@")
}

parse_fast_scene_arguments() {
  $IS_LOCAL || fail "a recording is rendered again only under --local, which uploads and posts nothing"
  [[ -z "$PLAN_FILE$REQUESTED_APP$BOX_ADDRESS" ]] || fail "--fast-scenes takes a recording folder and its scenes, with no plan, app or box"
  [[ -d "$RECORDING_FOLDER" ]] || fail "there is no recording folder $RECORDING_FOLDER"
  RECORDING_FOLDER="$(realpath "$RECORDING_FOLDER")"
  FAST_SCENE_TITLES=("$@")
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
  [[ -n "$PTAH_WALKTHROUGHS_RECORD" && -n "$PTAH_WALKTHROUGHS_FOLDER" ]] ||
    fail "ptah.config needs the walkthroughs section for $(describe_app) before walkthroughs can be recorded"
  require_ptah_imports_supported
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
  fi
  local chosen
  chosen="$(node "$MEDIA_SCRIPT" choose ${REQUESTED_APP:+--app "$REQUESTED_APP"} "${plan_source[@]}" "${REQUESTED_NAMES[@]}")" ||
    fail "could not choose the walkthroughs, for the reason above"
  local id app name script
  while IFS=$'\t' read -r id app name script; do
    [[ -f "$script" ]] || fail "there is no walkthrough $script"
    WALKTHROUGH_IDS+=("$id")
    WALKTHROUGH_APPS+=("$app")
    WALKTHROUGHS+=("$name")
    WALKTHROUGH_SCRIPTS+=("$script")
    echo "  $id: $script"
  done <<<"$chosen"
  require_names_apart
}

# The recordings of every app are gathered in one folder by name, so two apps' walkthroughs cannot share one.
require_names_apart() {
  local repeated
  repeated="$(printf '%s\n' "${WALKTHROUGHS[@]}" | sort | uniq -d)"
  [[ -z "$repeated" ]] || fail "two walkthroughs are named $repeated; rename one, since their recordings would share a folder"
}

# In the order the walkthroughs first name them, each once.
list_walkthrough_apps() {
  printf '%s\n' "${WALKTHROUGH_APPS[@]}" | awk '!seen[$0]++'
}

record_walkthroughs() {
  mkdir -p "$WORK_DIR/recordings"
  local app
  for app in $(list_walkthrough_apps); do
    record_app_walkthroughs "$app"
  done
  grep -E "$SCENE_LINES" "$WORK_DIR/stack.log" || true
}

# Cleared first, so a walkthrough left out of this run cannot be posted from an older one.
# The app's recorder gets the scripts as arguments and writes one folder per walkthrough into its recordings folder.
record_app_walkthroughs() {
  local app=$1
  load_app_config "$app"
  require_walkthroughs_configured
  local recordings_folder="$PROJECT_ROOT/$PTAH_WALKTHROUGHS_RECORDINGS_FOLDER"
  local names=() scripts=() index
  for index in "${!WALKTHROUGHS[@]}"; do
    [[ "${WALKTHROUGH_APPS[$index]}" == "$app" ]] || continue
    names+=("${WALKTHROUGHS[$index]}")
    scripts+=("${WALKTHROUGH_SCRIPTS[$index]}")
  done
  say "Recording ${names[*]}$(describe_on_app)"
  rm -rf "$recordings_folder"
  FFMPEG="$FFMPEG_PATH" PTAH_RECORDINGS_FOLDER="$recordings_folder" \
    run_with_ptah_imports bash -c "$PTAH_WALKTHROUGHS_RECORD"' "$@"' _ "${scripts[@]}" >>"$WORK_DIR/stack.log" 2>&1 ||
    fail_with_log "a walkthrough failed, so there is nothing worth posting" stack.log
  local name
  for name in "${names[@]}"; do
    [[ -d "$recordings_folder/$name" ]] || fail "the recorder for $(describe_app) left no $recordings_folder/$name"
    cp -r "$recordings_folder/$name" "$WORK_DIR/recordings/$name"
  done
}

# Kept in dist, not the work folder, so the player can still be opened locally after this script ends.
write_player() {
  PLAYER_FOLDER="$PROJECT_ROOT/dist/showcase/$PULL_REQUEST/walkthrough-player"
  say "Writing the player page to $PLAYER_FOLDER"
  rm -rf "$PLAYER_FOLDER"
  mkdir -p "$PLAYER_FOLDER"
  cp "$PLAYER_TEMPLATE" "$PLAYER_FOLDER/index.html"
  local named_recordings=() index
  for index in "${!WALKTHROUGHS[@]}"; do
    named_recordings+=("${WALKTHROUGHS[$index]}=${WALKTHROUGH_IDS[$index]}=${WALKTHROUGH_APPS[$index]}")
  done
  node "$MEDIA_SCRIPT" player "$WORK_DIR/recordings" "$PLAYER_FOLDER" "$PULL_REQUEST" "${HEAD_SHA:0:7}" \
    "${named_recordings[@]}"
}

# Made before a step is held for its line, so the silent GIF keeps the recording's own pace.
convert_videos_to_gifs() {
  say "Converting the walkthroughs to GIFs"
  local name
  for name in "${WALKTHROUGHS[@]}"; do
    convert_final_video_to_gif "$WORK_DIR/recordings/$name"
    echo "  $name.gif"
  done
}

speak_walkthroughs() {
  local name
  for name in "${WALKTHROUGHS[@]}"; do
    speak_recording walkthrough "$name" "$WORK_DIR/recordings/$name"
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
  require_ptah_imports_supported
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

# Runs in a subshell so loading each app leaves the caller's app settings as they were.
is_stack_walkthrough() (
  local name=$1
  local app
  for app in $PTAH_APP_NAMES; do
    load_app_config "$app"
    [[ -n "$PTAH_WALKTHROUGHS_FOLDER" && -f "$PTAH_WALKTHROUGHS_FOLDER/$name$PTAH_WALKTHROUGHS_SUFFIX" ]] && return 0
  done
  return 1
)

record_demos() {
  say "Recording ${REQUESTED_NAMES[*]} on $BOX_ADDRESS"
  local scripts=()
  local name
  for name in "${REQUESTED_NAMES[@]}"; do
    rm -rf "$DEMO_RECORDINGS_FOLDER/$name"
    scripts+=("$DEMOS_SOURCE/$name$DEMO_SUFFIX")
  done
  FFMPEG="$FFMPEG_PATH" PTAH_BOX_URL="$BOX_ADDRESS" PTAH_RECORDINGS_FOLDER="$DEMO_RECORDINGS_FOLDER" \
    run_with_ptah_imports bash -c "$PTAH_DEMOS_RECORD"' "$@"' _ "${scripts[@]}" >"$WORK_DIR/demos.log" 2>&1 ||
    fail_with_log "a demo failed on $BOX_ADDRESS, which is left as the demo left it" demos.log
  grep -E "$SCENE_LINES" "$WORK_DIR/demos.log" || true
}

convert_demos_to_gifs() {
  say "Converting the demos to GIFs"
  local name video
  for name in "${REQUESTED_NAMES[@]}"; do
    video="$DEMO_RECORDINGS_FOLDER/$name/$name.mp4"
    [[ -f "$video" ]] || fail "the demo $name left no $video"
    convert_to_gif "$video"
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

# Everything is made beside the recording, on the same disk, and put in its place only once all of it is there.
render_recording_again() {
  FFMPEG_PATH="$(find_ffmpeg)"
  WORK_DIR="$(mktemp -d "$(dirname "$RECORDING_FOLDER")/.rendering-again.XXXXXX")"
  trap tear_down EXIT
  say "Rendering $RECORDING_FOLDER again, from its real-time video"
  FFMPEG="$FFMPEG_PATH" node "$RENDER_AGAIN_SCRIPT" render "$RECORDING_FOLDER" "$WORK_DIR" "${FAST_SCENE_TITLES[@]}" || exit 1
  convert_final_video_to_gif "$WORK_DIR"
  node "$RENDER_AGAIN_SCRIPT" replace "$RECORDING_FOLDER" "$WORK_DIR" || exit 1
  say "Nothing recorded, posted or uploaded. The recording's files are replaced in $RECORDING_FOLDER"
}

convert_final_video_to_gif() {
  local folder=$1 video
  for video in "$folder"/*.mp4; do
    [[ "$video" != *.realtime.mp4 ]] || continue
    convert_to_gif "$video"
  done
}

convert_to_gif() {
  local video=$1
  "$FFMPEG_PATH" -v error -y -i "$video" -vf "$SHOWCASE_GIF_FILTER" "${video%.mp4}.gif"
}

tear_down() {
  local exit_status=$?
  rm -rf "$WORK_DIR"
  exit "$exit_status"
}

main "$@"
