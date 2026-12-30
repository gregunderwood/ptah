import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PTAH = fileURLToPath(new URL('../../bin/ptah', import.meta.url));
const TEMPLATE = readFileSync(new URL('./stack.yml', import.meta.url), 'utf8');
const CONFIG = {
  name: 'notes-app',
  repository: 'notes-app',
  evidenceKinds: ['terminal'],
  gate: { commands: ['npm test'] },
  codeMap: [{ area: 'pages', paths: ['src/'] }],
  media: {
    stackName: 'notes-pr-media',
    region: 'us-east-2',
    demoPrefix: 'videos/{repository}',
  },
};

function readListItem(firstLine) {
  const [, textFromItem] = TEMPLATE.split(`- ${firstLine}\n`);
  assert.ok(textFromItem, `the template has no "${firstLine}"`);
  return textFromItem.split(/\n\s*- (?:Sid|Id): |\n\n/)[0];
}

describe('the media stack’s template', () => {
  it('expires PR media, and nothing outside its folder', () => {
    assert.match(
      readListItem('Id: ExpirePullRequestMedia'),
      /Prefix: !Sub \$\{MediaRoot\}\/\n\s+ExpirationInDays: !Ref RetentionDays/,
    );
    assert.equal(TEMPLATE.match(/ExpirationInDays/g).length, 1);
  });

  it('refuses a demo folder that would expire with the PR media', () => {
    assert.match(
      TEMPLATE,
      /Assert: !Not \[!Equals \[!Ref DemoRoot, !Ref MediaRoot\]\]/,
    );
  });

  it('lets anyone read a demo, and only the publisher write, remove and list them', () => {
    const readByAnyone = readListItem('Sid: ReadDemosByUrl');
    assert.match(readByAnyone, /Principal: '\*'\n\s+Action: s3:GetObject\n/);
    assert.match(readByAnyone, /\$\{DemoRoot\}\/\*/);

    const publisherRights = readListItem('Sid: PublishAndRemoveDemos');
    assert.match(publisherRights, /- s3:PutObject\n\s+- s3:DeleteObject\n/);
    assert.match(publisherRights, /\$\{DemoRoot\}\/\*/);
    assert.match(
      readListItem('Sid: ListDemos'),
      /s3:prefix: !Sub \$\{DemoRoot\}\/\*/,
    );
    assert.equal(TEMPLATE.match(/s3:DeleteObject/g).length, 1);
  });
});

describe('deploying the media stack', () => {
  let projectRoot;

  beforeEach(() => {
    projectRoot = mkdtempSync(join(tmpdir(), 'ptah-media-deploy-'));
    writeFileSync(
      join(projectRoot, 'ptah.config.json'),
      JSON.stringify(CONFIG),
    );
    writeFileSync(join(projectRoot, 'aws'), '#!/usr/bin/env bash\necho "$*"\n');
    chmodSync(join(projectRoot, 'aws'), 0o755);
  });

  afterEach(() => rmSync(projectRoot, { recursive: true, force: true }));

  it('gives the stack the top folders of the project’s media and demo prefixes', () => {
    const { stdout, stderr, status } = spawnSync(PTAH, ['media-deploy'], {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${projectRoot}:${process.env.PATH}`,
        PTAH_PROJECT_ROOT: projectRoot,
      },
    });
    assert.equal(status, 0, stderr);
    assert.match(stdout, /RetentionDays=180 MediaRoot=pr DemoRoot=videos /);
  });
});
