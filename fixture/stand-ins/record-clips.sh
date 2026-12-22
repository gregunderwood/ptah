#!/usr/bin/env bash
# fixture/stand-ins/record-clips.sh [project root]
# Fills a project's dist/showcase/local with the clips the fixture's demo files name, the fixture's own by default: a real typed session with its captions and timelapse, and generated stand-ins for the walkthroughs and their captions, which would need Chrome and the app.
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

# The session types node app/list-notes.mjs in a shell at the project root, so it records the fixture's own app.
record_terminal_session() {
  local steps_file
  steps_file="$(realpath --relative-to="$PROJECT_ROOT" "$FIXTURE_DIR/typed-sessions/notes-listed.steps")"
  PTAH_PROJECT_ROOT="$PROJECT_ROOT" "$PTAH" terminal --local notes-listed -- "$PTAH" typed-session "$steps_file"
}

generate_walkthrough_stand_ins() {
  mkdir -p "$WALKTHROUGHS_DIR"
  local name
  for name in "${STAND_IN_WALKTHROUGHS[@]}"; do
    ffmpeg -v error -y -f lavfi -i "testsrc2=size=1280x720:rate=30:duration=$STAND_IN_SECONDS" \
      -c:v libx264 -preset ultrafast -pix_fmt yuv420p "$WALKTHROUGHS_DIR/$name.mp4"
    write_stand_in_captions "$name" > "$WALKTHROUGHS_DIR/$name.captions.vtt"
    echo "  $WALKTHROUGHS_DIR/$name.mp4, a ${STAND_IN_SECONDS} s stand-in, with captions"
  done
}

# The tour's first caption is longer than its gap, so a demo holds the frame while it is spoken.
write_stand_in_captions() {
  case "$1" in
    notes-tour)
      cat <<'VTT'
WEBVTT

1
00:00:00.500 --> 00:00:02.000
From the home page, the notes are one click away.

2
00:00:02.100 --> 00:00:03.900
Each note says whether it is done.
VTT
      ;;
    choosing-options)
      cat <<'VTT'
WEBVTT

1
00:00:00.500 --> 00:00:03.500
The settings page chooses how the notes are shown.
VTT
      ;;
  esac
}

main "$@"
