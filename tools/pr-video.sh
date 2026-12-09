#!/usr/bin/env bash
# ptah video <pr> [spec...]
# Records the project's end-to-end specs with its recorder, uploads them with a player page to the PR media storage, and posts them on the PR.
# When and how to use it: the showcase reference in the ptah plugin.

set -euo pipefail

readonly USAGE="Usage: ptah video <pr> [spec...]"
readonly TOOLS_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
source "$TOOLS_ROOT/tools/lib/project.sh"
readonly TOOL_NAME="pr-video"
readonly COMMENT_MARKER="<!-- pr-video -->"
readonly VIDEOS_FOLDER="$PROJECT_ROOT/$PTAH_VIDEO_FOLDER"
readonly PLAYER_TEMPLATE="$TOOLS_ROOT/tools/pr-video/player.html"
readonly RECORDINGS_SCRIPT="$TOOLS_ROOT/tools/pr-video/recordings.mjs"
readonly JOIN_SCRIPT="$TOOLS_ROOT/tools/pr-video/join-test-videos.mjs"
readonly GIF_FILTER="fps=8,scale=960:-1:flags=lanczos,split[frames][copy];[frames]palettegen=max_colors=128[palette];[copy][palette]paletteuse=dither=bayer"

source "$TOOLS_ROOT/tools/lib/console.sh"
source "$TOOLS_ROOT/tools/lib/failure.sh"
source "$TOOLS_ROOT/tools/lib/ffmpeg.sh"
source "$TOOLS_ROOT/tools/lib/pull-request-media.sh"
source "$TOOLS_ROOT/tools/lib/stack-lock.sh"

PULL_REQUEST=""
SPECS=()
WORK_DIR=""
PLAYER_FOLDER=""
FFMPEG_PATH=""

main() {
  parse_arguments "$@"
  cd "$PROJECT_ROOT"
  require_video_configured
  require_pull_request_checked_out
  require_media_storage
  FFMPEG_PATH="$(find_ffmpeg)"
  take_stack_lock e2e
  WORK_DIR="$(mktemp -d -t pr-video.XXXXXX)"
  trap tear_down EXIT

  install_playwright_video_encoder
  record_stack_specs
  join_test_videos
  convert_videos_to_gifs
  write_player
  publish_media "$PLAYER_FOLDER"/* "$VIDEOS_FOLDER"/*.gif
  post_video_comment
}

parse_arguments() {
  [[ $# -ge 1 && "$1" =~ ^[0-9]+$ ]] || usage_error
  PULL_REQUEST="$1"
  shift
  SPECS=("$@")
}

require_video_configured() {
  [[ -n "$PTAH_VIDEO_RECORD" && -n "$PTAH_VIDEO_FOLDER" ]] ||
    fail "ptah.config needs video.record and video.videosFolder before the specs can be recorded"
}

usage_error() {
  echo "$USAGE" >&2
  exit 2
}

# Playwright records with its own LGPL ffmpeg build, kept in its browser cache; this fetches it once.
install_playwright_video_encoder() {
  say "Checking Playwright's video encoder"
  npx playwright install ffmpeg >"$WORK_DIR/playwright-install.log" 2>&1 ||
    fail_with_log "Playwright could not install its video encoder" playwright-install.log
}

# Cleared first, so a spec left out of this run cannot be posted from an older one.
# The project's recorder writes each test's webm, in run order, into PTAH_VIDEOS_FOLDER.
record_stack_specs() {
  say "Recording the end-to-end specs"
  rm -rf "$VIDEOS_FOLDER"
  PTAH_VIDEOS_FOLDER="$VIDEOS_FOLDER" bash -c "$PTAH_VIDEO_RECORD"' "$@"' _ "${SPECS[@]}" >"$WORK_DIR/stack.log" 2>&1 ||
    fail_with_log "the stack specs failed, so there is nothing worth posting" stack.log
}

# Playwright records each test on its own, so each spec's tests are joined into one video.
join_test_videos() {
  say "Joining each spec's test videos"
  node "$JOIN_SCRIPT" "$VIDEOS_FOLDER" "$FFMPEG_PATH"
}

convert_videos_to_gifs() {
  say "Converting the videos to GIFs"
  local video
  for video in "$VIDEOS_FOLDER"/*.mp4; do
    "$FFMPEG_PATH" -v error -y -i "$video" -vf "$GIF_FILTER" "${video%.mp4}.gif"
    echo "  $(basename "${video%.mp4}.gif")"
  done
}

# Kept in dist, not the work folder, so the player can still be opened locally after this script ends.
write_player() {
  PLAYER_FOLDER="$PROJECT_ROOT/dist/pr-video/$PULL_REQUEST"
  say "Writing the player page to $PLAYER_FOLDER"
  rm -rf "$PLAYER_FOLDER"
  mkdir -p "$PLAYER_FOLDER"
  cp "$PLAYER_TEMPLATE" "$PLAYER_FOLDER/index.html"
  node "$RECORDINGS_SCRIPT" player "$VIDEOS_FOLDER" "$PLAYER_FOLDER" "$PULL_REQUEST" "${HEAD_SHA:0:7}"
}

post_video_comment() {
  say "Posting the video on PR #$PULL_REQUEST"
  node "$RECORDINGS_SCRIPT" comment "$PLAYER_FOLDER" "$(media_url_base)" "$COMMENT_MARKER" \
    >"$WORK_DIR/comment.md"
  post_marked_comment "$COMMENT_MARKER" "$WORK_DIR/comment.md"
}

tear_down() {
  local exit_status=$?
  rm -rf "$WORK_DIR"
  exit "$exit_status"
}

main "$@"
