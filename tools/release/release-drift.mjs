import {
  findUserSettingsPath,
  readInstalledPlugins,
  readMarketplaceSource,
} from './claude-pins.mjs';
import { PTAH_REPOSITORY, isOlderTag, isReleaseTag } from './release-tags.mjs';

const UNPINNED = "no release, so ptah's main branch";

export function findReleaseDrift({
  projectRoot,
  claudeFolder,
  projectTag,
  toolsTag,
}) {
  const userPin = readUserPin(claudeFolder);
  const places = [
    { name: 'the tools', tag: toolsTag },
    { name: "this project's pin", tag: projectTag },
    ...(userPin ? [userPin] : []),
    ...readPluginPlaces(claudeFolder, projectRoot),
  ].filter(({ tag }) => tag !== undefined);
  if (new Set(places.map(({ tag }) => tag)).size === 1) return [];
  return [
    {
      path: 'ptah',
      remedy: `is at more than one release here, so the skills and the tools may disagree: ${describePlaces(places)}. ${describeFix(projectTag, toolsTag, userPin)}`,
    },
  ];
}

function readUserPin(claudeFolder) {
  if (!claudeFolder) return null;
  const userSettingsPath = findUserSettingsPath(claudeFolder);
  const source = readMarketplaceSource(userSettingsPath);
  if (!source) return null;
  return {
    name: `your pin in ${userSettingsPath}`,
    tag: source.ref ?? null,
    otherOrigin:
      source.repo === PTAH_REPOSITORY
        ? null
        : (source.repo ?? `a ${source.source} source`),
  };
}

function readPluginPlaces(claudeFolder, projectRoot) {
  if (!claudeFolder) return [];
  return readInstalledPlugins(claudeFolder, projectRoot).map(
    ({ scope, tag }) => ({
      name: `the plugin installed at ${scope} scope`,
      tag,
    }),
  );
}

function describePlaces(places) {
  return places
    .map(
      ({ name, tag, otherOrigin }) =>
        `${name}: ${otherOrigin ?? tag ?? UNPINNED}`,
    )
    .join('; ');
}

function describeFix(projectTag, toolsTag, userPin) {
  if (userPin?.otherOrigin) {
    return `ptah upgrade leaves ${userPin.name} alone, since it takes ptah from ${userPin.otherOrigin}. Point it at ${PTAH_REPOSITORY} and a release by hand, as ptah's README shows, then run ptah doctor again.`;
  }
  if (!isReleaseTag(projectTag)) return describeUpgrade(toolsTag);
  if (!isOlderTag(projectTag, toolsTag)) return describeUpgrade(projectTag);
  return `Either move this project up: ${describeUpgrade(toolsTag)} Or take this machine back to the project's release, for every project on it, with ptah upgrade ${projectTag} --apply.`;
}

function describeUpgrade(tag) {
  return `Run ptah upgrade ${tag} --apply, then restart Claude Code; without --apply it only shows what would move.`;
}
