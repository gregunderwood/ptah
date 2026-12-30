import { existsSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

export const NX_ROOT_VARIABLE = 'NX_WORKSPACE_ROOT_PATH';
const NX_WORKSPACE_FILE = 'nx.json';
const INSTALLED_PACKAGES_FOLDER = 'node_modules';
const NOT_PERMITTED_CODES = new Set(['EACCES', 'EPERM']);

export function findNxWorkspaceProblems(projectRoot, environment) {
  const namedRoot = environment[NX_ROOT_VARIABLE];
  if (!namedRoot || belongsToCheckout(namedRoot, projectRoot)) return [];
  if (!holdsNxWorkspace(projectRoot)) return [];
  return [
    {
      path: NX_ROOT_VARIABLE,
      remedy: `is ${namedRoot}, outside this checkout, so nx here builds and tests that folder instead of this branch. Take it out of whatever exports it, or clear it in the same command as nx, as in unset ${NX_ROOT_VARIABLE} && npx nx run-many, since a new shell has it again. Then run the gate again: any nx result from before counts for nothing.`,
    },
  ];
}

function holdsNxWorkspace(folder) {
  if (existsSync(join(folder, NX_WORKSPACE_FILE))) return true;
  return listEntries(folder)
    .filter((entry) => entry.isDirectory() && isProjectFolder(entry.name))
    .map((entry) => join(folder, entry.name))
    .some((subfolder) => !isCheckout(subfolder) && holdsNxWorkspace(subfolder));
}

function listEntries(folder) {
  try {
    return readdirSync(folder, { withFileTypes: true });
  } catch (error) {
    if (NOT_PERMITTED_CODES.has(error.code)) return [];
    throw error;
  }
}

function isProjectFolder(folderName) {
  return (
    folderName !== INSTALLED_PACKAGES_FOLDER && !folderName.startsWith('.')
  );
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
  return isCheckout(folder) || isInNestedCheckout(dirname(folder), checkout);
}

function isCheckout(folder) {
  return existsSync(join(folder, '.git'));
}
