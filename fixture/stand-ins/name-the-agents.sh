#!/usr/bin/env bash
# fixture/stand-ins/name-the-agents.sh
# Lists the plugin's agents with their models, then the ones two of the fixture's plans call for, read from a stand-in for the issue's comments.

set -euo pipefail

readonly PTAH_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
readonly WORK_DIR="$(mktemp -d -t name-the-agents.XXXXXX)"

export PTAH_PROJECT_ROOT="$PTAH_ROOT/fixture"
export PATH="$WORK_DIR:$PTAH_ROOT/bin:$PATH"

main() {
  trap 'rm -r "$WORK_DIR"' EXIT
  show_heading "The agents the plugin ships"
  (cd "$PTAH_ROOT/plugins/ptah/agents" && grep '^model:' -- *.md)

  show_heading "An issue planned before ratings"
  name_agents 1 plan.json

  show_heading "A large issue"
  name_agents 3 large-plan.json
}

name_agents() {
  local issue="$1" plan_file="$2"
  keep_plan_comment "$PTAH_ROOT/fixture/showcase/$plan_file"
  printf '\033[1;32m$\033[0m ptah plan agents %s\n' "$issue"
  ptah plan agents "$issue"
}

keep_plan_comment() {
  ptah plan render "$1" |
    node -e 'console.log(JSON.stringify({ id: 1, authorAssociation: "OWNER", body: fs.readFileSync(0, "utf8") }))' >"$WORK_DIR/comments"
  printf '#!/usr/bin/env bash\ncat "%s"\n' "$WORK_DIR/comments" >"$WORK_DIR/gh"
  chmod +x "$WORK_DIR/gh"
}

show_heading() {
  printf '\n\033[1m%s\033[0m\n' "$1"
}

main "$@"
