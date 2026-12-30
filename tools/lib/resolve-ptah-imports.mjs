// Loaded with node --import into a project's own command, so its scripts can import ptah's modules from the per-machine install.
import * as nodeModule from 'node:module';
import { pathToFileURL } from 'node:url';

const PACKAGE_FILE_URL = new URL('../../package.json', import.meta.url).href;
const TOOLS_FOLDER_URL = new URL('../', import.meta.url).href;
const PTAH_SPECIFIER = /^ptah(?:\/|$)/;
const PLAYWRIGHT_TEST_PACKAGE = '@playwright/test';

let projectScriptUrl = null;

function resolveImport(specifier, context, resolveNext) {
  if (isPtahModule(context.parentURL)) {
    return isSharedWithProject(specifier)
      ? resolveFrom(projectScriptUrl, specifier, context, resolveNext)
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

// Node ignores the parent a hook gives it for require, though not for import.
function resolveFrom(parentURL, specifier, context, resolveNext) {
  if (!context.conditions.includes('require')) {
    return resolveNext(specifier, { ...context, parentURL });
  }
  const resolvedPath = nodeModule.createRequire(parentURL).resolve(specifier);
  return { url: pathToFileURL(resolvedPath).href, shortCircuit: true };
}

// Missing before Node 22.15, where ptah's tools stop before they load this.
nodeModule.registerHooks?.({ resolve: resolveImport });
