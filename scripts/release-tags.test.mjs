import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const RELEASE_TAG = /(?:ptah#|"ref": ")(v\d+\.\d+\.\d+)/g;
const FILES_NAMING_THE_RELEASE = ['README.md', 'fixture/.claude/settings.json'];

function readPtahFile(path) {
  return readFileSync(
    fileURLToPath(new URL(`../${path}`, import.meta.url)),
    'utf8',
  );
}

const { version } = JSON.parse(readPtahFile('package.json'));

for (const path of FILES_NAMING_THE_RELEASE) {
  it(`${path} names only the current release`, () => {
    const tags = [...readPtahFile(path).matchAll(RELEASE_TAG)].map(
      ([, tag]) => tag,
    );
    assert.ok(tags.length > 0);
    assert.deepEqual([...new Set(tags)], [`v${version}`]);
  });
}

it('the plugin and the lockfile are at the version of the tools', () => {
  const plugin = JSON.parse(
    readPtahFile('plugins/ptah/.claude-plugin/plugin.json'),
  );
  const lockfile = JSON.parse(readPtahFile('package-lock.json'));
  assert.equal(plugin.version, version);
  assert.equal(lockfile.version, version);
  assert.equal(lockfile.packages[''].version, version);
});
