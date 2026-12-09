#!/usr/bin/env bash
# ptah demo <name>           join the clips the demo file <name> names into one narrated video, and publish it with a player page in the repository's demo folder in the media bucket
# ptah demo --local <name>   render it only, into dist/showcase/demos/<name>, uploading nothing
# A demo file lives in the adapter's demos.filesFolder, beside the demo scripts by default, as <name>.demo.json; its clips are recordings under dist/showcase/local. When and how: the showcase reference in the ptah plugin.

set -euo pipefail

readonly USAGE="Usage: ptah demo [--local] <name>"
readonly TOOLS_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
source "$TOOLS_ROOT/tools/lib/project.sh"
readonly TOOL_NAME="demo"
readonly DEMO_SCRIPT="$TOOLS_ROOT/tools/showcase/demo.mjs"
readonly KEBAB_CASE='^[a-z0-9]+(-[a-z0-9]+)*$'

source "$TOOLS_ROOT/tools/lib/console.sh"
source "$TOOLS_ROOT/tools/lib/failure.sh"
source "$TOOLS_ROOT/tools/lib/ffmpeg.sh"
source "$TOOLS_ROOT/tools/lib/pull-request-media.sh"

DEMO_NAME=""
IS_LOCAL=false
FFMPEG_PATH=""
FFPROBE_PATH=""

main() {
  parse_arguments "$@"
  cd "$PROJECT_ROOT"
  FFMPEG_PATH="$(find_ffmpeg)"
  FFPROBE_PATH="$(find_ffprobe "$FFMPEG_PATH")"
  node "$DEMO_SCRIPT" check "$DEMO_NAME" || exit 1
  if ! $IS_LOCAL; then
    find_media_storage
    use_demo_media_folder "$DEMO_NAME"
  fi
  render_demo
  if $IS_LOCAL; then
    say "Nothing uploaded. The demo is in $(demo_folder)"
    return
  fi
  publish_replaceable_folder "$(demo_folder)" --exclude 'work/*'
  say "The demo's player, posted nowhere:"
  echo "  $(media_url_base)/index.html"
  echo "The bucket deletes it on $(date -u -d "+$MEDIA_RETENTION_DAYS days" +%Y-%m-%d), $MEDIA_RETENTION_DAYS days from now; publishing it again renews it."
}

parse_arguments() {
  if [[ "${1:-}" == --local ]]; then
    IS_LOCAL=true
    shift
  fi
  [[ $# -eq 1 && "$1" =~ $KEBAB_CASE ]] || usage_error
  DEMO_NAME="$1"
}

usage_error() {
  echo "$USAGE" >&2
  exit 2
}

render_demo() {
  local target="--local"
  $IS_LOCAL || target="$(media_url_base)"
  FFMPEG="$FFMPEG_PATH" FFPROBE="$FFPROBE_PATH" node "$DEMO_SCRIPT" render "$DEMO_NAME" "$target"
}

demo_folder() {
  echo "$PROJECT_ROOT/dist/showcase/demos/$DEMO_NAME"
}

main "$@"
