#!/usr/bin/env bash
# ptah lesson [--plan <file>] <pr>
# ptah lesson --local [--app <name>] [--plan <file>] [name]
# ptah lesson packet <pr> | --local
# ptah lesson answer <pr> | --local  <answer.json>
# Records the showcase plan's lesson on the throwaway app, voices its lines, makes the video fit them, uploads it and posts it on the PR, where it opens the presentation.
# With --local it uploads and posts nothing; with no plan or name it records the app's only lesson.
# packet makes what a newcomer is given, the lesson's pictures and words and nothing else; answer judges what they wrote, and the presentation is published only once an answer has passed.
# When and how to use it: the showcase reference in the ptah plugin.

set -euo pipefail

readonly USAGE="Usage: ptah lesson [--plan <file>] <pr>   or   ptah lesson --local [--app <name>] [--plan <file>] [name]   or   ptah lesson packet <pr>|--local   or   ptah lesson answer <pr>|--local <answer.json>"
readonly TOOLS_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
source "$TOOLS_ROOT/tools/lib/project.sh"
readonly TOOL_NAME="lesson"
readonly COMMENT_MARKER="<!-- showcase-lesson -->"
readonly LESSON_MEDIA="$TOOLS_ROOT/tools/lesson/lesson-media.mjs"
readonly RENDER_LESSON="$TOOLS_ROOT/tools/lesson/render-lesson.mjs"

source "$TOOLS_ROOT/tools/lib/console.sh"
source "$TOOLS_ROOT/tools/lib/failure.sh"
source "$TOOLS_ROOT/tools/lib/ffmpeg.sh"
source "$TOOLS_ROOT/tools/lib/project-imports.sh"
source "$TOOLS_ROOT/tools/lib/pull-request-media.sh"
source "$TOOLS_ROOT/tools/lib/stack-lock.sh"

PULL_REQUEST=""
IS_LOCAL=false
PLAN_FILE=""
REQUESTED_APP=""
REQUESTED_NAME=""
APP_NAME=""
LESSON_NAME=""
LESSON_SCRIPT=""
PLAN_SOURCE=()
WORK_DIR=""
LESSON_FOLDER=""

main() {
  case "${1:-}" in
    packet) shift && make_packet "$@" ;;
    answer) shift && judge_answer "$@" ;;
    *) record_lesson "$@" ;;
  esac
}

record_lesson() {
  parse_arguments "$@"
  cd "$PROJECT_ROOT"
  require_ptah_imports_supported
  require_publishing_ready
  local ffmpeg_path ffprobe_path
  ffmpeg_path="$(find_ffmpeg)"
  ffprobe_path="$(find_ffprobe "$ffmpeg_path")"
  export FFMPEG="$ffmpeg_path" FFPROBE="$ffprobe_path"
  choose_lesson
  take_stack_lock e2e
  WORK_DIR="$(mktemp -d -t lesson.XXXXXX)"
  trap tear_down EXIT

  shoot_lesson
  render_lesson
  node "$LESSON_MEDIA" collect "$WORK_DIR/$LESSON_NAME" "$LESSON_FOLDER" "$APP_NAME" "$LESSON_SCRIPT" "$HEAD_SHA" || exit 1
  if ! $IS_LOCAL; then publish_lesson; fi
  say_what_comes_next
}

