#!/usr/bin/env bash
# fixture/stand-ins/record-clips.sh [project root]
# Fills a project's dist/showcase/local with the clips the fixture's demo files name, the fixture's own by default: a real terminal recording, and generated stand-ins for the walkthroughs, which would need Chrome and the app.
set -euo pipefail

readonly FIXTURE_DIR="$(cd "$(dirname "$0")/.." && pwd)"
readonly PTAH="$FIXTURE_DIR/../bin/ptah"
readonly PROJECT_ROOT="$(realpath "${1:-$FIXTURE_DIR}")"
readonly WALKTHROUGHS_DIR="$PROJECT_ROOT/dist/showcase/local/walkthrough-player"
readonly STAND_IN_WALKTHROUGHS=(notes-tour choosing-options)
readonly STAND_IN_SECONDS=4

main() {
  record_terminal_session
  generate_walkthrough_stand_ins
}

record_terminal_session() {
  local list_notes
  list_notes="$(realpath --relative-to="$PROJECT_ROOT" "$FIXTURE_DIR/app/list-notes.mjs")"
  PTAH_PROJECT_ROOT="$PROJECT_ROOT" "$PTAH" terminal --local notes-listed -- node "$list_notes"
}

generate_walkthrough_stand_ins() {
  mkdir -p "$WALKTHROUGHS_DIR"
  local name
  for name in "${STAND_IN_WALKTHROUGHS[@]}"; do
    ffmpeg -v error -y -f lavfi -i "testsrc2=size=1280x720:rate=30:duration=$STAND_IN_SECONDS" \
      -c:v libx264 -preset ultrafast -pix_fmt yuv420p "$WALKTHROUGHS_DIR/$name.mp4"
    echo "  $WALKTHROUGHS_DIR/$name.mp4, a ${STAND_IN_SECONDS} s stand-in"
  done
}

main "$@"
