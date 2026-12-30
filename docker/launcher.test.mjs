import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const LAUNCHER = fileURLToPath(new URL('./launcher.sh', import.meta.url));
const PACKAGE_FILE = fileURLToPath(new URL('../package.json', import.meta.url));
const RELEASE_TAG = `v${JSON.parse(readFileSync(PACKAGE_FILE, 'utf8')).version}`;
const RELEASED_IMAGE = `ghcr.io/gregunderwood/ptah:${RELEASE_TAG}`;
const SYSTEM_PATH = '/usr/bin:/bin';
const DOCKER_STUB = '#!/usr/bin/env bash\nprintf "%s\\n" "$@"\n';
const COMMIT_IDENTITY = [
  '-c',
  'user.name=Test',
  '-c',
  'user.email=test@example.com',
];

let scratchFolder;
let stubFolder;
let checkout;

beforeEach(() => {
  scratchFolder = realpathSync(mkdtempSync(join(tmpdir(), 'ptah-launcher-')));
  stubFolder = join(scratchFolder, 'stubs');
  checkout = join(scratchFolder, 'projects', 'notes');
  mkdirSync(stubFolder);
  mkdirSync(checkout, { recursive: true });
  writeFileSync(join(stubFolder, 'docker'), DOCKER_STUB);
  chmodSync(join(stubFolder, 'docker'), 0o755);
  execFileSync('git', ['init', '--quiet', checkout]);
});

afterEach(() => rmSync(scratchFolder, { recursive: true, force: true }));

function runLauncher(launcherArguments, { folder = checkout, env = {} } = {}) {
  return spawnSync('bash', [LAUNCHER, ...launcherArguments], {
    cwd: folder,
    encoding: 'utf8',
    env: {
      PATH: `${stubFolder}:${SYSTEM_PATH}`,
      HOME: join(scratchFolder, 'home'),
      ...env,
    },
  });
}

function readDockerArguments(launcherArguments, options) {
  const outcome = runLauncher(launcherArguments, options);
  assert.equal(outcome.status, 0, outcome.stderr);
  return outcome.stdout.trimEnd().split('\n');
}

function listValuesOf(option, dockerArguments) {
  return dockerArguments.filter(
    (_argument, index) => dockerArguments[index - 1] === option,
  );
}

function listBindMounts(dockerArguments) {
  return listValuesOf('--mount', dockerArguments)
    .filter((mount) => mount.startsWith('type=bind'))
    .map((mount) => mount.match(/source=([^,]+),target=([^,]+),(.+)$/).slice(1))
    .map(([source, target, access]) => {
      assert.equal(source, target, 'a folder keeps its host path');
      return `${source} ${access}`;
    });
}

describe('the launcher', () => {
  it('runs the command in the image of its own release', () => {
    const dockerArguments = readDockerArguments(['plan', 'read', '12']);
    assert.deepEqual(dockerArguments.slice(-5), [
      RELEASED_IMAGE,
      'ptah',
      'plan',
      'read',
      '12',
    ]);
  });

  it('runs the image PTAH_IMAGE names instead', () => {
    const dockerArguments = readDockerArguments(['--version'], {
      env: { PTAH_IMAGE: 'notes-ptah:local' },
    });
    assert.deepEqual(dockerArguments.slice(-3), [
      'notes-ptah:local',
      'ptah',
      '--version',
    ]);
  });

  it('runs any program in the same container after run', () => {
    const dockerArguments = readDockerArguments(['run', 'gh', 'auth', 'login']);
    assert.deepEqual(dockerArguments.slice(-4), [
      RELEASED_IMAGE,
      'gh',
      'auth',
      'login',
    ]);
  });

  it('asks which program to run when run names none', () => {
    const outcome = runLauncher(['run']);
    assert.equal(outcome.status, 1);
    assert.match(outcome.stderr, /ptah run gh auth login/);
  });

  it('refuses the status line, as a host install', () => {
    const outcome = runLauncher(['statusline', 'install']);
    assert.equal(outcome.status, 1);
    assert.equal(outcome.stdout, '');
    assert.match(outcome.stderr, /the status line is a host install/);
  });

  it('says it needs Docker when there is none', () => {
    const pathWithoutDocker = join(scratchFolder, 'no-docker');
    mkdirSync(pathWithoutDocker);
    symlinkSync('/usr/bin/id', join(pathWithoutDocker, 'id'));
    const outcome = spawnSync('/usr/bin/bash', [LAUNCHER, '--version'], {
      encoding: 'utf8',
      env: { PATH: pathWithoutDocker },
    });
    assert.equal(outcome.status, 1);
    assert.match(outcome.stderr, /docker is not on the PATH/);
  });

  it('runs as the calling user, in a home volume of their own', () => {
    const dockerArguments = readDockerArguments(['--version']);
    const userId = process.getuid();
    assert.deepEqual(listValuesOf('--user', dockerArguments), [
      `${userId}:${process.getgid()}`,
    ]);
    assert.ok(
      dockerArguments.includes(
        `type=volume,source=ptah-home-${userId},target=/ptah/home`,
      ),
    );
  });

  it('attaches open input, and no terminal when there is none', () => {
    const dockerArguments = readDockerArguments(['--version']);
    assert.ok(dockerArguments.includes('--interactive'));
    assert.ok(!dockerArguments.includes('--tty'));
  });

  it('attaches no input when it is closed', () => {
    const outcome = spawnSync(
      'bash',
      ['-c', 'exec bash "$0" --version <&-', LAUNCHER],
      {
        cwd: checkout,
        encoding: 'utf8',
        env: { PATH: `${stubFolder}:${SYSTEM_PATH}`, HOME: scratchFolder },
      },
    );
    assert.equal(outcome.status, 0, outcome.stderr);
    assert.ok(!outcome.stdout.includes('--interactive'));
  });
});

