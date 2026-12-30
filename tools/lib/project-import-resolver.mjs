import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const PACKAGE_FILE_URL = new URL('../../package.json', import.meta.url).href;
const TOOLS_FOLDER_URL = new URL('../', import.meta.url).href;
const PTAH_SPECIFIER = /^ptah(?:\/|$)/;
const PLAYWRIGHT_TEST_PACKAGE = '@playwright/test';
const NOT_FOUND_CODES = new Set(['ERR_MODULE_NOT_FOUND', 'MODULE_NOT_FOUND']);

let projectScriptUrl = null;
let isResolvingWithRequire = false;

export function resolveImport(specifier, context, resolveNext) {
  if (isResolvingWithRequire) return resolveNext(specifier, context);
  if (isPtahModule(context.parentURL)) {
    return isSharedWithProject(specifier)
      ? resolveProjectsPlaywright(context, resolveNext)
      : resolveNext(specifier, context);
  }
  if (!PTAH_SPECIFIER.test(specifier)) return resolveNext(specifier, context);
  projectScriptUrl = context.parentURL;
  return resolveFrom(PACKAGE_FILE_URL, specifier, context, resolveNext);
}

function isPtahModule(moduleUrl) {
  return moduleUrl?.startsWith(TOOLS_FOLDER_URL) ?? false;
}

// A second copy of Playwright's test package stops its runner, so ptah's modules use the project's.
function isSharedWithProject(specifier) {
  return specifier === PLAYWRIGHT_TEST_PACKAGE && Boolean(projectScriptUrl);
}

function resolveProjectsPlaywright(context, resolveNext) {
  try {
    return resolveFrom(
      projectScriptUrl,
      PLAYWRIGHT_TEST_PACKAGE,
      context,
      resolveNext,
    );
  } catch (error) {
    if (!NOT_FOUND_CODES.has(error.code)) throw error;
    throw new Error(
      `ptah's walkthroughs need ${PLAYWRIGHT_TEST_PACKAGE} in the project. Install it there, with npm install --save-dev ${PLAYWRIGHT_TEST_PACKAGE}.`,
      { cause: error },
    );
  }
}

// Node ignores the parent a hook gives it for require, though not for import.
function resolveFrom(parentURL, specifier, context, resolveNext) {
  if (![...context.conditions].includes('require')) {
    return resolveNext(specifier, { ...context, parentURL });
  }
  const resolvedPath = resolveWithRequire(parentURL, specifier);
  return { url: pathToFileURL(resolvedPath).href, shortCircuit: true };
}

// Newer Nodes run the hooks for this lookup too, which would ask the same question without end.
function resolveWithRequire(parentURL, specifier) {
  isResolvingWithRequire = true;
  try {
    return createRequire(parentURL).resolve(specifier);
  } finally {
    isResolvingWithRequire = false;
  }
}
