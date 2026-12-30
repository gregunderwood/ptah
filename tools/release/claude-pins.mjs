import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { tagOfVersion } from './release-tags.mjs';

const MARKETPLACE_NAME = 'ptah';
const INSTALLED_PLUGINS_FILE = 'plugins/installed_plugins.json';
const KNOWN_MARKETPLACES_FILE = 'plugins/known_marketplaces.json';

export const PLUGIN_KEY = 'ptah@ptah';

export function findClaudeFolder(environment = process.env) {
  return environment.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
}

export function findUserSettingsPath(claudeFolder) {
  return join(claudeFolder, 'settings.json');
}

export function findProjectSettingsPath(projectRoot) {
  return join(projectRoot, '.claude/settings.json');
}

export function readMarketplaceSource(settingsPath) {
  return (
    readJsonObject(settingsPath).extraKnownMarketplaces?.[MARKETPLACE_NAME]
      ?.source ?? null
  );
}

// The tag of the marketplace copy Claude Code last fetched, which its settings may have moved past.
export function readFetchedTag(claudeFolder) {
  const marketplaces = readJsonObject(
    join(claudeFolder, KNOWN_MARKETPLACES_FILE),
  );
  return marketplaces[MARKETPLACE_NAME]?.source?.ref ?? null;
}

// The installs a session in this project can load: the user's own, and one made for this very checkout.
export function readInstalledPlugins(claudeFolder, projectRoot) {
  const installed = readJsonObject(join(claudeFolder, INSTALLED_PLUGINS_FILE));
  return (installed.plugins?.[PLUGIN_KEY] ?? [])
    .filter(
      ({ projectPath }) =>
        !projectPath || isSameFolder(projectPath, projectRoot),
    )
    .map(({ scope, version }) => ({ scope, tag: tagOfVersion(version) }));
}

function isSameFolder(folder, otherFolder) {
  return (
    Boolean(otherFolder) &&
    existsSync(folder) &&
    realpathSync(folder) === realpathSync(otherFolder)
  );
}

function readJsonObject(path) {
  if (!existsSync(path)) return {};
  try {
    return JSON.parse(readFileSync(path, 'utf8')) ?? {};
  } catch (error) {
    throw new Error(`${path} is not valid JSON: ${error.message}`);
  }
}
