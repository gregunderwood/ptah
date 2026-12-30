#!/usr/bin/env bash
# fixture/stand-ins/try-numbered-hosts.sh refused|loopback
# Shows ptah terminal refusing hosts given by number, or allowing loopback ones, under --local and for a PR. A recorded command may not give an address itself, so this script does.

set -euo pipefail

readonly USAGE="Usage: fixture/stand-ins/try-numbered-hosts.sh refused|loopback"
readonly PTAH_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
readonly REFUSED_COMMANDS=("ssh 10.0.0.50 true" "ssh 167772210 true" "ping fe80::1%eth0" "curl http://[::ffff:10.0.0.50]/")
readonly LOOPBACK_COMMANDS=("curl http://127.0.0.1:8610/" "curl http://[::1]:8610/")
readonly STEPS_FILE="typed-sessions/on-numbered-host.steps"
readonly MODES=("--local" "1")

export PTAH_PROJECT_ROOT="$PTAH_ROOT/fixture"
export PATH="$PTAH_ROOT/bin:$PATH"

main() {
  case "${1:-}" in
    refused) try_refused_commands ;;
    loopback) try_loopback_commands ;;
    *) echo "$USAGE" >&2 && exit 2 ;;
  esac
}

try_refused_commands() {
  local mode command
  for mode in "${MODES[@]}"; do
    for command in "${REFUSED_COMMANDS[@]}" "ptah typed-session $STEPS_FILE"; do
      expect_refusal "$mode" "$command"
    done
  done
}

expect_refusal() {
  local mode="$1" command="$2"
  show_command "ptah terminal $mode by-number -- $command"
  # shellcheck disable=SC2086
  if ptah terminal "$mode" by-number -- $command; then
    echo "It was not refused." >&2
    exit 1
  fi
}

try_loopback_commands() {
  local mode_option command
  for mode_option in "--local" ""; do
    for command in "${LOOPBACK_COMMANDS[@]}"; do
      show_command "check ${mode_option:-for a PR}: $command"
      # shellcheck disable=SC2086
      node "$PTAH_ROOT/tools/showcase/terminal-session.mjs" check $mode_option -- $command >/dev/null
      echo "allowed"
    done
  done
  show_command "ptah terminal --local loopback -- ping -c 1 127.0.0.1"
  ptah terminal --local loopback -- ping -c 1 127.0.0.1
}

show_command() {
  printf '\n\033[1;32m$\033[0m %s\n' "$1"
}

main "$@"
