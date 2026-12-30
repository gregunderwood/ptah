// Reads a hand-made run's result from the one place it may stand, never from the words around it.

import { LINE_KINDS, readLines } from './markdown-lines.mjs';
import { readBullets } from './markdown-text.mjs';
import { NOT_A_HOST, holdsName, isSameName } from './proof-reading.mjs';

export const RUN_RESULTS = { passed: 'passed', failed: 'failed' };

const INLINE_COMMENT = /<!--.*?-->/g;
const QUOTE = /^\s*>/;
const TOP_LEVEL_BULLET = /^[-*] +/;
const ITEM_MARKERS =
  /^[ \t]*(?:(?:[-*+]|\d{1,9}[.)]|>|#{1,6}|\|)(?:[ \t]+|(?<=>|\|)))+/;
const EMPHASIS = /[*`]|__/g;

export const BENCH_RUN = createRunKind({
  lead: 'Bench run on',
  name: `(?!${NOT_A_HOST})[A-Za-z0-9_-]+`,
  mention: /\bbench\b/i,
});
export const SCENARIO_RUN = createRunKind({
  lead: 'Scenario run of',
  name: '[A-Za-z0-9_-]+(?:\\.[A-Za-z0-9_-]+)*',
  mention: /^(?!.*\bcomparisons?\b).*\bscenarios?\b/is,
});

function createRunKind({ lead, name, mention }) {
  return {
    lead,
    mention,
    openingRun: new RegExp(`^${lead} +(${name})(?=[\\s:,.;)]|$)`, 'i'),
    statedRun: new RegExp(
      `^\\*\\*${lead} (${name}): (${Object.values(RUN_RESULTS).join('|')})\\.\\*\\*(?:\\s+(\\S[\\s\\S]*)|$)`,
    ),
  };
}

// A pass counts only from a bullet of its own; nested, numbered and plain text is read too, since a failed run may be told there.
export function listReportItems(section) {
  const lines = listLinesToRead(section);
  const bullets = readBullets(
    lines
      .filter(({ canCount }) => canCount)
      .map(({ text }) => text)
      .join('\n'),
  );
  const items = [];
  let isAfterBlank = true;
  for (const line of lines) {
    const isBlank = line.text.trim() === '';
    if (!isBlank && (isAfterBlank || startsItem(line))) {
      items.push({
        text: line.text.replace(ITEM_MARKERS, '').trim(),
        bullet:
          line.canCount && TOP_LEVEL_BULLET.test(line.text)
            ? bullets.shift()
            : null,
      });
    } else if (!isBlank) {
      items.at(-1).text += `\n${line.text.trim()}`;
    }
    isAfterBlank = isBlank;
  }
  return items;
}

// A block left open hides what follows, perhaps by mistake, so that is read for failed runs and never counts as a pass.
function listLinesToRead(section) {
  const { lines, unclosedFrom } = readLines(section);
  return lines
    .map((line) => ({
      ...line,
      canCount: unclosedFrom === null || line.start < unclosedFrom,
      opensUnclosedBlock: line.start === unclosedFrom,
    }))
    .filter(
      ({ kind, text, canCount }) =>
        !canCount || kind === LINE_KINDS.text || QUOTE.test(text),
    )
    .map((line) => ({ ...line, text: line.text.replace(INLINE_COMMENT, '') }));
}

function startsItem({ text, canCount, opensUnclosedBlock }) {
  const opensRunInUnclosedBlock =
    !canCount &&
    [BENCH_RUN, SCENARIO_RUN].some((runKind) => opensAsRun(runKind, text));
  return (
    ITEM_MARKERS.test(text) || opensUnclosedBlock || opensRunInUnclosedBlock
  );
}

// Every item that seems to report a run of the name, with no result unless it is stated in its place.
export function listRunsOf(runKind, name, items, runCommand = null) {
  return items.flatMap(({ text, bullet }) => {
    const stated = readStatedRun(runKind, bullet ?? text);
    if (stated && isSameName(stated.name, name)) {
      const isCounted = bullet !== null || stated.result === RUN_RESULTS.failed;
      const result = isCounted ? stated.result : null;
      return [{ runKind, name, text, result }];
    }
    const isAboutRun = stated
      ? holdsName(stated.whatWasSeen, name)
      : seemsToReport(runKind, name, text, runCommand);
    return isAboutRun ? [{ runKind, name, text, result: null }] : [];
  });
}

export function listNamesReported({ openingRun }, items) {
  return items.flatMap(({ text }) => {
    const [, name] = openingRun.exec(text.replace(EMPHASIS, '')) ?? [];
    return name ? [name] : [];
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

export function hasFailed(run) {
  return run.result === RUN_RESULTS.failed;
}

// A run in any other form may be one that failed, so runs prove something only when every one is a stated pass.
export function haveAllPassed(runs) {
  return (
    runs.length > 0 && runs.every(({ result }) => result === RUN_RESULTS.passed)
  );
}
