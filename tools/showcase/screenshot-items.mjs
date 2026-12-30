// What ptah screenshots shoots, read from the showcase plan or its own arguments, and the manifest items it records.
// Usage, from ptah screenshots: screenshot-items.mjs plan (--pull-request <pr> | --plan <file>) [--item <id>]... --out <items.json>
//        screenshot-items.mjs take-images --items <items.json> --images <folder> --shots <folder>
//        screenshot-items.mjs ad-hoc [--app <name>] [--after-only] [--history] --out <items.json> -- <page>...
//        screenshot-items.mjs manifest --items <items.json> --shots <folder> --media-url <url> --commit <sha> --pull-request <pr> [--images <folder>]
// plan and ad-hoc print one line per item for the shell: id, app, marker, after-only, history, clock, colour scheme and the pages, tab-separated.

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { readCapturePlan, selectEvidence } from './capture-plan.mjs';
import { findImageProblems, listImageNames } from './ready-made-images.mjs';
import { recordManifestItems } from './showcase-manifest.mjs';
import { STUB_SETUP_PREFIX } from './showcase-plan.mjs';
import { findApp, loadProjectConfig } from '../config/project-config.mjs';

export const SCREENSHOTS_KIND = 'screenshots';
// Pages given on the command line belong to no plan item, so they keep the name and marker every earlier PR used.
export const AD_HOC_SCREENSHOTS_ID = 'pr-screenshots';
export const AD_HOC_SCREENSHOTS_MARKER = '<!-- pr-screenshots -->';
export const SCREENSHOTS_MARKER_PREFIX = '<!-- pr-screenshots';
const PLAN_ITEM_MARKER = /^<!-- pr-screenshots:([a-z0-9-]+) -->/;
const PNG_EXTENSION = /\.png$/;
const FIELD_SEPARATOR = '\t';
// The shell reads the line split on tabs, which would swallow an empty field.
const UNSET_FIELD = '-';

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
      ? planned.filter((planItem) => !isStubbed(planItem))
      : planned.filter((planItem) => requestedIds.includes(planItem.id));
  if (planned.length === 0) {
    throw new Error(
      `the plan for #${plan.issue} has no ${SCREENSHOTS_KIND} items`,
    );
  }
  if (chosen.length === 0) {
    throw new Error(
      `every ${SCREENSHOTS_KIND} item of the plan for #${plan.issue} is shot from stubbed responses`,
    );
  }
  return chosen.map(toCaptureItem);
}

// The app cannot reach a stubbed state by itself, so shooting its page would show something else under the item's name.
export function listStubbedItemIds(plan) {
  return selectEvidence(plan, SCREENSHOTS_KIND)
    .filter(isStubbed)
    .map((planItem) => planItem.id);
}

function isStubbed(planItem) {
  return planItem.setup.startsWith(STUB_SETUP_PREFIX);
}

function toCaptureItem(planItem) {
  return {
    id: planItem.id,
    app: planItem.app ?? null,
    marker: describeScreenshotsMarker(planItem.id),
    isAfterOnly: planItem.details.mode === 'after-only',
    hasHistory: Boolean(planItem.details.history),
    clock: planItem.details.clock ?? null,
    colorScheme: planItem.details.colorScheme ?? null,
    pages: planItem.details.pages,
  };
}

export function buildAdHocItem(pages, { app = null, isAfterOnly, hasHistory }) {
  return {
    id: AD_HOC_SCREENSHOTS_ID,
    app,
    marker: AD_HOC_SCREENSHOTS_MARKER,
    isAfterOnly,
    hasHistory,
    clock: null,
    colorScheme: null,
    pages,
  };
}

export function formatCaptureLine(item) {
  return [
    item.id,
    item.app,
    item.marker,
    item.isAfterOnly,
    item.hasHistory,
    item.clock ?? UNSET_FIELD,
    item.colorScheme ?? UNSET_FIELD,
    item.pages.join(' '),
  ].join(FIELD_SEPARATOR);
}

// Each item's shots sit in a folder named for its id, so two items over one page never share a file.
export function buildScreenshotManifestItems(
  items,
  fileNamesById,
  { mediaUrlBase, commit, capturedAt, isReadyMade = false },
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
      app: item.app,
      commit,
      capturedAt,
      commentMarker: item.marker,
      pages: item.pages,
      files,
      ...(isReadyMade ? { isReadyMade } : {}),
      summary: `${Object.keys(files).length} screenshots`,
    };
  });
}

async function writePlannedItems(options) {
  const plan = await readCapturePlan({
    pullRequest: options['pull-request'],
    planFile: options.plan,
  });
  if (options.item.length === 0) warnOfStubbedItems(plan);
  await writeCaptureItems(
    options.out,
    selectScreenshotItems(plan, options.item),
  );
}

function warnOfStubbedItems(plan) {
  for (const id of listStubbedItemIds(plan)) {
    console.error(
      `  ${id} is not shot: its state comes from stubbed responses. Shoot it from those, then post the images with ptah screenshots --images <folder> --item ${id} <pr>`,
    );
  }
}

function takeReadyMadeImages(options) {
  const [item] = JSON.parse(readFileSync(options.items, 'utf8'));
  const problems = findImageProblems(item, options.images);
  if (problems.length > 0) {
    throw new Error(
      `the images in ${options.images} do not fit ${item.id}:\n${problems.map((problem) => `- ${problem}`).join('\n')}`,
    );
  }
  const shotsFolder = join(options.shots, item.id);
  mkdirSync(shotsFolder, { recursive: true });
  for (const imageName of listImageNames(item)) {
    copyFileSync(join(options.images, imageName), join(shotsFolder, imageName));
    console.log(`  ${item.id}: ${imageName}`);
  }
}

async function writeAdHocItems(options, pages) {
  if (pages.length === 0) throw new Error('ad-hoc needs at least one page');
  await writeCaptureItems(options.out, [
    buildAdHocItem(pages, {
      app: options.app,
      isAfterOnly: Boolean(options['after-only']),
      hasHistory: Boolean(options.history),
    }),
  ]);
}

// Each item names its app, the default one when it gave none, so the shell starts the right app for it.
async function writeCaptureItems(path, items) {
  const config = await loadProjectConfig();
  const appItems = items.map((item) => ({
    ...item,
    app: findApp(config, item.app).name,
  }));
  writeFileSync(path, `${JSON.stringify(appItems, null, 2)}\n`);
  for (const item of appItems) console.log(formatCaptureLine(item));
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
    isReadyMade: Boolean(options.images),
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
  'take-images': (options) => takeReadyMadeImages(options),
  manifest: (options) => recordShotItems(options),
};

const OPTIONS = {
  'pull-request': { type: 'string' },
  plan: { type: 'string' },
  item: { type: 'string', multiple: true, default: [] },
  app: { type: 'string' },
  out: { type: 'string' },
  'after-only': { type: 'boolean' },
  history: { type: 'boolean' },
  items: { type: 'string' },
  shots: { type: 'string' },
  images: { type: 'string' },
  'media-url': { type: 'string' },
  commit: { type: 'string' },
};

const USAGE =
  'Usage: screenshot-items.mjs plan (--pull-request <pr> | --plan <file>) [--item <id>]... --out <items.json> | ad-hoc [--app <name>] [--after-only] [--history] --out <items.json> -- <page>... | take-images --items <items.json> --images <folder> --shots <folder> | manifest --items <items.json> --shots <folder> --media-url <url> --commit <sha> --pull-request <pr> [--images <folder>]';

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
