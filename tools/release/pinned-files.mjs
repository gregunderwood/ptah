import { execFileSync, spawnSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { replaceFile } from '../lib/replace-file.mjs';

const JSON_INDENT = 2;
const MARKETPLACE_NAME = 'ptah';
const PROJECT_SETTINGS_FILE = '.claude/settings.json';
const ADDED_LINE = /^\+(?!\+\+ )/;
const PAST_RELEASES_FILE = /^(?:change-?log|changes|history|release-?notes)\b/i;
const NAMES_PTAH = /\bptah\b/i;

export function movePin(settingsPath, tag) {
  const text = readFileSync(settingsPath, 'utf8');
  replaceFile(settingsPath, moveRefInText(text, tag));
}

// Changes only the ref's own characters where it can, so the project's formatting survives.
export function moveRefInText(text, tag) {
  const settings = JSON.parse(text);
  const source = settings.extraKnownMarketplaces[MARKETPLACE_NAME].source;
  const previousTag = source.ref;
  source.ref = tag;
  const candidates =
    previousTag === undefined
      ? addRefAfterEachRepository(text, tag)
      : replaceEachRef(text, previousTag, tag);
  return (
    candidates.find((candidate) =>
      isDeepStrictEqual(JSON.parse(candidate), settings),
    ) ?? `${JSON.stringify(settings, null, JSON_INDENT)}\n`
  );
}

function replaceEachRef(text, previousTag, tag) {
  return [...text.matchAll(/"ref"\s*:\s*"([^"]*)"/g)]
    .filter(([, ref]) => ref === previousTag)
    .map((match) =>
      replaceMatch(
        text,
        match,
        match[0].replace(`"${previousTag}"`, () => `"${tag}"`),
      ),
    );
}

function addRefAfterEachRepository(text, tag) {
  return [...text.matchAll(/(\s*)"repo"\s*:\s*"[^"]*"/g)].map((match) =>
    replaceMatch(text, match, `${match[0]},${match[1]}"ref": "${tag}"`),
  );
}

function replaceMatch(text, match, replacement) {
  return (
    text.slice(0, match.index) +
    replacement +
    text.slice(match.index + match[0].length)
  );
}

// Lines of the project's tracked Markdown, its changelog aside, that name ptah and the tag it is pinned to.
export function findDocLines(projectRoot, pinnedTag) {
  return listTrackedMarkdown(projectRoot).flatMap((path) =>
    readFileSync(join(projectRoot, path), 'utf8')
      .split('\n')
      .map((line, index) => ({ path, lineNumber: index + 1, line }))
      .filter(({ line }) => namesPinnedPtah(line, pinnedTag)),
  );
}

export function moveDocLines(projectRoot, docLines, pinnedTag, tag) {
  for (const path of new Set(docLines.map((docLine) => docLine.path))) {
    const filePath = join(projectRoot, path);
    const movedLines = readFileSync(filePath, 'utf8')
      .split('\n')
      .map((line) =>
        namesPinnedPtah(line, pinnedTag)
          ? line.replace(matchTag(pinnedTag), () => tag)
          : line,
      );
    replaceFile(filePath, movedLines.join('\n'));
  }
}

// The project's tracked files with an uncommitted line that names the tag. A checkout with no commit yet has none.
export function findUncommittedMoves(projectRoot, tag) {
  const readDiff = (...options) =>
    spawnSync(
      'git',
      [
        '-C',
        projectRoot,
        'diff',
        '--no-ext-diff',
        '--no-color',
        '--relative',
        ...options,
      ],
      { encoding: 'utf8' },
    ).stdout;
  return readDiff(
    '--name-only',
    '-z',
    'HEAD',
    '--',
    '*.md',
    PROJECT_SETTINGS_FILE,
  )
    .split('\0')
    .filter(Boolean)
    .filter((path) =>
      readDiff('--unified=0', 'HEAD', '--', path)
        .split('\n')
        .some((line) => ADDED_LINE.test(line) && matchTag(tag).test(line)),
    );
}

function namesPinnedPtah(line, pinnedTag) {
  return NAMES_PTAH.test(line) && matchTag(pinnedTag).test(line);
}

function matchTag(tag) {
  return new RegExp(
    String.raw`(?<![\w.-])${tag.replaceAll('.', String.raw`\.`)}(?![\w-]|\.\d)`,
    'g',
  );
}

function listTrackedMarkdown(projectRoot) {
  return execFileSync('git', ['-C', projectRoot, 'ls-files', '-z', '*.md'], {
    encoding: 'utf8',
  })
    .split('\0')
    .filter(
      (path) =>
        path &&
        !PAST_RELEASES_FILE.test(basename(path)) &&
        isFileOfItsOwn(join(projectRoot, path)),
    );
}

// A tracked file can be deleted, or a link to another tracked one.
function isFileOfItsOwn(path) {
  return lstatSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
}
