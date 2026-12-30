#!/usr/bin/env bash
# fixture/stand-ins/record-outside-ptah.sh
# Installs this checkout's ptah in a temporary prefix, copies the fixture project somewhere of its own, and records its walkthrough there.

set -euo pipefail

readonly PTAH_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
readonly WORK_DIR="$(mktemp -d -t record-outside-ptah.XXXXXX)"
readonly INSTALL_PREFIX="$WORK_DIR/prefix"
readonly PROJECT="$WORK_DIR/notes-app"
readonly WALKTHROUGH_CONFIG="walkthroughs/playwright.config.mjs"
trap 'rm -rf "$WORK_DIR"' EXIT

main() {
  install_ptah_in_prefix
  copy_fixture_project
  cd "$PROJECT"
  export PTAH_PROJECT_ROOT="$PROJECT"

  show "The project has Playwright, and no ptah"
  ls node_modules

  show "A plain run cannot find ptah"
  npx playwright test --list --config "$WALKTHROUGH_CONFIG" 2>&1 | grep -m 1 "Cannot find" || true

  show "ptah exec: the same command, with this machine's ptah"
  "$INSTALL_PREFIX/bin/ptah" exec -- npx playwright test --list --config "$WALKTHROUGH_CONFIG" |
    grep --only-matching '› .*'

  show "ptah walkthrough --local notes-tour"
  "$INSTALL_PREFIX/bin/ptah" walkthrough --local notes-tour
  echo "Recorded: $(cd dist/showcase/local && ls walkthrough-player/*.mp4)"
}

install_ptah_in_prefix() {
  local package_file
  package_file="$(cd "$PTAH_ROOT" && npm pack --silent --pack-destination "$WORK_DIR")"
  npm install --global --silent --prefix "$INSTALL_PREFIX" "$WORK_DIR/$package_file"
}

copy_fixture_project() {
  mkdir -p "$PROJECT/node_modules/@playwright" "$PROJECT/node_modules/.bin"
  (cd "$PTAH_ROOT/fixture" && cp -r app walkthroughs package.json ptah.config.json "$PROJECT/")
  ln -s "$PTAH_ROOT/node_modules/@playwright/test" "$PROJECT/node_modules/@playwright/test"
  ln -s "../@playwright/test/cli.js" "$PROJECT/node_modules/.bin/playwright"
  git -C "$PROJECT" init --quiet
  git -C "$PROJECT" -c user.name=Notes -c user.email=notes@example.com \
    commit --quiet --allow-empty --message "start"
}

show() {
  printf '\n\033[1m# %s\033[0m\n' "$1"
}

main
