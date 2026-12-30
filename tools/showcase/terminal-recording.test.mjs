import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LAST_FRAME_HOLD_SECONDS } from './terminal-render.mjs';
import { measureMediaSeconds } from './video-assembly.mjs';
import { hasSound } from './spoken-recording-fixtures.mjs';

const PTAH = fileURLToPath(new URL('../../bin/ptah', import.meta.url));
const FIXTURE_ROOT = fileURLToPath(new URL('../../fixture', import.meta.url));
const CHROME = '/opt/google/chrome/chrome';
const MADE_UP_PASSWORD = 'hunter2x';
const PASSWORD_DIGEST = createHash('sha256')
  .update(MADE_UP_PASSWORD)
  .digest('hex');

function canRun(command, commandArguments) {
  return spawnSync(command, commandArguments).status === 0;
}

const canRecord =
  canRun('script', ['--version']) &&
  canRun('ffmpeg', ['-version']) &&
  existsSync(CHROME);

describe('a whole local terminal recording', { skip: !canRecord }, () => {
  let projectRoot;

  before(() => {
    projectRoot = mkdtempSync(join(tmpdir(), 'terminal-recording-'));
    copyFileSync(
      join(FIXTURE_ROOT, 'ptah.config.json'),
      join(projectRoot, 'ptah.config.json'),
    );
    copyFileSync(
      join(FIXTURE_ROOT, 'typed-sessions/sign-in.steps'),
      join(projectRoot, 'sign-in.steps'),
    );
    writeFileSync(
      join(projectRoot, 'captioned.steps'),
      'wait $\nsay One word is printed.\ntype echo printed\nwait printed\npause 1\ntype exit\n',
    );
  });

  after(() => rmSync(projectRoot, { recursive: true, force: true }));

  function recordLocally(id, commandWords, environment = {}) {
    runTerminal(['--local', id, '--', ...commandWords], environment);
    return readRecordedFile(id, 'terminal.json');
  }

  function readRecordedFile(id, file) {
    return readFileSync(describeRecordedFile(id, file), 'utf8');
  }

  function describeRecordedFile(id, file) {
    return join(projectRoot, 'dist/showcase/local/terminal', id, file);
  }

  function runTerminal(terminalArguments, environment) {
    const run = spawnSync(PTAH, ['terminal', ...terminalArguments], {
      encoding: 'utf8',
      timeout: 120_000,
      env: {
        ...process.env,
        ...environment,
        PATH: `${fileURLToPath(new URL('../../bin', import.meta.url))}:${process.env.PATH}`,
        PTAH_PROJECT_ROOT: projectRoot,
      },
    });
    assert.equal(run.status, 0, run.stderr);
    return run;
  }

  it('records the environment with neither a secret nor its digest', () => {
    const recorded = recordLocally('environment', ['printenv'], {
      DEMO_PASSWORD: MADE_UP_PASSWORD,
    });
    assert.match(recorded, /PTAH_TERMINAL_MASKED_VARIABLES_FILE=/);
    assert.doesNotMatch(recorded, new RegExp(MADE_UP_PASSWORD));
    assert.doesNotMatch(recorded, new RegExp(PASSWORD_DIGEST));
  });

  it('masks a secret a typed session types, given as env NAME=value', () => {
    const recorded = recordLocally('signed-in', [
      'env',
      `FIXTURE_PASSWORD=${MADE_UP_PASSWORD}`,
      'ptah',
      'typed-session',
      'sign-in.steps',
    ]);
    assert.match(recorded, /Signed in\./);
    assert.doesNotMatch(recorded, new RegExp(MADE_UP_PASSWORD));
    assert.doesNotMatch(recorded, new RegExp(PASSWORD_DIGEST));
  });

  const TYPED_SESSION = ['ptah', 'typed-session', 'captioned.steps'];

  it('keeps a captioned video whole and silent, with a warning, when no voice can run', () => {
    const run = runTerminal(
      ['--local', '--voiced', 'voiceless', '--', ...TYPED_SESSION],
      {
        PTAH_NARRATION_PROVIDER: 'chatterbox',
        XDG_DATA_HOME: join(projectRoot, 'no-voices'),
      },
    );
    assert.match(run.stderr, /warning: the video is silent/);
    assert.equal(
      hasSound(describeRecordedFile('voiceless', 'terminal.mp4')),
      false,
    );
    assert.match(readRecordedFile('voiceless', 'captions.vtt'), /One word/);
    assert.equal(
      existsSync(describeRecordedFile('voiceless', 'spoken-captions.json')),
      false,
    );
  });

  it('shows a plain command’s lines at their marks, from a file beside it', () => {
    writeFileSync(
      join(projectRoot, 'plain.steps'),
      'say Two words are printed.\nwait first\nsay Then the last.\n',
    );
    runTerminal(
      [
        '--local',
        '--steps',
        join(projectRoot, 'plain.steps'),
        'plain',
        '--',
        'printf',
        'first\\nlast\\n',
      ],
      {},
    );
    assert.match(
      readRecordedFile('plain', 'captions.vtt'),
      /Two words are printed\.[^]*Then the last\./,
    );
  });

  it('plays only the part between its marks, and keeps the whole recording beside it', () => {
    writeFileSync(
      join(projectRoot, 'cut.steps'),
      'wait compiled\nstart\nsay The package is made.\nwait packed\nstop\n',
    );
    runTerminal(
      [
        '--local',
        '--steps',
        join(projectRoot, 'cut.steps'),
        'cut',
        '--',
        'bash',
        '-c',
        'for unit in 1 2 3 4; do echo unit $unit; sleep 1; done; echo compiled; sleep 1; echo packed; sleep 1.5; echo cleaning; sleep 1.5; echo cleaned',
      ],
      {},
    );

    const shownSeconds = measureMediaSeconds(
      describeRecordedFile('cut', 'terminal.mp4'),
    );
    const wholeSeconds = measureMediaSeconds(
      describeRecordedFile('cut', 'terminal.whole.mp4'),
    );
    assert.ok(
      Math.abs(shownSeconds - (1 + LAST_FRAME_HOLD_SECONDS)) < 0.5,
      `${shownSeconds}`,
    );
    assert.ok(wholeSeconds > 10, `${wholeSeconds}`);
  });

  it('refuses lines a plain command cannot take before running it', () => {
    writeFileSync(join(projectRoot, 'typing.steps'), 'type ls\n');
    const run = spawnSync(
      PTAH,
      [
        'terminal',
        '--local',
        '--steps',
        join(projectRoot, 'typing.steps'),
        'typing',
        '--',
        'touch',
        'was-run',
      ],
      {
        encoding: 'utf8',
        env: { ...process.env, PTAH_PROJECT_ROOT: projectRoot },
      },
    );
    assert.equal(run.status, 1);
    assert.match(run.stderr, /line 1: type is for a typed session/);
    assert.equal(existsSync(join(projectRoot, 'was-run')), false);
  });

  it('warns that a command with no lines is silent, and says how to add them', () => {
    const run = runTerminal(
      ['--local', '--voiced', 'no-lines', '--', 'echo', 'printed'],
      {},
    );
    assert.match(
      run.stderr,
      /warning: the video is silent: it has no lines to speak\. Add .*details\.steps .*--steps/,
    );
  });

  it('names a mark that is not in the output, and says nothing about having no lines', () => {
    writeFileSync(
      join(projectRoot, 'unfound.steps'),
      'say It starts.\nwait never printed\nsay Done.\n',
    );
    const run = runTerminal(
      [
        '--local',
        '--voiced',
        '--steps',
        join(projectRoot, 'unfound.steps'),
        'unfound',
        '--',
        'echo',
        'printed',
      ],
      {},
    );
    assert.match(
      run.stderr,
      /"never printed" is not in the recording.*so its video is silent/,
    );
    assert.doesNotMatch(run.stderr, /no lines to speak/);
  });

  it('keeps the clips of a recording and of its steps placed again in one folder', () => {
    runTerminal(['--local', 'replaced', '--', ...TYPED_SESSION], {});
    runTerminal(
      [
        '--local',
        '--voiced',
        '--replace-steps',
        'replaced',
        join(projectRoot, 'captioned.steps'),
      ],
      {
        PTAH_NARRATION_PROVIDER: 'chatterbox',
        XDG_DATA_HOME: join(projectRoot, 'no-voices'),
      },
    );
    const clipsFolder = 'spoken-captions/terminal-replaced';
    assert.ok(
      existsSync(join(projectRoot, 'dist/showcase/local', clipsFolder)),
    );
    assert.equal(
      existsSync(join(projectRoot, 'dist/showcase', clipsFolder)),
      false,
    );
  });

  it('voices no local recording unless asked, since a demo speaks it itself', () => {
    const run = runTerminal(['--local', 'unasked', '--', ...TYPED_SESSION], {
      PTAH_NARRATION_PROVIDER: 'no-such-voice',
    });
    assert.doesNotMatch(run.stderr, /warning/);
  });
});