parse_arguments() {
  while [[ "${1:-}" == --* ]]; do
    case "$1" in
      --local) IS_LOCAL=true ;;
      --plan) PLAN_FILE="$(realpath "${2:?$USAGE}")" && shift ;;
      --app) REQUESTED_APP="${2:?$USAGE}" && shift ;;
      *) usage_error ;;
    esac
    shift
  done
  if $IS_LOCAL; then
    PULL_REQUEST="local"
    REQUESTED_NAME="${1:-}"
    [[ $# -le 1 ]] || usage_error
  else
    [[ $# -eq 1 && "$1" =~ ^[0-9]+$ && -z "$REQUESTED_APP" ]] || usage_error
    PULL_REQUEST="$1"
  fi
  LESSON_FOLDER="$(lesson_folder)"
}

lesson_folder() {
  echo "$PROJECT_ROOT/dist/showcase/$PULL_REQUEST/lesson"
}

usage_error() {
  echo "$USAGE" >&2
  exit 2
}

require_publishing_ready() {
  if $IS_LOCAL; then
    HEAD_SHA="$(git -C "$PROJECT_ROOT" rev-parse HEAD)"
    return
  fi
  require_pull_request_checked_out
  require_media_storage
}

choose_lesson() {
  if [[ -n "$PLAN_FILE" ]]; then
    PLAN_SOURCE=(--plan "$PLAN_FILE")
  elif ! $IS_LOCAL; then
    PLAN_SOURCE=(--pull-request "$PULL_REQUEST")
  fi
  local chosen
  chosen="$(node "$LESSON_MEDIA" choose ${REQUESTED_APP:+--app "$REQUESTED_APP"} "${PLAN_SOURCE[@]}" ${REQUESTED_NAME:+"$REQUESTED_NAME"})" ||
    fail "could not choose the lesson, for the reason above"
  IFS=$'\t' read -r APP_NAME LESSON_NAME LESSON_SCRIPT <<<"$chosen"
  [[ -f "$LESSON_SCRIPT" ]] || fail "there is no lesson $LESSON_SCRIPT"
}

# The project's own walkthrough recorder plays the script, so a lesson needs no section of its own in ptah.config.
shoot_lesson() {
  load_app_config "$APP_NAME"
  say "Photographing $LESSON_NAME$(describe_on_app)"
  PTAH_RECORDINGS_FOLDER="$WORK_DIR" \
    run_with_ptah_imports bash -c "$PTAH_WALKTHROUGHS_RECORD"' "$@"' _ "$LESSON_SCRIPT" >"$WORK_DIR/stack.log" 2>&1 ||
    fail_with_log "the lesson could not be played on the app" stack.log
  grep -E "^$LESSON_NAME: " "$WORK_DIR/stack.log" || true
  [[ -d "$WORK_DIR/$LESSON_NAME" ]] ||
    fail "the recorder left no lesson named $LESSON_NAME; the name in $LESSON_SCRIPT must match its file's"
  node "$LESSON_MEDIA" require-planned-steps "${PLAN_SOURCE[@]}" "$WORK_DIR/$LESSON_NAME" || exit 1
}

# The voiced lines are kept outside every folder a recording clears, so a second one voices only words that changed.
render_lesson() {
  say "Voicing $LESSON_NAME and fitting its pictures to the words"
  node "$RENDER_LESSON" "$WORK_DIR/$LESSON_NAME" \
    "$PROJECT_ROOT/dist/showcase/$PULL_REQUEST/spoken-captions/lesson-$LESSON_NAME" || exit 1
}

publish_lesson() {
  publish_media "$LESSON_FOLDER"/*
  node "$LESSON_MEDIA" address "$LESSON_FOLDER" "$(media_url_base)"
  post_lesson
}

post_lesson() {
  say "Posting the lesson on PR #$PULL_REQUEST"
  node "$LESSON_MEDIA" comment "$LESSON_FOLDER" >"$WORK_DIR/comment.md"
  post_marked_comment "$COMMENT_MARKER" "$WORK_DIR/comment.md"
  node "$LESSON_MEDIA" manifest "$LESSON_FOLDER" "$PULL_REQUEST"
}

say_what_comes_next() {
  local which="$PULL_REQUEST"
  if $IS_LOCAL; then which="--local"; fi
  say "The lesson"
  echo "  $(ls "$LESSON_FOLDER"/*.mp4)"
  echo "Watch it. Then see whether somebody new can follow it: ptah lesson packet $which"
}

make_packet() {
  parse_finished_lesson "$@"
  [[ $# -eq 1 ]] || usage_error
  FFMPEG="$(find_ffmpeg)"
  export FFMPEG
  local packet_folder
  packet_folder="$(node "$LESSON_MEDIA" packet "$LESSON_FOLDER")" || exit 1
  say "What a newcomer is given"
  echo "  $packet_folder"
  echo "Give that folder, and nothing else, to a fresh reader who knows neither the code nor the change, and have them write their answer as read-me-first.md asks."
  echo "Then: ptah lesson answer $1 <answer.json>"
}

judge_answer() {
  parse_finished_lesson "$@"
  [[ $# -eq 2 && -f "$2" ]] || usage_error
  node "$LESSON_MEDIA" require-answer-form "$2" || exit 1
  say "Judging the newcomer's answer"
  local has_passed=true
  node "$LESSON_MEDIA" answer "$LESSON_FOLDER" "$2" || has_passed=false
  if ! $IS_LOCAL; then
    WORK_DIR="$(mktemp -d -t lesson.XXXXXX)"
    trap tear_down EXIT
    post_lesson
  fi
  $has_passed || fail "the lesson did not teach a newcomer yet. Change what the answer names, record it again, and ask somebody else"
}

parse_finished_lesson() {
  case "${1:-}" in
    --local) IS_LOCAL=true && PULL_REQUEST="local" ;;
    *) [[ "${1:-}" =~ ^[0-9]+$ ]] || usage_error && PULL_REQUEST="$1" ;;
  esac
  LESSON_FOLDER="$(lesson_folder)"
  [[ -f "$LESSON_FOLDER/lesson.json" ]] ||
    fail "there is no finished lesson in $LESSON_FOLDER. Record it first with ptah lesson"
}

tear_down() {
  local exit_status=$?
  rm -rf "$WORK_DIR"
  exit "$exit_status"
}

main "$@"
