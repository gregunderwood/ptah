#!/usr/bin/env bash
# fixture/stand-ins/upgrade-a-machine.sh
# Moves a machine at one real ptah release to the release its project pins, with the real npm and Claude Code, in a temporary home.
# Its starting tools are this checkout's, numbered as the older release, since that release has no ptah upgrade.

set -euo pipefail

readonly PTAH_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
readonly WORK_DIR="$(mktemp -d -t upgrade-a-machine.XXXXXX)"
readonly PROJECT="$WORK_DIR/notes-app"
readonly OLD_VERSION="0.8.1"
readonly PROJECT_TAG="v$("$PTAH_ROOT/bin/ptah" --version)"
readonly REPOSITORY="gregunderwood/ptah"
trap 'rm -rf "$WORK_DIR"' EXIT

main() {
  use_temporary_home
  install_old_release
  copy_fixture_project
  cd "$PROJECT"

  show "The project pins $PROJECT_TAG; this machine is at v$OLD_VERSION"
  run ptah doctor

  show "What would move"
  run ptah upgrade "$PROJECT_TAG"

  show "Move it"
  run ptah upgrade "$PROJECT_TAG" --apply

  show "Everything agrees"
  run ptah --version
  echo '$ ptah doctor'
  "$PTAH_ROOT/bin/ptah" doctor
  echo "The session start check says: $(bash "$PTAH_ROOT/plugins/ptah/hooks/check-tools.sh" || true)(nothing)"
}

use_temporary_home() {
  local node_folder claude_command
  node_folder="$(dirname "$(readlink -f "$(command -v node)")")"
  claude_command="$(readlink -f "$(command -v claude)")"
  mkdir -p "$WORK_DIR/home" "$WORK_DIR/npm/bin" "$WORK_DIR/commands"
  ln -s "$claude_command" "$WORK_DIR/commands/claude"
  export HOME="$WORK_DIR/home" CLAUDE_CONFIG_DIR="$WORK_DIR/home/.claude"
  export npm_config_prefix="$WORK_DIR/npm" npm_config_update_notifier=false
  export PATH="$WORK_DIR/npm/bin:$node_folder:$WORK_DIR/commands:/usr/bin:/bin"
  unset PTAH_PROJECT_ROOT
}

install_old_release() {
  local package_folder="$WORK_DIR/old-release/package"
  mkdir -p "$WORK_DIR/old-release"
  tar xzf "$(pack "$PTAH_ROOT")" -C "$WORK_DIR/old-release"
  (cd "$package_folder" && npm version --silent --no-git-tag-version "$OLD_VERSION" >/dev/null)
  npm install --global --silent "$(pack "$package_folder")"
  claude plugin marketplace add "$REPOSITORY#v$OLD_VERSION" >/dev/null 2>&1
  claude plugin install ptah@ptah >/dev/null
}

pack() {
  local package_folder=$1 destination
  destination="$(mktemp -d -p "$WORK_DIR")"
  (cd "$package_folder" && npm pack --silent --pack-destination "$destination" >/dev/null)
  echo "$destination"/*.tgz
}

copy_fixture_project() {
  cp -r "$PTAH_ROOT/fixture" "$PROJECT"
  git -C "$PROJECT" init --quiet
}

show() {
  printf '\n\033[1m# %s\033[0m\n' "$1"
}

run() {
  echo "\$ $*"
  "$@" 2>&1 || echo "exit $?"
}

main
