#!/usr/bin/env bash
# fixture/stand-ins/capture-api-during-setup.sh [ptah]
# Captures the API examples of fixture/slow-setup, whose API answers before its box is admitted, in a throwaway repository of its own, and prints the report.
set -euo pipefail

readonly FIXTURE_DIR="$(cd "$(dirname "$0")/.." && pwd)"
readonly PTAH="$(realpath "${1:-$FIXTURE_DIR/../bin/ptah}")"
readonly WORK_DIR="$(mktemp -d -t slow-setup.XXXXXX)"
readonly PROJECT_DIR="$WORK_DIR/project"

main() {
  trap 'rm -rf "$WORK_DIR"' EXIT
  make_project_repository
  cd "$PROJECT_DIR"
  PTAH_PROJECT_ROOT="$PROJECT_DIR" "$PTAH" api-examples --local HEAD --plan plan.json
}

make_project_repository() {
  cp -r "$FIXTURE_DIR/slow-setup" "$PROJECT_DIR"
  git -C "$PROJECT_DIR" init --quiet
  git -C "$PROJECT_DIR" add .
  git -C "$PROJECT_DIR" -c user.name=Fixture -c user.email=fixture@users.noreply.github.com \
    commit --quiet --no-gpg-sign -m "The boxes are listed"
}

main "$@"
