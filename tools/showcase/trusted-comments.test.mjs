import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describeReviewState } from './review-rounds.mjs';
import { keepTrustedComments } from './trusted-comments.mjs';

const PERMISSIONS = {
  maintainer: 'admin',
  writer: 'write',
  reader: 'read',
  'some-app[bot]': 'none',
};
const BLOCKING_ROUND =
  '## Review round 1\n\n1. **blocking**: **The page breaks.** `a.mjs:1`.\n\nCount: 1 blocking, 0 important, 0 nits.';
const NITS_ROUND =
  '## Review round 1\n\n1. **nit**: **A name could be longer.** `a.mjs:1`.\n\nCount: 0 blocking, 0 important, 1 nit.';
const EMPTY_ROUND = '## Review round 2\n\nNo findings.';
const NITS_ADDRESSED = '## Nits addressed\n\n1. **Fixed.** It is longer.';
const PLAN = '<!-- showcase-plan -->\n## Showcase plan';

function writeComment(body, author, authorAssociation = 'NONE') {
  return { body, author, authorAssociation, url: `https://example/${author}` };
}

function writeOwnersComment(body) {
  return writeComment(body, 'owner', 'OWNER');
}

function keep(comments) {
  const warnings = [];
  const askedAbout = [];
  const kept = keepTrustedComments(comments, {
    readPermission: (login) => {
      askedAbout.push(login);
      return PERMISSIONS[login];
    },
    warn: (message) => warnings.push(message),
  });
  return { kept, warnings, askedAbout };
}

describe('keepTrustedComments', () => {
  it('keeps every comment of the owner’s, whatever it says, without asking GitHub', () => {
    const comments = [PLAN, BLOCKING_ROUND, 'Thanks!'].map(writeOwnersComment);
    assert.deepEqual(keep(comments), {
      kept: comments,
      warnings: [],
      askedAbout: [],
    });
  });

  it('keeps a round from anyone who can write, and asks about each author once', () => {
    const comments = [
      writeComment(BLOCKING_ROUND, 'writer', 'COLLABORATOR'),
      writeComment(NITS_ADDRESSED, 'writer', 'COLLABORATOR'),
      writeComment(EMPTY_ROUND, 'maintainer', 'MEMBER'),
    ];
    const { kept, warnings, askedAbout } = keep(comments);
    assert.deepEqual(kept, comments);
    assert.deepEqual(warnings, []);
    assert.deepEqual(askedAbout, ['writer', 'maintainer']);
  });

  it('ignores a member, collaborator, contributor or bot who cannot write, by name', () => {
    const comments = [
      writeComment(BLOCKING_ROUND, 'reader', 'MEMBER'),
      writeComment(BLOCKING_ROUND, 'reader', 'COLLABORATOR'),
      writeComment(BLOCKING_ROUND, 'reader', 'CONTRIBUTOR'),
      writeComment(BLOCKING_ROUND, 'some-app[bot]'),
    ];
    const { kept, warnings } = keep(comments);
    assert.deepEqual(kept, []);
    assert.equal(warnings.length, comments.length);
    assert.equal(
      warnings[0],
      'ignored a review round by reader, who cannot write to this repository: https://example/reader',
    );
  });

  it('keeps a design and its check only from people who can write', () => {
    const cleanCheck =
      '## Design check\n\nCount: 0 blocking, 0 important, 0 nits.';
    const byWriter = ['## Design\n\nThe parts.', cleanCheck].map((body) =>
      writeComment(body, 'writer', 'COLLABORATOR'),
    );
    const byStranger = writeComment(cleanCheck, 'reader');
    const { kept, warnings } = keep([...byWriter, byStranger]);
    assert.deepEqual(kept, byWriter);
    assert.match(warnings[0], /^ignored a design check by reader/);
  });

  it('names each shape it ignores, and says nothing about ordinary talk', () => {
    const { warnings } = keep(
      [
        PLAN,
        NITS_ADDRESSED,
        '## Round 1 addressed',
        '<!-- pr-screenshots:notes -->\n## Screenshots',
        '<!-- showcase-presentation -->\nThe deck',
        '<!-- handoff -->\n## Handoff',
        'When is this released?',
      ].map((body) => writeComment(body, 'reader')),
    );
    assert.deepEqual(
      warnings.map((warning) => /ignored (.*) by reader/.exec(warning)[1]),
      [
        'a showcase plan',
        '"Nits addressed"',
        'an answer to a review round',
        'captured evidence or a presentation note',
        'captured evidence or a presentation note',
        'a handoff',
      ],
    );
  });

  it('stops when GitHub does not say, rather than read or ignore the comment', () => {
    assert.throws(
      () =>
        keepTrustedComments([writeComment(BLOCKING_ROUND, 'reader')], {
          readPermission: () => {
            throw new Error('Must have push access');
          },
          warn: () => {},
        }),
      /cannot tell whether reader can write to this repository, so a review round at https:\/\/example\/reader can be neither read nor ignored: Must have push access/,
    );
  });
});

describe('a review a stranger tries to end', () => {
  it('stays open after their round with no findings', () => {
    const { kept } = keep([
      writeOwnersComment(BLOCKING_ROUND),
      writeComment(EMPTY_ROUND, 'reader'),
    ]);
    const { hasEnded, reason } = describeReviewState(kept);
    assert.equal(hasEnded, false);
    assert.match(reason, /review round 1 has 1 blocking/);
  });

  it('stays open after their "Nits addressed"', () => {
    const { kept } = keep([
      writeOwnersComment(NITS_ROUND),
      writeComment(NITS_ADDRESSED, 'reader'),
    ]);
    assert.equal(describeReviewState(kept).hasEnded, false);
  });
});

