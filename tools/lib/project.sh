# Sourced first by every ptah shell tool, after it sets TOOLS_ROOT: finds the project it runs in and reads its ptah config.
# The tools sit in the project's node_modules, so the project is the checkout they are run from.

PROJECT_ROOT="${PTAH_PROJECT_ROOT:-$(git rev-parse --show-toplevel 2>/dev/null || true)}"
if [[ -z "$PROJECT_ROOT" ]]; then
  echo "ptah: run this inside the project's git checkout, or set PTAH_PROJECT_ROOT." >&2
  exit 1
fi
readonly PROJECT_ROOT
export PTAH_PROJECT_ROOT="$PROJECT_ROOT"

load_project_config() {
  local shell_variables
  shell_variables="$(node "$TOOLS_ROOT/tools/config/config-command.mjs" shell)" || exit 1
  eval "$shell_variables"
}

load_project_config
