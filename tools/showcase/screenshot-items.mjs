// What ptah screenshots shoots, read from the showcase plan or its own arguments, and the manifest items it records.
// Usage, from ptah screenshots: screenshot-items.mjs plan (--pull-request <pr> | --plan <file>) [--item <id>]... --out <items.json>
//        screenshot-items.mjs ad-hoc [--after-only] [--history] --out <items.json> -- <page>...
//        screenshot-items.mjs manifest --items <items.json> --shots <folder> --media-url <url> --commit <sha> --pull-request <pr>
// plan and ad-hoc print one line per item for the shell: id, marker, after-only, history and the pages, tab-separated.

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { readCapturePlan, selectEvidence } from './capture-plan.mjs';
import { recordManifestItems } from './showcase-manifest.mjs';

export const SCREENSHOTS_KIND = 'screenshots';
// Pages given on the command line belong to no plan item, so they keep the name and marker every earlier PR used.
export const AD_HOC_SCREENSHOTS_ID = 'pr-screenshots';
export const AD_HOC_SCREENSHOTS_MARKER = '<!-- pr-screenshots -->';
export const SCREENSHOTS_MARKER_PREFIX = '<!-- pr-screenshots';
const PLAN_ITEM_MARKER = /^<!-- pr-screenshots:([a-z0-9-]+) -->/;
const PNG_EXTENSION = /\.png$/;
const FIELD_SEPARATOR = '\t';

export function describeScreenshotsMarker(id) {
  return id === AD_HOC_SCREENSHOTS_ID
    ? AD_HOC_SCREENSHOTS_MARKER
    : `<!-- pr-screenshots:${id} -->`;
}

export function readScreenshotsMarkerId(body) {
  if (body.startsWith(AD_HOC_SCREENSHOTS_MARKER)) return AD_HOC_SCREENSHOTS_ID;
  return PLAN_ITEM_MARKER.exec(body)?.[1] ?? null;
}

export function selectScreenshotItems(plan, requestedIds = []) {
  const planned = selectEvidence(plan, SCREENSHOTS_KIND);
  const unknownIds = requestedIds.filter(
    (id) => !planned.some((planItem) => planItem.id === id),
  );
  if (unknownIds.length > 0) {
    throw new Error(
      `the plan for #${plan.issue} has no screenshots item ${unknownIds.join(', ')}`,
    );
  }
  const chosen =
    requestedIds.length === 0
      ? planned
      : planned.filter((planItem) => requestedIds.includes(planItem.id));
  if (chosen.length === 0) {
    throw new Error(
      `the plan for #${plan.issue} has no ${SCREENSHOTS_KIND} items`,
    );
  }
  return chosen.map(toCaptureItem);
}

function toCaptureItem(planItem) {
  return {
    id: planItem.id,
    marker: describeScreenshotsMarker(planItem.id),
    isAfterOnly: planItem.details.mode === 'after-only',
    hasHistory: Boolean(planItem.details.history),
    pages: planItem.details.pages,
  };
}

export function buildAdHocItem(pages, { isAfterOnly, hasHistory }) {
  return {
    id: AD_HOC_SCREENSHOTS_ID,
    marker: AD_HOC_SCREENSHOTS_MARKER,
    isAfterOnly,
    hasHistory,
    pages,
  };
}

export function formatCaptureLine(item) {
  return [
    item.id,
    item.marker,
    item.isAfterOnly,
    item.hasHistory,
    item.pages.join(' '),
  ].join(FIELD_SEPARATOR);
}

// Each item's shots sit in a folder named for its id, so two items over one page never share a file.
export function buildScreenshotManifestItems(
  items,
  fileNamesById,
  { mediaUrlBase, commit, capturedAt },
) {
  return items.map((item) => {
    const files = Object.fromEntries(
      (fileNamesById[item.id] ?? []).map((fileName) => [
        fileName.replace(PNG_EXTENSION, ''),
        `${mediaUrlBase}/${item.id}/${fileName}`,
      ]),
    );
    return {
      id: item.id,
      kind: SCREENSHOTS_KIND,
      commit,
      capturedAt,
      commentMarker: item.marker,
      pages: item.pages,
      files,
      summary: `${Object.keys(files).length} screenshots`,
    };
  });
}

async function writePlannedItems(options) {
  const plan = await readCapturePlan({
    pullRequest: options['pull-request'],
    planFile: options.plan,
  });
  writeCaptureItems(options.out, selectScreenshotItems(plan, options.item));
}

function writeAdHocItems(options, pages) {
  if (pages.length === 0) throw new Error('ad-hoc needs at least one page');
  writeCaptureItems(options.out, [
    buildAdHocItem(pages, {
      isAfterOnly: Boolean(options['after-only']),
      hasHistory: Boolean(options.history),
    }),
  ]);
}

function writeCaptureItems(path, items) {
  writeFileSync(path, `${JSON.stringify(items, null, 2)}\n`);
  for (const item of items) console.log(formatCaptureLine(item));
}

function recordShotItems(options) {
  const items = JSON.parse(readFileSync(options.items, 'utf8'));
  const fileNamesById = Object.fromEntries(
    items.map((item) => [item.id, listShots(join(options.shots, item.id))]),
  );
  const manifestItems = buildScreenshotManifestItems(items, fileNamesById, {
    mediaUrlBase: options['media-url'],
    commit: options.commit,
    capturedAt: new Date().toISOString(),
  });
  console.log(
    `  ${recordManifestItems(Number(options['pull-request']), manifestItems)}`,
  );
}

function listShots(folder) {
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((fileName) => PNG_EXTENSION.test(fileName))
    .sort();
}

const COMMANDS = {
  plan: (options) => writePlannedItems(options),
  'ad-hoc': (options, pages) => writeAdHocItems(options, pages),
  manifest: (options) => recordShotItems(options),
};

const OPTIONS = {
  'pull-request': { type: 'string' },
  plan: { type: 'string' },
  item: { type: 'string', multiple: true, default: [] },
  out: { type: 'string' },
  'after-only': { type: 'boolean' },
  history: { type: 'boolean' },
  items: { type: 'string' },
  shots: { type: 'string' },
  'media-url': { type: 'string' },
  commit: { type: 'string' },
};

const USAGE =
  'Usage: screenshot-items.mjs plan (--pull-request <pr> | --plan <file>) [--item <id>]... --out <items.json> | ad-hoc [--after-only] [--history] --out <items.json> -- <page>... | manifest --items <items.json> --shots <folder> --media-url <url> --commit <sha> --pull-request <pr>';

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const runCommand = COMMANDS[command];
  if (!runCommand) throw new Error(USAGE);
  const { values, positionals } = parseArgs({
    args: rest,
    options: OPTIONS,
    allowPositionals: true,
  });
  await runCommand(values, positionals);
}

const isRunDirectly =
  import.meta.url === pathToFileURL(process.argv[1] ?? '').href;
if (isRunDirectly) {
  main().catch((error) => {
    console.error(`screenshot-items: ${error.message}`);
    process.exit(1);
  });
}