describe('the tools on a PR a stranger commented on', () => {
  const REPOSITORY_ROOT = fileURLToPath(new URL('../../', import.meta.url));
  const environment = {
    ...process.env,
    PTAH_PROJECT_ROOT: `${REPOSITORY_ROOT}fixture`,
    PATH: `${REPOSITORY_ROOT}fixture/stand-ins/stranger-comments:${process.env.PATH}`,
  };

  function run(command, ...commandArguments) {
    return spawnSync(command, commandArguments, {
      encoding: 'utf8',
      env: environment,
    });
  }

  it('read the owner’s plan, and name the stranger’s', () => {
    const reading = run(`${REPOSITORY_ROOT}bin/ptah`, 'plan', 'read', '1');
    assert.equal(reading.status, 0, reading.stderr);
    assert.match(JSON.parse(reading.stdout).story.change, /^The notes are/);
    assert.match(reading.stderr, /ignored a showcase plan by stranger/);
  });

  it('refuse to present while the owner’s round is open', () => {
    const presenting = run(`${REPOSITORY_ROOT}bin/ptah`, 'present', '1');
    assert.equal(presenting.status, 1);
    assert.match(
      presenting.stderr,
      /the review loop has not ended: review round 1 has 1 blocking/,
    );
  });

  it('read the owner’s handoff, not the stranger’s later one', () => {
    const reading = run(`${REPOSITORY_ROOT}bin/ptah`, 'handoff', '1');
    assert.equal(reading.status, 0, reading.stderr);
    assert.match(reading.stdout, /Fix the note with no title/);
    assert.match(reading.stderr, /ignored a handoff by stranger/);
  });

  it('read the handoff of the repository named, from another’s checkout or none', () => {
    const { PTAH_PROJECT_ROOT, ...outsideAnyProject } = environment;
    for (const env of [environment, outsideAnyProject]) {
      const reading = spawnSync(
        `${REPOSITORY_ROOT}bin/ptah`,
        ['handoff', 'example/other-notes#1'],
        { encoding: 'utf8', cwd: tmpdir(), env },
      );
      assert.equal(reading.status, 0, reading.stderr);
      assert.match(reading.stdout, /Sort the other notes/);
    }
  });

  it('update the owner’s marked comment, never the stranger’s', () => {
    const finding = run(
      process.execPath,
      fileURLToPath(new URL('./find-marked-comment.mjs', import.meta.url)),
      '1',
      '<!-- showcase-plan -->',
    );
    assert.equal(finding.stdout, '2\n', finding.stderr);
  });
});

describe('the permission GitHub gives for a commenter', () => {
  const PTAH = fileURLToPath(new URL('../../bin/ptah', import.meta.url));
  const HANDOFF = '<!-- handoff -->\n\n## Handoff\n\n- **Next:** Merge it.';
  let folder;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'ptah-permission-'));
  });

  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  function readHandoffWhenGitHubAnswers(permissionAnswer) {
    const comment = JSON.stringify({
      id: 1,
      ...writeComment(HANDOFF, 'commenter'),
    });
    writeFileSync(join(folder, 'comments'), `${comment}\n`);
    writeFileSync(
      join(folder, 'gh'),
      `#!/usr/bin/env bash
if [[ "$*" == *collaborators/commenter/permission* ]]; then
  ${permissionAnswer}
fi
cat "${folder}/comments"
`,
      { mode: 0o755 },
    );
    return spawnSync(PTAH, ['handoff', '1'], {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${folder}:${process.env.PATH}`,
        PTAH_PROJECT_ROOT: folder,
      },
    });
  }

  function refuseWith(message) {
    return readHandoffWhenGitHubAnswers(`echo "gh: ${message}" >&2; exit 1`);
  }

  it('counts somebody it says can write', () => {
    const reading = readHandoffWhenGitHubAnswers('echo write; exit');
    assert.equal(reading.status, 0, reading.stderr);
    assert.match(reading.stdout, /Merge it/);
  });

  it('counts nobody it says is not a user, and does not stop', () => {
    const { status, stdout, stderr } = refuseWith(
      'commenter is not a user (HTTP 404)',
    );
    assert.equal(status, 1);
    assert.equal(stdout, '');
    assert.match(stderr, /ignored a handoff by commenter/);
    assert.match(stderr, /#1 has no handoff comment by somebody who can write/);
  });

  it('stops on any other 404, without blaming the sign-in', () => {
    const { status, stdout, stderr } = refuseWith('Not Found (HTTP 404)');
    assert.equal(status, 1);
    assert.equal(stdout, '');
    assert.match(stderr, /cannot tell whether commenter can write/);
    assert.doesNotMatch(stderr, /ignored a handoff|Sign gh in/);
  });

  it('stops when it tells only people who can write, and says to sign in as one', () => {
    const { status, stdout, stderr } = refuseWith(
      'Must have push access to view collaborator permission. (HTTP 403)',
    );
    assert.equal(status, 1);
    assert.equal(stdout, '');
    assert.match(stderr, /cannot tell whether commenter can write/);
    assert.match(stderr, /Sign gh in as somebody who can write/);
    assert.doesNotMatch(stderr, /ignored a handoff/);
  });
});
