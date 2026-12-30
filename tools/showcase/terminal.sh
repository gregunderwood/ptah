#!/usr/bin/env bash
# ptah terminal [--plan <file>] [--steps <steps file>] <pr> <id> -- <command>...
# ptah terminal --local [--voiced] [--steps <steps file>] <id> -- <command>...
# ptah terminal --local [--voiced] --replace-steps <id> <steps file>
# Records a command's session with its timing, renders it to an mp4 and a GIF, uploads them with a player page, and posts one Terminal comment for the plan item <id>.
# Its say captions, a typed session's own or a plain command's from --steps or the plan item's details.steps, are spoken in the video as each step happens, on a PR always and locally with --voiced; one that cannot be voiced stays silent, with a warning.
# --replace-steps places a steps file's captions and timelapses on the local recording <id> and renders it again, running nothing.
# When and how to use it: the showcase reference in the ptah plugin.

set -euo pipefail

readonly USAGE="Usage: ptah terminal [--plan <file>] [--steps <steps file>] <pr> <id> -- <command>...   or   ptah terminal --local [--voiced] [--steps <steps file>] <id> -- <command>...   or   ptah terminal --local [--voiced] --replace-steps <id> <steps file>"
readonly TOOLS_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
source "$TOOLS_ROOT/tools/lib/project.sh"
readonly TOOL_NAME="terminal"
readonly SESSION_SCRIPT="$TOOLS_ROOT/tools/showcase/terminal-session.mjs"
readonly RENDER_SCRIPT="$TOOLS_ROOT/tools/showcase/terminal-render.mjs"
readonly MARKS_SCRIPT="$TOOLS_ROOT/tools/showcase/terminal-marks.mjs"
readonly SHOWCASE_MANIFEST="$TOOLS_ROOT/tools/showcase/showcase-manifest.mjs"
readonly PLAYER_TEMPLATE="$TOOLS_ROOT/tools/pr-video/player.html"
readonly LOCAL_OUTPUT_DIR="$PROJECT_ROOT/dist/showcase/local/terminal"
readonly TERMINAL_COLUMNS=100
readonly TERMINAL_ROWS=28
readonly TERMINAL_TYPE="xterm-256color"
readonly KEBAB_CASE='^[a-z0-9]+(-[a-z0-9]+)*$'
readonly UPLOADED_FILES=(terminal.json terminal.cast terminal.mp4 terminal.gif terminal.png index.html videos.json)
readonly CAPTION_FILES=(captions.vtt spoken-captions.json)
readonly WHOLE_RECORDING_FILE="terminal.whole.mp4"

source "$TOOLS_ROOT/tools/lib/console.sh"
source "$TOOLS_ROOT/tools/lib/failure.sh"
source "$TOOLS_ROOT/tools/lib/ffmpeg.sh"
source "$TOOLS_ROOT/tools/lib/spoken-recording.sh"
source "$TOOLS_ROOT/tools/lib/pull-request-media.sh"

PULL_REQUEST=""
ITEM_ID=""
PLAN_FILE=""
IS_LOCAL=false
IS_REPLACING_STEPS=false
STEPS_FILE=""
COMMAND_WORDS=()
MASKED_COMMAND_LINE=""
MASKED_VARIABLES_FILE=""
WORK_DIR=""
SESSION_DIR=""
FFMPEG_PATH=""
FFPROBE_PATH=""
COMMAND_STATUS=0
ARE_LINES_PLACED=true

main() {
  parse_arguments "$@"
  cd "$PROJECT_ROOT"
  if $IS_REPLACING_STEPS; then
    replace_steps
    return
  fi
  check_command
  if ! $IS_LOCAL; then
    require_pull_request_checked_out
    require_media_storage
  fi
  FFMPEG_PATH="$(find_ffmpeg)"
  FFPROBE_PATH="$(find_ffprobe "$FFMPEG_PATH")"
  WORK_DIR="$(mktemp -d -t terminal.XXXXXX)"
  SESSION_DIR="$WORK_DIR/session"
  mkdir -p "$SESSION_DIR"
  trap tear_down EXIT

  write_masked_variables
  $IS_LOCAL || read_plan_item
  check_lines
  record_session
  convert_recording
  place_recorded_steps
  render_video
  if $IS_LOCAL; then
    keep_local_files
  else
    publish_session
  fi
  warn_of_failed_command
}

