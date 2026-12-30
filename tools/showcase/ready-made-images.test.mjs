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
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readEvidenceFromComments } from './evidence-comments.mjs';
import { findImageProblems, listImageNames } from './ready-made-images.mjs';

const REPOSITORY_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const PTAH = join(REPOSITORY_ROOT, 'bin/ptah');
const PNG = Buffer.from('89504e470d0a1a0a', 'hex');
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

function writeImages(imageNames, contents = PNG) {
  for (const imageName of imageNames) {
    writeFileSync(join(imagesFolder, imageName), contents);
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
      'notes-desktop-after.png is not a PNG',
      'notes-phone-after.png is missing',
      "notes-tablet-after.png is not one of the item's images",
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
    assert.deepEqual(commentItem.files, manifestItem.files);
    assert.ok(manifestItem.commit.startsWith(commentItem.commit));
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
