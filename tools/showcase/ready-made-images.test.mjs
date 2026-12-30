import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readEvidenceFromComments } from './evidence-comments.mjs';
import { findImageProblems, listImageNames } from './ready-made-images.mjs';

const REPOSITORY_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const PTAH = join(REPOSITORY_ROOT, 'bin/ptah');
const DESKTOP_PNG = buildPng(1280, 860);
const PHONE_PNG = buildPng(780, 1688);
const STUBBED_ITEM = {
  id: 'notes-unavailable',
  isAfterOnly: true,
  pages: ['notes'],
};

let workDir;
let imagesFolder;

beforeEach(() => {
  workDir = mkdtempSync(join(tmpdir(), 'ready-made-'));
  imagesFolder = join(workDir, 'images');
  mkdirSync(imagesFolder);
});

afterEach(() => rmSync(workDir, { recursive: true, force: true }));

// A PNG as far as its size: the signature, the header, and the chunk that ends one.
function buildPng(width, height) {
  const png = Buffer.concat([
    Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'),
    Buffer.alloc(17),
    Buffer.from('0000000049454e44ae426082', 'hex'),
  ]);
  png.writeUInt32BE(width, 16);
  png.writeUInt32BE(height, 20);
  return png;
}

function writeImages(imageNames, contents) {
  for (const imageName of imageNames) {
    writeFileSync(
      join(imagesFolder, imageName),
      contents ?? (imageName.includes('-phone-') ? PHONE_PNG : DESKTOP_PNG),
    );
  }
}

describe('the images a ready-made item needs', () => {
  it('are each page at both widths, after only or before too', () => {
    assert.deepEqual(listImageNames(STUBBED_ITEM), [
      'notes-desktop-after.png',
      'notes-phone-after.png',
    ]);
    assert.deepEqual(
      listImageNames({
        isAfterOnly: false,
        pages: ['reports=reports/runtime', '/'],
      }),
      [
        'reports-runtime-desktop-before.png',
        'reports-runtime-phone-before.png',
        'reports-runtime-desktop-after.png',
        'reports-runtime-phone-after.png',
        '-desktop-before.png',
        '-phone-before.png',
        '-desktop-after.png',
        '-phone-after.png',
      ],
    );
  });

  it('are taken when each is there and is a PNG', () => {
    writeImages(listImageNames(STUBBED_ITEM));
    writeFileSync(join(imagesFolder, 'notes.txt'), 'How they were shot');
    assert.deepEqual(findImageProblems(STUBBED_ITEM, imagesFolder), []);
  });

  it('are refused by name when one is missing, no PNG, or not the item’s', () => {
    writeImages(['notes-desktop-after.png'], '<html>');
    writeImages(['notes-tablet-after.png']);
    assert.deepEqual(findImageProblems(STUBBED_ITEM, imagesFolder), [
      'notes-desktop-after.png is not a whole PNG',
      'notes-phone-after.png is missing',
      "notes-tablet-after.png is not one of the item's images",
    ]);
  });

  it('are refused when one is cut short, has no size, is too large, or is a link', () => {
    const refuseDesktopImage = (contents) => {
      writeImages(listImageNames(STUBBED_ITEM));
      writeImages(['notes-desktop-after.png'], contents);
      return findImageProblems(STUBBED_ITEM, imagesFolder);
    };
    const notWhole = ['notes-desktop-after.png is not a whole PNG'];
    assert.deepEqual(refuseDesktopImage(DESKTOP_PNG.subarray(0, 8)), notWhole);
    assert.deepEqual(refuseDesktopImage(DESKTOP_PNG.subarray(0, 33)), notWhole);
    assert.deepEqual(refuseDesktopImage(buildPng(0, 860)), notWhole);
    assert.deepEqual(refuseDesktopImage(Buffer.alloc(11 * 1024 * 1024)), [
      'notes-desktop-after.png is larger than 10 MB',
    ]);

    const outsideImage = join(workDir, 'private.png');
    writeFileSync(outsideImage, DESKTOP_PNG);
    rmSync(join(imagesFolder, 'notes-desktop-after.png'));
    symlinkSync(outsideImage, join(imagesFolder, 'notes-desktop-after.png'));
    assert.deepEqual(findImageProblems(STUBBED_ITEM, imagesFolder), [
      'notes-desktop-after.png is a link, not a file',
    ]);
  });

  it('are refused when one shot is given for both widths', () => {
    writeImages(listImageNames(STUBBED_ITEM), DESKTOP_PNG);
    assert.deepEqual(findImageProblems(STUBBED_ITEM, imagesFolder), [
      'notes-phone-after.png is the same size as notes-desktop-after.png, 1280 by 860',
    ]);
  });

  it('are refused when their folder does not exist', () => {
    assert.deepEqual(
      findImageProblems(STUBBED_ITEM, join(workDir, 'nowhere')),
      ['the folder does not exist'],
    );
  });
});

