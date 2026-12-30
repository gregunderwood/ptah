# Sourced after failure.sh by the ptah tools that run a project's own scripts: lets those scripts import ptah's modules, which no project installs.

readonly IMPORT_HOOK="$TOOLS_ROOT/tools/lib/resolve-ptah-imports.mjs"

require_ptah_imports_supported() {
  node -e 'process.exit(require("node:module").registerHooks ? 0 : 1)' ||
    fail "scripts that import ptah need Node 22.15 or later, and this is $(node --version)"
}

run_with_ptah_imports() {
  NODE_OPTIONS="--import=$(describe_import_hook_url)${NODE_OPTIONS:+ $NODE_OPTIONS}" "$@"
}

# A URL, since NODE_OPTIONS splits a path at its spaces.
describe_import_hook_url() {
  node -p 'require("node:url").pathToFileURL(process.argv[1]).href' "$IMPORT_HOOK"
}
