import { existsSync, realpathSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

export const NX_ROOT_VARIABLE = 'NX_WORKSPACE_ROOT_PATH';

export function findNxWorkspaceProblems(projectRoot, environment) {
  const namedRoot = environment[NX_ROOT_VARIABLE];
  if (!namedRoot || belongsToCheckout(namedRoot, projectRoot)) return [];
  return [
    {
      path: NX_ROOT_VARIABLE,
      remedy: `is ${namedRoot}, outside this checkout, so nx here builds and tests that folder instead of this branch. Clear it in this shell, with unset ${NX_ROOT_VARIABLE}, then run the gate again: any nx result from before counts for nothing.`,
    },
  ];
}

function belongsToCheckout(folder, projectRoot) {
  const checkout = resolveLinks(projectRoot);
  const namedFolder = resolveLinks(folder);
  return (
    isInside(namedFolder, checkout) &&
    !isInNestedCheckout(namedFolder, checkout)
  );
}

function resolveLinks(folder) {
  const absoluteFolder = resolve(folder);
  return existsSync(absoluteFolder)
    ? realpathSync(absoluteFolder)
    : absoluteFolder;
}

function isInside(folder, checkout) {
  return folder === checkout || folder.startsWith(join(checkout, sep));
}

// A worktree is often kept inside the main checkout, as under .claude/worktrees.
function isInNestedCheckout(folder, checkout) {
  if (relative(checkout, folder) === '') return false;
  return (
    existsSync(join(folder, '.git')) ||
    isInNestedCheckout(dirname(folder), checkout)
  );
}
