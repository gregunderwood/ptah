#!/usr/bin/env bash
# fixture/stand-ins/rate-and-check-a-design.sh
# Runs ptah plan on the fixture's plans, with an issue's comments kept in a temporary file instead of on GitHub.

set -euo pipefail

readonly PTAH_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
readonly PLANS_FOLDER="$PTAH_ROOT/fixture/showcase"
readonly WORK_DIR="$(mktemp -d -t rate-and-check.XXXXXX)"
readonly LARGE_ISSUE=3

export PTAH_PROJECT_ROOT="$PTAH_ROOT/fixture"
export PATH="$WORK_DIR:$PTAH_ROOT/bin:$PATH"

main() {
  trap 'rm -r "$WORK_DIR"' EXIT
  stand_in_for_github

  show_heading "A plan written before ratings"
  run ptah plan check "$PLANS_FOLDER/plan.json"

  show_heading "A new plan with no rating"
  expect_refusal ptah plan post 1 "$PLANS_FOLDER/plan.json"

  show_heading "A large issue planned without its first reviewer"
  node -e 'const plan = JSON.parse(fs.readFileSync(0)); delete plan.models.firstReviewer; console.log(JSON.stringify(plan))' \
    <"$PLANS_FOLDER/large-plan.json" >"$WORK_DIR/no-first-reviewer.json"
  expect_refusal ptah plan check "$WORK_DIR/no-first-reviewer.json"

  show_heading "A large issue with no design check"
  add_comment "$(ptah plan render "$PLANS_FOLDER/large-plan.json")"
  add_comment "$(printf '## Design\n\nOne store holds every note.')"
  expect_refusal ptah plan ready "$LARGE_ISSUE"

  show_heading "After a design check that found something blocking"
  add_comment "$(printf '## Design check\n\n1. **blocking**: **A failed move loses the notes.** Nothing keeps the old ones.\n\nCount: 1 blocking, 0 important, 0 nits.')"
  expect_refusal ptah plan ready "$LARGE_ISSUE"

  show_heading "After a design check with nothing blocking"
  add_comment "$(printf '## Design\n\nOne store holds every note, and the old files stay until it reads back.')"
  add_comment "$(printf '## Design check\n\nThe old files are kept, so nothing is lost.\n\nCount: 0 blocking, 0 important, 0 nits.')"
  run ptah plan ready "$LARGE_ISSUE"
}

stand_in_for_github() {
  touch "$WORK_DIR/comments"
  printf '#!/usr/bin/env bash\ncat "%s"\n' "$WORK_DIR/comments" >"$WORK_DIR/gh"
  chmod +x "$WORK_DIR/gh"
}

add_comment() {
  node -e 'console.log(JSON.stringify({ id: 1, authorAssociation: "OWNER", body: process.argv[1] }))' "$1" >>"$WORK_DIR/comments"
}

show_heading() {
  printf '\n\033[1m%s\033[0m\n' "$1"
}

run() {
  printf '\033[1;32m$\033[0m %s\n' "$(describe_command "$@")"
  "$@" 2>&1
}

describe_command() {
  local command="$*"
  command="${command//"$PLANS_FOLDER/"/}"
  echo "${command//"$WORK_DIR/"/}"
}

expect_refusal() {
  if run "$@"; then
    echo "It was not refused." >&2
    exit 1
  fi
}

main "$@"
