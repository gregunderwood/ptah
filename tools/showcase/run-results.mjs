// Reads a hand-made run's result from the one place it may stand, never from the words around it.

import { holdsName } from './proof-parts.mjs';

export const RUN_RESULTS = { passed: 'passed', failed: 'failed' };

const NAME = '[A-Za-z0-9_-]+(?:\\.[A-Za-z0-9_-]+)*';
const HTML_COMMENT_LINES = /^[ \t]*<!--[\s\S]*?-->/gm;
const CODE_FENCE = /^\s*(?:[-*+] +)?(`{3,}|~{3,})/;
const TOP_LEVEL_BULLET = /^[-*] +/;
const ITEM_MARKERS =
  /^[ \t]*(?:(?:[-*+]|\d{1,9}[.)]|>|#{1,6}|\|)(?:[ \t]+|(?<=>|\|)))+/;
const EMPHASIS = /[*`]/g;

export const BENCH_RUN = createRunKind({
  lead: 'Bench run on',
  mention: /\bbench[\s-]+(?:re-?)?(?:runs?|tests?)\b|^\W*bench\b/i,
});
export const SCENARIO_RUN = createRunKind({
  lead: 'Scenario run of',
  mention:
    /\bscenarios?[\s-]+(?:re-?)?runs?\b|^\W*scenarios?\b(?!\s+comparison)/i,
});

function createRunKind({ lead, mention }) {
  return {
    lead,
    mention,
    statedRun: new RegExp(
      `^\\*\\*${lead} (${NAME}): (${Object.values(RUN_RESULTS).join('|')})\\.\\*\\*(?:\\s+(\\S[\\s\\S]*)|$)`,
    ),
  };
}

// Nested, numbered and unmarked text counts too, since a failed run reported there must still be heard.
export function listReportItems(section) {
  const items = [];
  let openFence = null;
  let isAfterBlank = true;
  for (const line of section.replace(HTML_COMMENT_LINES, '').split('\n')) {
    const fence = CODE_FENCE.exec(line)?.[1];
    if (openFence) {
      if (fence?.startsWith(openFence)) openFence = null;
      continue;
    }
    if (fence) {
      openFence = fence;
      continue;
    }
    const isBlank = line.trim() === '';
    if (!isBlank && (isAfterBlank || ITEM_MARKERS.test(line))) {
      items.push({
        text: line.replace(ITEM_MARKERS, '').trim(),
        isTopLevelBullet: TOP_LEVEL_BULLET.test(line),
      });
    } else if (!isBlank) {
      items.at(-1).text += `\n${line.trim()}`;
    }
    isAfterBlank = isBlank;
  }
  return items;
}

// Every item that seems to report a run of the name, with no result unless it is stated in its place.
export function listRunsOf(runKind, name, items, runCommand = null) {
  return items.flatMap(({ text, isTopLevelBullet }) => {
    const stated = readStatedRun(runKind, text);
    if (stated && isSameName(stated.name, name)) {
      const isCounted =
        isTopLevelBullet || stated.result === RUN_RESULTS.failed;
      const result = isCounted ? stated.result : null;
      return [{ runKind, name, text, result }];
    }
    const isAboutRun = stated
      ? holdsName(stated.whatWasSeen, name)
      : seemsToReport(runKind, name, text, runCommand);
    return isAboutRun ? [{ runKind, name, text, result: null }] : [];
  });
}

function readStatedRun({ statedRun }, text) {
  const [, name, result, whatWasSeen = ''] = statedRun.exec(text) ?? [];
  if (!name) return null;
  const isBarePass = result === RUN_RESULTS.passed && whatWasSeen === '';
  return { name, result: isBarePass ? null : result, whatWasSeen };
}

function seemsToReport({ mention }, name, text, runCommand) {
  const plainText = text.replace(EMPHASIS, '');
  const isPlayedByCommand =
    runCommand !== null && plainText.includes(`${runCommand} ${name}`);
  return (
    isPlayedByCommand || (mention.test(plainText) && holdsName(plainText, name))
  );
}

export function opensAsRun({ lead }, text) {
  return text
    .replace(EMPHASIS, '')
    .toLowerCase()
    .startsWith(lead.toLowerCase());
}

export function describeRunLead({ lead }, name, result) {
  return `**${lead} ${name}: ${result}.**`;
}

function isSameName(name, otherName) {
  return name.toLowerCase() === otherName.toLowerCase();
}

export function hasFailed(run) {
  return run.result === RUN_RESULTS.failed;
}

// A run in any other form may be one that failed, so runs prove something only when every one is a stated pass.
export function haveAllPassed(runs) {
  return (
    runs.length > 0 && runs.every(({ result }) => result === RUN_RESULTS.passed)
  );
}
