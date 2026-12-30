# Sourced by the stand-ins that show ptah from a container, before anything else: runs the script again as on a machine that has Docker, git, bash and the core utilities only.
# PTAH_IMAGE names the image, built from this checkout with docker build --tag <name> . and PTAH_HOME_VOLUME can name the launcher's volume.

readonly PTAH_CHECKOUT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
readonly BARE_MACHINE_COMMANDS=(
  bash cat chmod cp cut date dirname docker env find git grep head id ls mkdir mktemp mv printf rm sed sleep stat tr uname wc
)
readonly PTAH_TOOLS=(node google-chrome chromium ffmpeg gh aws uv ptah)
readonly COMMIT_IDENTITY=(-c user.name=Someone -c user.email=someone@example.com)

become_bare_machine() {
  if [[ -n "${BARE_MACHINE_DIR:-}" ]]; then
    trap 'rm -rf "$BARE_MACHINE_DIR"' EXIT
    cd "$HOME"
    return
  fi
  : "${PTAH_IMAGE:?name the image to run, built with docker build --tag <name> .}"
  local machine_dir
  machine_dir="$(mktemp -d -t bare-machine.XXXXXX)"
  link_bare_machine_commands "$machine_dir/bin"
  mkdir -p "$machine_dir/home/projects"
  # The recorder's end of input would show in the recording as ^@ if a container's terminal echoed it.
  exec env --ignore-environment \
    BARE_MACHINE_DIR="$machine_dir" \
    HOME="$machine_dir/home" \
    PATH="$machine_dir/home/.local/bin:$machine_dir/bin" \
    TERM="${TERM:-xterm-256color}" LANG=C.UTF-8 TMPDIR="$machine_dir" \
    PTAH_IMAGE="$PTAH_IMAGE" \
    PTAH_HOME_VOLUME="${PTAH_HOME_VOLUME:-ptah-bare-machine-home}" \
    "$machine_dir/bin/bash" "$0" "$@" </dev/null
}

link_bare_machine_commands() {
  local command_folder=$1
  mkdir -p "$command_folder"
  local command
  for command in "${BARE_MACHINE_COMMANDS[@]}"; do
    ln -s "$(type -P "$command")" "$command_folder/$command"
  done
}

# Typed as a person would, so the recording shows the very command that ran.
type_command() {
  printf '\n\033[1m$ %s\033[0m\n' "$1"
  eval "$1"
}

# The README's own command, for the image under test in place of the published one.
read_install_command() {
  grep --max-count 1 '^mkdir -p ~/.local/bin && docker run' "$PTAH_CHECKOUT/README.md" |
    sed "s|ghcr.io/gregunderwood/ptah:v[0-9.]*|$PTAH_IMAGE|"
}

install_launcher() {
  eval "$(read_install_command)"
}

list_missing_tools() {
  local tool
  for tool in "${PTAH_TOOLS[@]}"; do
    if command -v "$tool" >/dev/null; then
      echo "  $tool is here, so this is not a bare machine" >&2
      return 1
    fi
    echo "  no $tool"
  done
}

# The fixture as a project of its own, in a repository under the bare machine's home.
make_notes_project() {
  local project=$1
  mkdir -p "$project"
  cp -r "$PTAH_CHECKOUT/fixture/." "$project/"
  rm -rf "$project/dist"
  git init --quiet --initial-branch main "$project"
  echo 'dist/' >"$project/.gitignore"
  git -C "$project" add .
  git -C "$project" "${COMMIT_IDENTITY[@]}" commit --quiet --message "The notes app"
}
