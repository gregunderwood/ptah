# Sourced by ptah walkthrough and ptah terminal after ffmpeg.sh and console.sh; the caller sets TOOLS_ROOT, PROJECT_ROOT, PULL_REQUEST, FFMPEG_PATH and IS_LOCAL.

IS_VOICED_LOCALLY=false

# ptah demo speaks local recordings itself, so one is spoken here only when asked.
is_recording_spoken() {
  ! $IS_LOCAL || $IS_VOICED_LOCALLY
}

# The clips are kept outside every folder a capture clears, so a recapture voices only words that changed.
speak_recording() {
  local kind=$1 name=$2 recording_folder=$3
  say "Speaking the captions of $name"
  local ffprobe_path
  ffprobe_path="$(find_ffprobe "$FFMPEG_PATH")" || ffprobe_path=""
  FFMPEG="$FFMPEG_PATH" FFPROBE="$ffprobe_path" node "$TOOLS_ROOT/tools/showcase/spoken-recording.mjs" "$kind" "$recording_folder" \
    "$PROJECT_ROOT/dist/showcase/$PULL_REQUEST/spoken-captions/$kind-$name" ||
    echo "warning: speaking the captions stopped early, so the video may be silent." >&2
}
