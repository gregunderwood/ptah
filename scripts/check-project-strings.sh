#!/usr/bin/env bash
# scripts/check-project-strings.sh [path...]
# Searches the package and the plugin for the paths, names, ports, buckets and domain words of the project the cycle was extracted from.
# Lists each match and exits 1 when any is found; an adapter in the project itself is the only place they belong.

set -euo pipefail

readonly PTAH_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
readonly SEARCHED_PATHS=(bin tools plugins scripts fixture docker Dockerfile README.md package.json .claude-plugin)
readonly CHECK_FILES="check-project-strings.*"
# This list, and the test that proves the check finds them, are the only places in ptah these may be written.
readonly PROJECT_STRINGS=(
  'tempestas'
  'elantris' 'patji' 'braize' 'taldain'
  'sim[-_]pi' 'north[-_]pi'
  'greenhouse' 'propane' 'burner'
  'heater' 'heat tape' 'thermostat' 'pumphouse' 'cold-snap' 'simulator'
  '\bco2\b' 'scd4x' 'ds18b20' 'mqtt' 'micropython' '\bsensors?\b' '\brelays?\b' '\bzones?\b'
  '\bpi@' '\bpi [0-9]\b' '\bpi zero\b' 'raspberry' 'pinctrl' 'bcm2[0-9]{3}' '\brp1\b' 'dtoverlay' 'w1-gpio'
  'node_config' 'restart_requested' 'simulated-pi'
  'apps/server' 'apps/web' 'apps/agent-linux' 'apps/agent-micropython' 'libs/domain'
  'tools/sandbox' 'tools/e2e-stack' 'fake-stack' 'HARDWARE_DRIVER'
  'wayfinder' 'ca-central-1'
  '\b7000\b' '\b7020\b' '\b7030\b' '\b7050\b' '\b4220\b' '\b4230\b' '\b4250\b' '\b5433\b'
)

main() {
  cd "$PTAH_ROOT"
  local paths=("$@")
  [[ ${#paths[@]} -gt 0 ]] || paths=("${SEARCHED_PATHS[@]}")
  local matches
  matches="$(search "$(join_alternatives "${PROJECT_STRINGS[@]}")" "${paths[@]}")"
  if [[ -n "$matches" ]]; then
    echo "Project-specific strings found outside an adapter:"
    echo "$matches"
    exit 1
  fi
  echo "Searched ${paths[*]} for ${#PROJECT_STRINGS[@]} project-specific paths, names, ports, buckets and domain words: none found."
}

join_alternatives() {
  local IFS='|'
  echo "$*"
}

search() {
  local pattern=$1
  shift
  grep -rniP --binary-files=without-match \
    --exclude-dir=node_modules --exclude-dir=dist \
    --exclude="$CHECK_FILES" \
    "$pattern" "$@" || true
}

main "$@"
