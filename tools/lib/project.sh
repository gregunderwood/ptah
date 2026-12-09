# Sourced first by every ptah shell tool, after it sets TOOLS_ROOT: finds the project it runs in and reads its ptah config.
# The tools are installed once per machine, so the project is the checkout they are run from.

PROJECT_ROOT="${PTAH_PROJECT_ROOT:-$(git rev-parse --show-toplevel 2>/dev/null || true)}"
if [[ -z "$PROJECT_ROOT" ]]; then
  echo "ptah: run this inside the project's git checkout, or set PTAH_PROJECT_ROOT." >&2
  exit 1
fi
PROJECT_ROOT="$(cd "$PROJECT_ROOT" && pwd)" || exit 1
readonly PROJECT_ROOT
export PTAH_PROJECT_ROOT="$PROJECT_ROOT"

load_project_config() {
  load_app_config ""
}

# Puts the named app's start command, ports and walkthroughs in the PTAH_ variables, or the default app's when the name is empty.
load_app_config() {
  local app_name=$1
  local shell_variables
  shell_variables="$(node "$TOOLS_ROOT/tools/config/config-command.mjs" shell ${app_name:+--app "$app_name"})" || exit 1
  eval "$shell_variables"
}

source "$TOOLS_ROOT/tools/lib/app-name.sh"
load_project_config
