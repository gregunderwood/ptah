#!/usr/bin/env bash
# ptah <command> [arguments...]       runs one of ptah's tools in a container of the image at this launcher's release
# ptah run <program> [arguments...]   runs any program in the same container, such as gh auth login or aws login --remote
# Installed as ptah on a machine that has Docker, git and bash. What it mounts and passes through: "With Docker" in ptah's README.

set -euo pipefail

readonly RELEASE_TAG="v0.9.0"
readonly IMAGE="${PTAH_IMAGE:-ghcr.io/gregunderwood/ptah:$RELEASE_TAG}"
readonly HOME_VOLUME="${PTAH_HOME_VOLUME:-ptah-home-$(id -u)}"
readonly CONTAINER_HOME="/ptah/home"
readonly SHARED_SCRATCH_FOLDER="/tmp"
readonly DOCKER_DESKTOP_SSH_AGENT="/run/host-services/ssh-auth.sock"
readonly PASSED_VARIABLES='^(GH_TOKEN|AWS_.*|PTAH_.*)$'
# Mounting the host's own copy of one of these would hide what the image keeps there.
readonly IMAGE_FOLDERS='^/(bin|boot|dev|etc|lib|lib64|opt|proc|ptah|root|run|sbin|sys|usr|usr/bin|usr/lib|usr/local|usr/local/(bin|lib)|usr/sbin|usr/share|var)?$'
readonly READ_ONLY="readonly"
readonly READ_WRITE="readonly=false"

DOCKER_OPTIONS=(--rm --init --user "$(id -u):$(id -g)" --security-opt no-new-privileges)
MOUNTED_PATHS=("$CONTAINER_HOME")
HOME_FOLDER=""

