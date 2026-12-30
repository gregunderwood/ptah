#!/usr/bin/env bash
# fixture/stand-ins/shoot-closing-day.sh [folder]
# Shoots fixture/showcase/closing-plan.json in a throwaway repository, with stand-ins for GitHub and AWS: two items at their own clocks, one of them dark, and one posted from ready-made images of a stubbed page. Keeps the images and comments in the folder, fixture/dist/closing-day by default.
set -euo pipefail

readonly FIXTURE_DIR="$(cd "$(dirname "$0")/.." && pwd)"
readonly TOOLS_ROOT="$FIXTURE_DIR/.."
readonly KEPT_DIR="${1:-$FIXTURE_DIR/dist/closing-day}"
readonly WORK_DIR="$(mktemp -d -t closing-day.XXXXXX)"
readonly PROJECT_DIR="$WORK_DIR/project"
readonly PLAN="showcase/closing-plan.json"

main() {
  trap 'rm -rf "$WORK_DIR"' EXIT
  make_project_repository
  cd "$PROJECT_DIR"
  export PTAH_PROJECT_ROOT="$PROJECT_DIR" PATH="$PROJECT_DIR/stand-ins:$PATH"
  "$TOOLS_ROOT/bin/ptah" screenshots --plan "$PLAN" 1
  shoot_stubbed_page
  "$TOOLS_ROOT/bin/ptah" screenshots --plan "$PLAN" --images "$WORK_DIR/images" --item notes-unavailable 1
  mkdir -p "$KEPT_DIR"
  cp -r dist/stand-ins/. "$KEPT_DIR/"
}

make_project_repository() {
  mkdir "$PROJECT_DIR"
  (cd "$FIXTURE_DIR" && cp -r app showcase stand-ins stubbed ptah.config.json "$PROJECT_DIR/")
  echo "dist/" >"$PROJECT_DIR/.gitignore"
  git -C "$PROJECT_DIR" init --quiet
  git -C "$PROJECT_DIR" add .
  git -C "$PROJECT_DIR" -c user.name=Fixture -c user.email=fixture@users.noreply.github.com \
    commit --quiet --no-gpg-sign -m "A page says when the notes close"
}

# Stands in for a project's own smoke test, which shoots its pages from stubbed responses.
shoot_stubbed_page() {
  mkdir "$WORK_DIR/images"
  local form_factor
  for form_factor in desktop phone; do
    node "$TOOLS_ROOT/tools/lib/full-page-screenshot.mjs" "$form_factor" "file://$PROJECT_DIR/stubbed/notes.html" \
      "$WORK_DIR/images/notes-$form_factor-after.png" "$WORK_DIR/chrome-profile" 2>/dev/null
  done
}

main "$@"