describe('ptah screenshots --images', () => {
  let projectDir;

  beforeEach(() => {
    projectDir = join(workDir, 'project');
    for (const part of ['app', 'showcase', 'stand-ins', 'ptah.config.json']) {
      cpSync(join(REPOSITORY_ROOT, 'fixture', part), join(projectDir, part), {
        recursive: true,
      });
    }
    writeFileSync(join(projectDir, '.gitignore'), 'dist/\n');
    runGit('init', '--quiet');
    runGit('add', '.');
    runGit('commit', '--quiet', '--no-gpg-sign', '-m', 'The fixture');
  });

  function runGit(...gitArguments) {
    const run = spawnSync(
      'git',
      [
        '-c',
        'user.name=Fixture',
        '-c',
        'user.email=fixture@users.noreply.github.com',
        ...gitArguments,
      ],
      { cwd: projectDir, encoding: 'utf8' },
    );
    assert.equal(run.status, 0, run.stderr);
  }

  function runScreenshots(...toolArguments) {
    return spawnSync(
      PTAH,
      [
        'screenshots',
        '--plan',
        'showcase/closing-plan.json',
        ...toolArguments,
        '1',
      ],
      {
        cwd: projectDir,
        encoding: 'utf8',
        env: {
          ...process.env,
          PTAH_PROJECT_ROOT: projectDir,
          PATH: `${join(projectDir, 'stand-ins')}:${process.env.PATH}`,
        },
      },
    );
  }

  it('posts them as the item’s evidence, saying they are ready-made, and records them in the manifest', () => {
    writeImages(listImageNames(STUBBED_ITEM));
    const run = runScreenshots(
      '--images',
      imagesFolder,
      '--item',
      'notes-unavailable',
    );
    assert.equal(run.status, 0, run.stdout + run.stderr);

    const [manifestItem] = JSON.parse(
      readFileSync(join(projectDir, 'dist/showcase/1/manifest.json'), 'utf8'),
    ).items;
    assert.equal(manifestItem.id, 'notes-unavailable');
    assert.equal(manifestItem.isReadyMade, true);
    assert.deepEqual(
      readdirSync(
        join(projectDir, 'dist/stand-ins/media/notes-unavailable'),
      ).sort(),
      listImageNames(STUBBED_ITEM),
    );

    const commentBody = readFileSync(
      join(
        projectDir,
        'dist/stand-ins/comments/pr-screenshots-notes-unavailable.md',
      ),
      'utf8',
    );
    const [commentItem] = readEvidenceFromComments([{ body: commentBody }]);
    assert.equal(commentItem.isReadyMade, true);
    assert.match(commentBody, /\*\*These images were made elsewhere\.\*\*/);
    assert.doesNotMatch(commentBody, /Taken at|after is this PR|Shot with/);
    assert.deepEqual(commentItem.files, manifestItem.files);
    assert.ok(manifestItem.commit.startsWith(commentItem.commit));
  });

  it('gives the plan’s clock and colour scheme as what it asks for, not as how they were made', () => {
    const item = { isAfterOnly: true, pages: ['closing'] };
    writeImages(listImageNames(item));
    const run = runScreenshots(
      '--images',
      imagesFolder,
      '--item',
      'after-closing-dark',
    );
    assert.equal(run.status, 0, run.stdout + run.stderr);
    const commentBody = readFileSync(
      join(
        projectDir,
        'dist/stand-ins/comments/pr-screenshots-after-closing-dark.md',
      ),
      'utf8',
    );
    assert.match(
      commentBody,
      /The plan asks for the clock at `2027-01-01T12:00:00Z` and the dark colour scheme\. Whether the images were made so is not known\./,
    );
    assert.doesNotMatch(commentBody, /Taken at|Shot with/);
  });

  it('shoots nothing, and does not fail, when every item is a stub', () => {
    const planFile = join(projectDir, 'showcase/closing-plan.json');
    const plan = JSON.parse(readFileSync(planFile, 'utf8'));
    plan.evidence = plan.evidence.filter(({ setup }) =>
      setup.startsWith('Stub:'),
    );
    writeFileSync(planFile, JSON.stringify(plan));
    runGit('commit', '--quiet', '--no-gpg-sign', '--all', '-m', 'Only stubs');
    const run = runScreenshots();
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /nothing to shoot/);
    assert.match(run.stderr, /notes-unavailable is not shot/);
  });

  it('posts nothing when an image is missing', () => {
    writeImages(['notes-desktop-after.png']);
    const run = runScreenshots(
      '--images',
      imagesFolder,
      '--item',
      'notes-unavailable',
    );
    assert.equal(run.status, 1);
    assert.match(run.stderr, /notes-phone-after\.png is missing/);
    assert.deepEqual(readdirSync(join(projectDir)).includes('dist'), false);
  });

  it('takes one item at a time', () => {
    const run = runScreenshots('--images', imagesFolder);
    assert.equal(run.status, 2);
    assert.match(run.stderr, /Usage/);
  });
});
