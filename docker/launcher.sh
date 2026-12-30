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

main() {
  require_docker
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
  mount_project "$READ_WRITE"
  mount_voice_sample
  pass_ssh_agent
  pass_variables
}

# The guard only reads, and runs before every command, so it gets no network, no sign-ins and never waits for a download.
prepare_guard_container() {
  DOCKER_OPTIONS+=(--network none --pull never --env HOME)
  mount_path "$HOME" "$READ_ONLY"
  mount_path "$SHARED_SCRATCH_FOLDER" "$READ_ONLY"
  mount_project "$READ_ONLY"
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
  local access=$1
  local working_folder
  working_folder="$(pwd -P)"
  mount_checkout_of "$working_folder" "$access"
  if [[ -d "${PTAH_PROJECT_ROOT:-}" ]]; then mount_checkout_of "$PTAH_PROJECT_ROOT" "$access"; fi
  DOCKER_OPTIONS+=(--workdir "$working_folder")
}

# The base worktree is made beside the checkout and hard-links its node_modules, which only works inside one mount, so the parent folder is mounted.
mount_checkout_of() {
  local folder=$1 access=$2
  local checkout
  if ! checkout="$(git -C "$folder" rev-parse --show-toplevel 2>/dev/null)"; then
    mount_path "$folder" "$access"
    return
  fi
  mount_path "$(dirname "$checkout")" "$access"
  mount_path "$checkout" "$access"
  mount_path "$(find_shared_git_folder "$checkout")" "$access"
}

# A worktree's .git file points into its main checkout, which can be anywhere.
find_shared_git_folder() {
  local checkout=$1
  (cd "$checkout" && cd "$(git rev-parse --git-common-dir)" && pwd -P)
}

mount_path() {
  local path=$1 access=$2
  if [[ "$path" =~ $IMAGE_FOLDERS ]] || is_mounted "$path"; then return 0; fi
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
  if [[ -f "${PTAH_VOICE_SAMPLE:-}" ]]; then mount_path "$PTAH_VOICE_SAMPLE" "$READ_ONLY"; fi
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
