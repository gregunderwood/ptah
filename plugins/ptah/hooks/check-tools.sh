#!/usr/bin/env bash
# Tells the session when the ptah tools on the PATH are missing or not the plugin's version, so the skills' ptah commands and the plugin agree.

set -uo pipefail

readonly TOOLS_REPOSITORY="github:gregunderwood/ptah"
readonly TOOLS_IMAGE="ghcr.io/gregunderwood/ptah"
readonly LAUNCHER_IN_IMAGE="/ptah/launcher"
readonly INSTALLED_LAUNCHER="~/.local/bin/ptah"
readonly DOWNLOADED_LAUNCHER="$INSTALLED_LAUNCHER.new"
readonly VERSION_WAIT_SECONDS=5
readonly UNVERSIONED_TOOLS='from a release without `ptah --version`'

main() {
  local plugin_version tools_version
  plugin_version="$(read_plugin_version)"
  [[ -n "$plugin_version" ]] || return 0
  if ! command -v ptah >/dev/null; then
    say_tools_missing "$plugin_version"
    return 0
  fi
  tools_version="$(read_tools_version)"
  [[ "$tools_version" == "$plugin_version" ]] && return 0
  say_tools_differ "$plugin_version" "${tools_version:-$UNVERSIONED_TOOLS}"
}

read_tools_version() {
  if command -v timeout >/dev/null; then
    timeout "$VERSION_WAIT_SECONDS" ptah --version </dev/null 2>/dev/null
  else
    ptah --version </dev/null 2>/dev/null
  fi
}

read_plugin_version() {
  sed -n 's/^  "version": "\(.*\)",$/\1/p' "$(dirname "${BASH_SOURCE[0]}")/../.claude-plugin/plugin.json"
}

say_tools_missing() {
  local plugin_version="$1"
  echo "ptah: the ptah tools are not on this machine's PATH, so every \`ptah\` command the skills run will fail. Never run it through npx, which fetches an unrelated public package named ptah. Ask the user to install the tools at the plugin's version: \`$(describe_install "$plugin_version")\`."
}

say_tools_differ() {
  local plugin_version="$1" tools_version="$2"
  echo "ptah: the ptah tools on the PATH are $tools_version, but the ptah plugin is $plugin_version, so the skills and the tools may disagree. Ask the user to install the tools at the plugin's version: \`$(describe_install "$plugin_version")\`."
}

describe_install() {
  local plugin_version="$1"
  if uses_launcher; then
    describe_launcher_install "$plugin_version"
  else
    echo "npm install -g $TOOLS_REPOSITORY#v$plugin_version"
  fi
}

# The launcher in place is replaced only by a whole one, since the shell empties a file it redirects into before docker runs.
describe_launcher_install() {
  local plugin_version="$1"
  echo "mkdir -p ~/.local/bin && docker run --rm $TOOLS_IMAGE:v$plugin_version cat $LAUNCHER_IN_IMAGE > $DOWNLOADED_LAUNCHER && test -s $DOWNLOADED_LAUNCHER && chmod +x $DOWNLOADED_LAUNCHER && mv -f $DOWNLOADED_LAUNCHER $INSTALLED_LAUNCHER"
}

uses_launcher() {
  is_launcher_installed || ! command -v npm >/dev/null
}

is_launcher_installed() {
  local installed_ptah
  installed_ptah="$(command -v ptah)" && grep -q "$TOOLS_IMAGE" "$installed_ptah"
}

main