describe('what the launcher mounts', () => {
  it("mounts the checkout's parent, where the base worktree goes, and works in the folder it was called from", () => {
    const subfolder = join(checkout, 'app');
    mkdirSync(subfolder);
    const dockerArguments = readDockerArguments(['--version'], {
      folder: subfolder,
    });
    assert.deepEqual(listBindMounts(dockerArguments), [
      `${join(scratchFolder, 'projects')} readonly=false`,
    ]);
    assert.deepEqual(listValuesOf('--workdir', dockerArguments), [subfolder]);
  });

  it("mounts the main checkout's git folder for a worktree elsewhere", () => {
    execFileSync('git', [
      '-C',
      checkout,
      ...COMMIT_IDENTITY,
      'commit',
      '--quiet',
      '--allow-empty',
      '--message',
      'start',
    ]);
    const worktree = join(scratchFolder, 'worktrees', 'issue');
    execFileSync('git', [
      '-C',
      checkout,
      'worktree',
      'add',
      '--quiet',
      worktree,
    ]);
    assert.deepEqual(
      listBindMounts(readDockerArguments(['--version'], { folder: worktree })),
      [
        `${join(scratchFolder, 'worktrees')} readonly=false`,
        `${join(checkout, '.git')} readonly=false`,
      ],
    );
  });

  it('mounts only the folder itself outside a checkout', () => {
    const folder = join(scratchFolder, 'projects');
    assert.deepEqual(
      listBindMounts(readDockerArguments(['--version'], { folder })),
      [`${folder} readonly=false`],
    );
  });

  it("never mounts over one of the image's own folders", () => {
    for (const folder of ['/', '/usr/bin']) {
      assert.deepEqual(
        listBindMounts(readDockerArguments(['--version'], { folder })),
        [],
      );
    }
  });

  it('mounts the project PTAH_PROJECT_ROOT names, by its real path', () => {
    const linkedCheckout = join(scratchFolder, 'linked');
    symlinkSync(checkout, linkedCheckout);
    const folder = join(scratchFolder, 'elsewhere');
    mkdirSync(folder);
    const dockerArguments = readDockerArguments(['--version'], {
      folder,
      env: { PTAH_PROJECT_ROOT: linkedCheckout },
    });
    assert.deepEqual(listBindMounts(dockerArguments), [
      `${folder} readonly=false`,
      `${join(scratchFolder, 'projects')} readonly=false`,
    ]);
  });

  it('mounts a folder with spaces in its name', () => {
    const folder = join(scratchFolder, 'my notes');
    mkdirSync(folder);
    assert.deepEqual(
      listBindMounts(readDockerArguments(['--version'], { folder })),
      [`${folder} readonly=false`],
    );
  });

  it('refuses a path with a comma, which Docker cannot mount, saying so', () => {
    const folder = join(scratchFolder, 'notes, old');
    mkdirSync(folder);
    const outcome = runLauncher(['--version'], { folder });
    assert.equal(outcome.status, 1);
    assert.match(outcome.stderr, /cannot mount a path with a comma/);
  });

  it('finds a voice sample named by a relative path', () => {
    const sample = join(checkout, '..', '..', 'sample.wav');
    writeFileSync(sample, '');
    const dockerArguments = readDockerArguments(['voice', 'check'], {
      env: { PTAH_VOICE_SAMPLE: '../../sample.wav' },
    });
    assert.ok(
      listBindMounts(dockerArguments).includes(
        `${join(scratchFolder, 'sample.wav')} readonly`,
      ),
    );
  });

  it('mounts the voice sample PTAH_VOICE_SAMPLE names, to read', () => {
    const sample = join(scratchFolder, 'sample.wav');
    writeFileSync(sample, '');
    const dockerArguments = readDockerArguments(['voice', 'check'], {
      env: { PTAH_VOICE_SAMPLE: sample },
    });
    assert.ok(listBindMounts(dockerArguments).includes(`${sample} readonly`));
  });
});

