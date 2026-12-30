#!/usr/bin/env bash
# Tells the session when the ptah tools on the PATH are missing, or when the tools, the loaded plugin and the project's pin are not one release.

set -uo pipefail

readonly TOOLS_REPOSITORY="github:gregunderwood/ptah"
readonly VERSION_WAIT_SECONDS=5
readonly UNVERSIONED_TOOLS='from a release without `ptah --version`'
readonly PROJECT_SETTINGS="${CLAUDE_PROJECT_DIR:-$PWD}/.claude/settings.json"

main() {
  local plugin_version project_version tools_version
  plugin_version="$(read_plugin_version)"
  [[ -n "$plugin_version" ]] || return 0
  project_version="$(read_project_version)"
  if ! command -v ptah >/dev/null; then
    say_tools_missing "${project_version:-$plugin_version}"
    return 0
  fi
  tools_version="$(read_tools_version)"
  if [[ "$tools_version" == "$plugin_version" && "$tools_version" == "${project_version:-$tools_version}" ]]; then
    return 0
  fi
  say_releases_differ "$plugin_version" "$tools_version" "$project_version"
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

# Only a release tag, since what this prints becomes a command the session offers to run.
read_project_version() {
  [[ -f "$PROJECT_SETTINGS" ]] || return 0
  node -e '
    const settings = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"));
    const tag = settings.extraKnownMarketplaces?.ptah?.source?.ref ?? "";
    console.log(/^v(\d+\.\d+\.\d+)$/.exec(tag)?.[1] ?? "");
  ' "$PROJECT_SETTINGS" 2>/dev/null
}

say_tools_missing() {
  local wanted_version="$1"
  echo "ptah: the ptah tools are not on this machine's PATH, so every \`ptah\` command the skills run will fail. Never run it through npx, which fetches an unrelated public package named ptah. Ask the user to install the tools: \`$(describe_install "$wanted_version")\`."
}

say_releases_differ() {
  local plugin_version="$1" tools_version="$2" project_version="$3"
  local pin_words=""
  [[ -z "$project_version" ]] || pin_words=", and this project pins $project_version"
  echo "ptah: the ptah tools on the PATH are ${tools_version:-$UNVERSIONED_TOOLS}, the ptah plugin this session loaded is $plugin_version$pin_words, so the skills and the tools may disagree. $(describe_fix "$plugin_version" "$tools_version" "$project_version")"
}

describe_fix() {
  local plugin_version="$1" tools_version="$2" project_version="$3"
  local newest_version
  newest_version="$(pick_newer "$plugin_version" "$tools_version")"
  if [[ -z "$project_version" ]]; then
    describe_move "$newest_version"
  elif is_older "$project_version" "$tools_version"; then
    echo "The project is behind this machine, and going back to its release would take the tools back for every project here. Ask the user which they want: to move the project up, $(describe_command "$newest_version"); to go back, $(describe_command "$project_version")."
  else
    describe_move "$project_version"
  fi
}

describe_move() {
  echo "Ask the user to run $(describe_command "$1"), then to restart Claude Code, since this session keeps the plugin it loaded."
}

describe_command() {
  local version="$1"
  if can_upgrade; then
    echo "\`ptah upgrade v$version --apply\` (without \`--apply\` it only shows what would move)"
  else
    echo "\`$(describe_install "$version")\` and the other steps under \"Moving to a new release\" in ptah's README"
  fi
}

# Tools from before ptah upgrade can only be installed over.
can_upgrade() {
  [[ "$(ptah 2>&1 </dev/null)" == *"  upgrade <tag>"* ]]
}

describe_install() {
  local version="$1"
  echo "npm install -g $TOOLS_REPOSITORY#v$version"
}

pick_newer() {
  if is_older "$1" "$2"; then echo "$2"; else echo "$1"; fi
}

is_older() {
  local -a version other_version
  local index
  IFS=. read -r -a version <<<"$1"
  IFS=. read -r -a other_version <<<"$2"
  [[ ${#version[@]} -eq 3 && ${#other_version[@]} -eq 3 ]] || return 1
  for index in 0 1 2; do
    ((version[index] == other_version[index])) || {
      ((version[index] < other_version[index]))
      return
    }
  done
  return 1
}

main
