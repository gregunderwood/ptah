# Sourced by the voice server scripts: a throwaway project whose narration they voice, with voice settings of its own.

readonly TOOLS_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
readonly VOICE_STAND_INS="$TOOLS_ROOT/fixture/stand-ins/voice-server"
readonly WORK_DIR="$(mktemp -d -t voice-server.XXXXXX)"
readonly NARRATED_PULL_REQUEST=1
readonly UNPUBLISHED_DECK="http://localhost:9/deck"

export PTAH_PROJECT_ROOT="$WORK_DIR/project"
export XDG_DATA_HOME="$WORK_DIR/data"
export PTAH_NARRATION_PROVIDER=chatterbox
export PTAH_VOICE_HOST=voice-server
export STAND_IN_SERVER_HOME="$WORK_DIR/server"

make_project() {
  mkdir -p "$PTAH_PROJECT_ROOT"
  cp "$TOOLS_ROOT/fixture/ptah.config.json" "$PTAH_PROJECT_ROOT/"
}

# Puts Chatterbox's stand-in on the stand-in server, and ssh's stand-in ahead on the PATH.
use_stand_in_server() {
  install_stand_in_chatterbox "$STAND_IN_SERVER_HOME/.local/share/ptah-voice-server"
  export PATH="$VOICE_STAND_INS:$PATH"
}

install_stand_in_chatterbox() {
  local environment_dir="$1/chatterbox"
  mkdir -p "$environment_dir/bin"
  cp "$VOICE_STAND_INS/chatterbox-python" "$environment_dir/bin/python"
  node --input-type=module -e '
    const { CHATTERBOX_PACKAGE } = await import(process.argv[1]);
    console.log(JSON.stringify({ package: CHATTERBOX_PACKAGE }));' \
    "$TOOLS_ROOT/tools/showcase/voices/chatterbox-provider.mjs" >"$environment_dir/ready.json"
}

# narrate [deck], where each deck starts with nothing voiced.
narrate() {
  local project_dir="$PTAH_PROJECT_ROOT/${1:-deck}"
  local showcase_dir="$project_dir/dist/showcase/$NARRATED_PULL_REQUEST"
  mkdir -p "$showcase_dir"
  cp "$PTAH_PROJECT_ROOT/ptah.config.json" "$project_dir/"
  cp "$VOICE_STAND_INS/storyboard.json" "$showcase_dir/"
  (cd "$project_dir" && PTAH_PROJECT_ROOT="$project_dir" \
    node "$TOOLS_ROOT/tools/showcase/narration-audio.mjs" "$NARRATED_PULL_REQUEST" "$UNPUBLISHED_DECK")
}
