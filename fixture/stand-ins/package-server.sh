#!/usr/bin/env bash
# Stands in for a real project's long build: a plain command that prints a line a second for about two and a half minutes, or a line every $SECONDS_A_LINE.

set -euo pipefail

readonly SECONDS_A_LINE="${SECONDS_A_LINE:-1}"

main() {
  print_stage "Bundling the server" "bundled module" 60
  echo "Bundle written: dist/server/main.js"
  print_stage "Installing production dependencies" "added package" 70
  echo "Dependencies installed"
  print_stage "Checking the package" "checked file" 12
  echo "Package ready: dist/server.tar.gz"
}

print_stage() {
  local title=$1 item=$2 count=$3
  echo "$title"
  local number
  for ((number = 1; number <= count; number += 1)); do
    sleep "$SECONDS_A_LINE"
    echo "  $item $number of $count"
  done
}

main