main() {
  require_docker
  find_home_folder
  attach_input_and_terminal
  case "${1:-}" in
    statusline) refuse_statusline ;;
    guard-command) prepare_guard_container ;;
    *) prepare_tool_container ;;
  esac
  if [[ "${1:-}" != run ]]; then
    start_container ptah "$@"
  fi
  shift
  [[ $# -gt 0 ]] || fail "name the program to run, such as: ptah run gh auth login"
  start_container "$@"
}

# A service or a cron job may have no HOME, and with none set bash reads ~ from the list of users.
find_home_folder() {
  if [[ -z "${HOME:-}" ]]; then
    unset HOME
    export HOME=~
  fi
  HOME_FOLDER="$HOME"
  if [[ -d "$HOME" ]]; then HOME_FOLDER="$(resolve_folder "$HOME")"; fi
}

require_docker() {
  command -v docker >/dev/null ||
    fail "docker is not on the PATH. This ptah runs its tools in a container, so it needs Docker."
}

fail() {
  echo "ptah: $1" >&2
  exit 1
}

refuse_statusline() {
  fail "the status line is a host install: it writes into ~/.claude on this machine and runs on every prompt, so it cannot be installed from a container. Install the tools with npm to use it, as ptah's README shows."
}

start_container() {
  exec docker run "${DOCKER_OPTIONS[@]}" "$IMAGE" "$@"
}

# A terminal turns line ends into CR LF, which would corrupt output that a script captures.
attach_input_and_terminal() {
  if is_input_open; then DOCKER_OPTIONS+=(--interactive); fi
  if [[ -t 0 && -t 1 ]]; then DOCKER_OPTIONS+=(--tty); fi
}

is_input_open() {
  { : 3<&0; } 2>/dev/null
}

prepare_tool_container() {
  DOCKER_OPTIONS+=(--mount "type=volume,source=$HOME_VOLUME,target=$CONTAINER_HOME")
  use_resolved_project_root
  mount_project
  mount_voice_sample
  pass_ssh_agent
  pass_variables
}

# The guard only reads, and runs before every command, so it gets no network, no sign-ins and never waits for a download.
prepare_guard_container() {
  DOCKER_OPTIONS+=(--network none --pull never --env HOME)
  mount_path "$HOME" "$READ_ONLY"
  mount_path "$HOME_FOLDER" "$READ_ONLY"
  mount_path "$SHARED_SCRATCH_FOLDER" "$READ_ONLY"
  local working_folder checkout
  working_folder="$(pwd -P)"
  checkout="$(find_checkout "$working_folder")"
  mount_path "$checkout" "$READ_ONLY"
  if is_checkout "$checkout"; then mount_path "$(find_shared_git_folder "$checkout")" "$READ_ONLY"; fi
  DOCKER_OPTIONS+=(--workdir "$working_folder")
}

use_resolved_project_root() {
  [[ -d "${PTAH_PROJECT_ROOT:-}" ]] || return 0
  PTAH_PROJECT_ROOT="$(resolve_folder "$PTAH_PROJECT_ROOT")"
  export PTAH_PROJECT_ROOT
}

resolve_folder() {
  (cd "$1" && pwd -P)
}

mount_project() {
  local working_folder
  working_folder="$(pwd -P)"
  mount_checkout_of "$working_folder"
  if [[ -d "${PTAH_PROJECT_ROOT:-}" ]]; then mount_checkout_of "$PTAH_PROJECT_ROOT"; fi
  refuse_base_worktree_unless_shared "$(find_checkout "${PTAH_PROJECT_ROOT:-$working_folder}")"
  DOCKER_OPTIONS+=(--workdir "$working_folder")
}

# The base worktree is made beside the checkout and hard-links its node_modules, which only works inside one mount, so the parent folder is mounted.
mount_checkout_of() {
  local folder=$1
  local checkout
  checkout="$(find_checkout "$folder")"
  if is_checkout "$checkout"; then share_folder "$(dirname "$checkout")"; fi
  share_folder "$checkout"
  if ! is_mounted "$checkout"; then
    echo "ptah: running without $checkout: $(explain_unshared "$checkout")." >&2
    return 0
  fi
  if is_checkout "$checkout"; then share_folder "$(find_shared_git_folder "$checkout")"; fi
}

# A folder in no checkout stands for itself.
find_checkout() {
  local folder=$1
  git -C "$folder" rev-parse --show-toplevel 2>/dev/null || echo "$folder"
}

is_checkout() {
  [[ -e "$1/.git" ]]
}

share_folder() {
  local folder=$1
  if is_home_or_above "$folder" && ! is_sharing_home_chosen; then return 0; fi
  mount_path "$folder" "$READ_WRITE"
}

is_home_or_above() {
  [[ "$HOME_FOLDER/" == "${1%/}/"* ]]
}

is_sharing_home_chosen() {
  [[ "${PTAH_SHARE_HOME:-}" == yes ]]
}

explain_unshared() {
  local folder=$1
  if [[ "$folder" =~ $IMAGE_FOLDERS ]]; then
    echo "it is one of the image's own folders, so this machine's cannot be mounted"
  else
    echo "it is or holds your home folder, with its sign-ins, which is shared only with PTAH_SHARE_HOME=yes"
  fi
}

refuse_base_worktree_unless_shared() {
  local checkout=$1
  local parent
  parent="$(dirname "$checkout")"
  if ! is_checkout "$checkout" || is_mounted "$parent"; then return 0; fi
  DOCKER_OPTIONS+=(--env "PTAH_BASE_WORKTREE_REFUSAL=the base is checked out beside the project, in $parent, which this container does not have: $(explain_unshared "$parent"). Move the project into a folder of its own, such as ~/projects.")
}

# A worktree's .git file points into its main checkout, which can be anywhere.
find_shared_git_folder() {
  local checkout=$1
  (cd "$checkout" && cd "$(git rev-parse --git-common-dir)" && pwd -P)
}

mount_path() {
  local path=$1 access=$2
  if [[ "$path" =~ $IMAGE_FOLDERS ]] || is_mounted "$path"; then return 0; fi
  [[ "$path" != *,* ]] || fail "Docker cannot mount a path with a comma in its name: $path. Rename that folder, or move the project out of it."
  MOUNTED_PATHS+=("$path")
  DOCKER_OPTIONS+=(--mount "type=bind,source=$path,target=$path,$access")
}

is_mounted() {
  local path=$1
  local mounted_path
  for mounted_path in "${MOUNTED_PATHS[@]}"; do
    [[ "$path/" != "$mounted_path/"* ]] || return 0
  done
  return 1
}

mount_voice_sample() {
  [[ -f "${PTAH_VOICE_SAMPLE:-}" ]] || return 0
  PTAH_VOICE_SAMPLE="$(resolve_folder "$(dirname "$PTAH_VOICE_SAMPLE")")/$(basename "$PTAH_VOICE_SAMPLE")"
  export PTAH_VOICE_SAMPLE
  mount_path "$PTAH_VOICE_SAMPLE" "$READ_ONLY"
}

pass_ssh_agent() {
  [[ -S "${SSH_AUTH_SOCK:-}" ]] || return 0
  local agent_socket="$SSH_AUTH_SOCK"
  if [[ "$(uname)" == Darwin ]]; then agent_socket="$DOCKER_DESKTOP_SSH_AGENT"; fi
  mount_path "$agent_socket" "$READ_WRITE"
  DOCKER_OPTIONS+=(--env "SSH_AUTH_SOCK=$agent_socket")
}

# Named without their values, so no credential shows in the host's process list.
pass_variables() {
  local variable
  for variable in $(compgen -A export); do
    if [[ "$variable" =~ $PASSED_VARIABLES ]]; then DOCKER_OPTIONS+=(--env "$variable"); fi
  done
}

main "$@"
