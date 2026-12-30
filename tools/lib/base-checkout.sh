# Sourced by ptah screenshots and the showcase capture tools, after tools/lib/console.sh and tools/lib/failure.sh; the caller sets PROJECT_ROOT.

BASE_CHECKOUT=""
BASE_WORKTREE=""

# The merge-base, not the base branch's tip, so the base differs from head only by the PR.
# Callers run this in $(…), where set -e does not apply, so every step returns its failure.
find_pull_request_merge_base() {
  local pull_request=$1
  local base_branch
  base_branch="$(gh pr view "$pull_request" --json baseRefName --jq .baseRefName)" || return
  git -C "$PROJECT_ROOT" fetch --quiet origin "$base_branch" || return
  git -C "$PROJECT_ROOT" merge-base HEAD "origin/$base_branch"
}

find_local_merge_base() {
  local base_reference=$1
  git -C "$PROJECT_ROOT" merge-base HEAD "$base_reference"
}

# The Docker launcher sets the reason when its container cannot reach the folder beside the repo.
require_base_worktree_allowed() {
  [[ -z "${PTAH_BASE_WORKTREE_REFUSAL:-}" ]] || fail "$PTAH_BASE_WORKTREE_REFUSAL"
}

# Beside the repo, not in /tmp: node_modules is hard-linked, which needs the same filesystem.
# A project in a subfolder of its repo runs from the same subfolder of the base worktree.
check_out_base_worktree() {
  local base_sha=$1 folder_prefix=$2
  local repository_root project_folder
  repository_root="$(git -C "$PROJECT_ROOT" rev-parse --show-toplevel)"
  project_folder="$(git -C "$PROJECT_ROOT" rev-parse --show-prefix)"
  BASE_WORKTREE="$(mktemp -d "$(dirname "$repository_root")/.$folder_prefix-base.XXXXXX")"
  git -C "$PROJECT_ROOT" worktree add --quiet --detach "$BASE_WORKTREE" "$base_sha"
  BASE_CHECKOUT="$BASE_WORKTREE${project_folder:+/${project_folder%/}}"
  [[ -d "$PROJECT_ROOT/node_modules" ]] || return 0
  cp -al "$PROJECT_ROOT/node_modules" "$BASE_CHECKOUT/node_modules"
  # Caches are rewritten in place, which would change the main checkout's files through the hard links.
  rm -rf "$BASE_CHECKOUT/node_modules/.vite" "$BASE_CHECKOUT/node_modules/.cache"
}

remove_worktree() {
  local worktree=$1
  [[ -n "$worktree" ]] || return 0
  git -C "$PROJECT_ROOT" worktree remove --force "$worktree" || true
  rm -rf "$worktree"
}
