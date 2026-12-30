import {
  findUserSettingsPath,
  readInstalledPlugins,
  readMarketplaceSource,
} from './claude-pins.mjs';
import { isOlderTag, isReleaseTag } from './release-tags.mjs';

const UNPINNED = "no release, so ptah's main branch";

export function findReleaseDrift({
  projectRoot,
  claudeFolder,
  projectTag,
  toolsTag,
}) {
  const places = [
    { name: 'the tools', tag: toolsTag },
    { name: "this project's pin", tag: projectTag },
    ...readMachinePlaces(claudeFolder, projectRoot),
  ].filter(({ tag }) => tag !== undefined);
  if (new Set(places.map(({ tag }) => tag)).size === 1) return [];
  return [
    {
      path: 'ptah',
      remedy: `is at more than one release here, so the skills and the tools may disagree: ${describePlaces(places)}. ${describeFix(projectTag, toolsTag)}`,
    },
  ];
}

function readMachinePlaces(claudeFolder, projectRoot) {
  if (!claudeFolder) return [];
  const userSettingsPath = findUserSettingsPath(claudeFolder);
  const userSource = readMarketplaceSource(userSettingsPath);
  const plugins = readInstalledPlugins(claudeFolder, projectRoot);
  return [
    ...(userSource
      ? [
          {
            name: `your pin in ${userSettingsPath}`,
            tag: userSource.ref ?? null,
          },
        ]
      : []),
    ...plugins.map(({ scope, tag }) => ({
      name: `the plugin installed at ${scope} scope`,
      tag,
    })),
  ];
}

function describePlaces(places) {
  return places
    .map(({ name, tag }) => `${name}: ${tag ?? UNPINNED}`)
    .join('; ');
}

function describeFix(projectTag, toolsTag) {
  if (!isReleaseTag(projectTag)) return describeUpgrade(toolsTag);
  if (!isOlderTag(projectTag, toolsTag)) return describeUpgrade(projectTag);
  return `Either move this project up: ${describeUpgrade(toolsTag)} Or take this machine back to the project's release, for every project on it, with ptah upgrade ${projectTag} --apply.`;
}

function describeUpgrade(tag) {
  return `Run ptah upgrade ${tag} --apply, then restart Claude Code; without --apply it only shows what would move.`;
}