describe('the home folder', () => {
  let home;
  let project;

  beforeEach(() => {
    home = join(scratchFolder, 'home');
    project = join(home, 'notes');
    execFileSync('git', ['init', '--quiet', project]);
  });

  function findRefusal(dockerArguments) {
    return listValuesOf('--env', dockerArguments).find((variable) =>
      variable.startsWith('PTAH_BASE_WORKTREE_REFUSAL='),
    );
  }

  it('is not mounted for a project directly in it, which refuses a base worktree', () => {
    const dockerArguments = readDockerArguments(['red-green', '12'], {
      folder: project,
    });
    assert.deepEqual(listBindMounts(dockerArguments), [
      `${project} readonly=false`,
    ]);
    assert.match(
      findRefusal(dockerArguments),
      /Move the project into a folder/,
    );
  });

  it('is not mounted when HOME reaches it through a symlink', () => {
    const linkedHome = join(scratchFolder, 'linked-home');
    symlinkSync(home, linkedHome);
    for (const folder of [project, join(linkedHome, 'notes')]) {
      const dockerArguments = readDockerArguments(['--version'], {
        folder,
        env: { HOME: linkedHome },
      });
      assert.deepEqual(listBindMounts(dockerArguments), [
        `${project} readonly=false`,
      ]);
    }
  });

  it('is not mounted when HOME is unset or empty, as in some services', () => {
    for (const HOME of [undefined, '']) {
      const outcome = runLauncher(['--version'], {
        folder: userInfo().homedir,
        env: { HOME },
      });
      assert.equal(outcome.status, 0, outcome.stderr);
      assert.ok(!outcome.stdout.includes('type=bind'), outcome.stdout);
    }
  });

  it('is not mounted for a command run in it or above it, which says so', () => {
    for (const folder of [home, scratchFolder]) {
      const outcome = runLauncher(['--version'], { folder });
      assert.equal(outcome.status, 0, outcome.stderr);
      assert.ok(!outcome.stdout.includes('type=bind'));
      assert.match(outcome.stderr, /running without .*PTAH_SHARE_HOME=yes/);
    }
  });

  it('is not mounted when it is a checkout itself, nor is the folder above it', () => {
    execFileSync('git', ['init', '--quiet', home]);
    const outcome = runLauncher(['--version'], { folder: home });
    assert.equal(outcome.status, 0, outcome.stderr);
    assert.ok(!outcome.stdout.includes('type=bind'));
  });

  it('is mounted once PTAH_SHARE_HOME is yes, with a base worktree allowed', () => {
    const dockerArguments = readDockerArguments(['red-green', '12'], {
      folder: project,
      env: { PTAH_SHARE_HOME: 'yes' },
    });
    assert.deepEqual(listBindMounts(dockerArguments), [
      `${home} readonly=false`,
    ]);
    assert.equal(findRefusal(dockerArguments), undefined);
  });

  it('stays out of the way of a project in a subfolder of it', () => {
    const nestedProject = join(home, 'projects', 'notes');
    execFileSync('git', ['init', '--quiet', nestedProject]);
    const dockerArguments = readDockerArguments(['red-green', '12'], {
      folder: nestedProject,
    });
    assert.deepEqual(listBindMounts(dockerArguments), [
      `${join(home, 'projects')} readonly=false`,
    ]);
    assert.equal(findRefusal(dockerArguments), undefined);
  });
});

describe('what the launcher passes through', () => {
  it('passes the GitHub, AWS and ptah variables by name, never by value', () => {
    const secret = 'made-up-secret';
    const dockerArguments = readDockerArguments(['--version'], {
      env: {
        GH_TOKEN: secret,
        AWS_PROFILE: 'media',
        PTAH_NARRATION_PROVIDER: 'auto',
        DATABASE_PASSWORD: secret,
      },
    });
    assert.deepEqual(listValuesOf('--env', dockerArguments).sort(), [
      'AWS_PROFILE',
      'GH_TOKEN',
      'PTAH_NARRATION_PROVIDER',
    ]);
    assert.ok(!dockerArguments.join('\n').includes(secret));
  });

  it('passes the ssh agent when one is listening', async () => {
    const agentSocket = join(scratchFolder, 'agent');
    const agent = createServer().listen(agentSocket);
    await new Promise((resolve) => agent.once('listening', resolve));
    const dockerArguments = readDockerArguments(['--version'], {
      env: { SSH_AUTH_SOCK: agentSocket },
    });
    agent.close();
    assert.ok(
      dockerArguments.includes(`SSH_AUTH_SOCK=${agentSocket}`),
      dockerArguments.join('\n'),
    );
    assert.ok(
      listBindMounts(dockerArguments).includes(`${agentSocket} readonly=false`),
    );
  });
});

describe("the guard's container", () => {
  it('reads the home folder and the checkout, with no network, sign-ins or download', () => {
    const home = join(scratchFolder, 'home');
    mkdirSync(home);
    const dockerArguments = readDockerArguments(['guard-command'], {
      env: { GH_TOKEN: 'made-up-secret' },
    });
    assert.deepEqual(listValuesOf('--network', dockerArguments), ['none']);
    assert.deepEqual(listValuesOf('--pull', dockerArguments), ['never']);
    assert.deepEqual(listValuesOf('--env', dockerArguments), ['HOME']);
    const mounts = listBindMounts(dockerArguments);
    assert.ok(mounts.includes(`${home} readonly`));
    assert.ok(mounts.every((mount) => mount.endsWith(' readonly')));
    assert.ok(!dockerArguments.join('\n').includes('type=volume'));
  });
});