parse_arguments() {
  while [[ "${1:-}" == --* && "${1:-}" != -- ]]; do
    case "$1" in
      --steps) STEPS_FILE="$(realpath "${2:?$USAGE}")" && shift ;;
      --plan) PLAN_FILE="$(realpath "${2:?$USAGE}")" && shift ;;
      --local) IS_LOCAL=true ;;
      --voiced) IS_VOICED_LOCALLY=true ;;
      --replace-steps) IS_REPLACING_STEPS=true ;;
      *) fail_with_usage ;;
    esac
    shift
  done
  if $IS_VOICED_LOCALLY && ! $IS_LOCAL; then fail "--voiced is for --local; a PR's recordings are always voiced"; fi
  if $IS_REPLACING_STEPS; then
    parse_replace_steps_arguments "$@"
    return
  fi
  if $IS_LOCAL; then
    PULL_REQUEST="local"
  else
    [[ $# -ge 1 && "$1" =~ ^[0-9]+$ ]] || fail_with_usage
    PULL_REQUEST="$1"
    shift
  fi
  [[ $# -ge 3 && "$1" =~ $KEBAB_CASE && "$2" == -- ]] || fail_with_usage
  ITEM_ID="$1"
  COMMAND_WORDS=("${@:3}")
}

# The steps file is resolved before the run moves to the project root, so a path given from elsewhere still reads.
parse_replace_steps_arguments() {
  $IS_LOCAL || fail "--replace-steps places steps on a local recording, so it needs --local"
  PULL_REQUEST="local"
  [[ $# -eq 2 && "$1" =~ $KEBAB_CASE ]] || fail_with_usage
  ITEM_ID="$1"
  [[ -f "$2" ]] || fail "there is no steps file $2"
  STEPS_FILE="$(realpath "$2")"
}

# Nothing runs: the recording's own events are rendered again with the steps' captions and timelapses, and replace the folder only once all of it worked.
replace_steps() {
  local recording_dir="$LOCAL_OUTPUT_DIR/$ITEM_ID"
  [[ -f "$recording_dir/terminal.json" ]] ||
    fail "there is no local recording $ITEM_ID at $recording_dir. Record it first with ptah terminal --local $ITEM_ID -- <command>."
  FFMPEG_PATH="$(find_ffmpeg)"
  FFPROBE_PATH="$(find_ffprobe "$FFMPEG_PATH")"
  WORK_DIR="$(mktemp -d -t terminal.XXXXXX)"
  SESSION_DIR="$WORK_DIR/session"
  mkdir -p "$SESSION_DIR"
  trap tear_down EXIT
  cp "$recording_dir/terminal.json" "$recording_dir/terminal.cast" "$SESSION_DIR/"
  say "Placing the steps of ${STEPS_FILE#"$PROJECT_ROOT"/} on $ITEM_ID"
  node "$MARKS_SCRIPT" place --session-dir "$SESSION_DIR" --steps "$STEPS_FILE" || exit 1
  render_video
  keep_local_files
}

# Under --local a recording may reach a dev box, since nothing it records leaves this machine.
check_command() {
  local check_options=()
  ! $IS_LOCAL || check_options=(--local)
  MASKED_COMMAND_LINE="$(node "$SESSION_SCRIPT" check "${check_options[@]}" -- "${COMMAND_WORDS[@]}")" || exit 1
}

# Only the file's path reaches the recorded command, so its environment holds nothing derived from a secret.
write_masked_variables() {
  MASKED_VARIABLES_FILE="$WORK_DIR/masked-variables"
  (umask 077 && node "$SESSION_SCRIPT" masked-variables -- "${COMMAND_WORDS[@]}" >"$MASKED_VARIABLES_FILE") || exit 1
}

fail_with_usage() {
  echo "$USAGE" >&2
  exit 2
}

read_plan_item() {
  local plan_source=(--pull-request "$PULL_REQUEST")
  [[ -z "$PLAN_FILE" ]] || plan_source=(--plan "$PLAN_FILE")
  node "$SESSION_SCRIPT" plan-item "${plan_source[@]}" --id "$ITEM_ID" --out "$WORK_DIR/item.json" --steps-out "$WORK_DIR/plan.steps" ||
    fail "could not find the terminal item $ITEM_ID in the plan"
  if [[ -z "$STEPS_FILE" && -f "$WORK_DIR/plan.steps" ]]; then STEPS_FILE="$WORK_DIR/plan.steps"; fi
}

check_lines() {
  [[ -z "$STEPS_FILE" ]] || node "$MARKS_SCRIPT" check-lines --steps "$STEPS_FILE" -- "${COMMAND_WORDS[@]}" || exit 1
}

# The pty is sized before the command starts, so what it prints wraps as it does in the video; env runs any leading NAME=value words as a shell would.
record_session() {
  say "Recording: $MASKED_COMMAND_LINE"
  local sized_command
  sized_command="stty cols $TERMINAL_COLUMNS rows $TERMINAL_ROWS 2>/dev/null; exec env -- $(printf '%q ' "${COMMAND_WORDS[@]}")"
  local recording_mode="pull-request"
  ! $IS_LOCAL || recording_mode="local"
  PTAH_TERMINAL_RECORDING="$recording_mode" PTAH_TERMINAL_MASKED_VARIABLES_FILE="$MASKED_VARIABLES_FILE" TERM="$TERMINAL_TYPE" script --quiet --return \
    --log-io "$WORK_DIR/io.log" --log-timing "$WORK_DIR/timing.log" --logging-format advanced \
    --command "$sized_command" </dev/null >/dev/null || COMMAND_STATUS=$?
}

convert_recording() {
  say "What it printed, as recorded"
  node "$SESSION_SCRIPT" convert --timing "$WORK_DIR/timing.log" --io "$WORK_DIR/io.log" \
    --id "$ITEM_ID" --out-dir "$SESSION_DIR" -- "${COMMAND_WORDS[@]}"
  rm -f "$WORK_DIR/io.log" "$WORK_DIR/timing.log"
}

place_recorded_steps() {
  local steps_options=()
  [[ -z "$STEPS_FILE" ]] || steps_options=(--steps "$STEPS_FILE")
  node "$MARKS_SCRIPT" place-recorded --session-dir "$SESSION_DIR" "${steps_options[@]}" -- "${COMMAND_WORDS[@]}" ||
    ARE_LINES_PLACED=false
}

render_video() {
  say "Rendering the session to an mp4 and a GIF"
  FFMPEG="$FFMPEG_PATH" FFPROBE="$FFPROBE_PATH" node "$RENDER_SCRIPT" "$SESSION_DIR"
  "$FFMPEG_PATH" -v error -y -i "$SESSION_DIR/terminal.mp4" -vf "$SHOWCASE_GIF_FILTER" "$SESSION_DIR/terminal.gif"
  cp "$PLAYER_TEMPLATE" "$SESSION_DIR/index.html"
  # Last, so the silent GIF holds no step for its line.
  if is_recording_spoken && $ARE_LINES_PLACED; then speak_recording terminal "$ITEM_ID" "$SESSION_DIR"; fi
}

# Only a captioned session has captions, and only a spoken one says where each is spoken.
list_caption_files() {
  local file
  for file in "${CAPTION_FILES[@]}"; do
    [[ ! -f "$SESSION_DIR/$file" ]] || echo "$SESSION_DIR/$file"
  done
}

keep_local_files() {
  local output_dir="$LOCAL_OUTPUT_DIR/$ITEM_ID"
  rm -rf "$output_dir"
  mkdir -p "$output_dir"
  cp "$SESSION_DIR"/terminal.* "$output_dir/"
  local caption_file
  while read -r caption_file; do
    cp "$caption_file" "$output_dir/"
  done < <(list_caption_files)
  say "Nothing posted or uploaded. The recording:"
  ls -1 "$output_dir" | sed "s|^|  $output_dir/|"
}

publish_session() {
  node "$SESSION_SCRIPT" report --item "$WORK_DIR/item.json" --out-dir "$SESSION_DIR" \
    --pull-request "$PULL_REQUEST" --commit "$HEAD_SHA" --media-url "$(media_url_base)"
  local caption_files
  mapfile -t caption_files < <(list_caption_files)
  local whole_recording=()
  if [[ -f "$SESSION_DIR/$WHOLE_RECORDING_FILE" ]]; then whole_recording=("$SESSION_DIR/$WHOLE_RECORDING_FILE"); fi
  publish_media "${UPLOADED_FILES[@]/#/$SESSION_DIR/}" "${caption_files[@]}" "${whole_recording[@]}"
  say "Posting on PR #$PULL_REQUEST"
  post_marked_comment "<!-- showcase-terminal:$ITEM_ID -->" "$SESSION_DIR/comment.md"
  say "Recording it in the showcase manifest"
  node "$SHOWCASE_MANIFEST" merge "$PULL_REQUEST" "$SESSION_DIR/manifest-items.json"
}

# A command that fails is still evidence, such as a refusal the PR adds, so it is posted with its exit code.
warn_of_failed_command() {
  [[ $COMMAND_STATUS -eq 0 ]] || echo "$TOOL_NAME: the command exited $COMMAND_STATUS; the recording shows it." >&2
}

tear_down() {
  local exit_status=$?
  rm -rf "$WORK_DIR"
  exit "$exit_status"
}

main "$@"
