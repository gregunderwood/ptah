import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CHECK = fileURLToPath(
  new URL('./check-project-strings.sh', import.meta.url),
);

function checkFolderHolding(fileText) {
  const folder = mkdtempSync(join(tmpdir(), 'ptah-strings-'));
  try {
    writeFileSync(join(folder, 'tool.sh'), fileText);
    return spawnSync(CHECK, [folder], { encoding: 'utf8' });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

describe('the check for project-specific strings', () => {
  it('passes a folder that names nothing from the original project', () => {
    const outcome = checkFolderHolding(
      'readonly SERVER_PORT="$PTAH_SCREENSHOTS_SERVER_PORT"\n',
    );
    assert.equal(outcome.status, 0);
    assert.match(outcome.stdout, /none found/);
  });

  it('fails a folder that names a host, a port or a stack, and lists each line', () => {
    const outcome = checkFolderHolding(
      'ssh elantris\nreadonly SERVER_PORT=7020\nreadonly STACK=tempestas-pr-media\nreadonly PORT=17020\n',
    );
    assert.equal(outcome.status, 1);
    assert.match(outcome.stdout, /tool\.sh:1:ssh elantris/);
    assert.match(outcome.stdout, /tool\.sh:2:readonly SERVER_PORT=7020/);
    assert.match(
      outcome.stdout,
      /tool\.sh:3:readonly STACK=tempestas-pr-media/,
    );
    assert.doesNotMatch(outcome.stdout, /17020/);
  });

  it("fails a folder that keeps the original project's domain in its test data", () => {
    const outcome = checkFolderHolding(
      "const HEATER = 'heater-1';\nrun('tools/simulator/up.sh');\nreadonly RELAYOUT_MILLISECONDS=1000\nssh pi@board.local\nThat label exists only on a Pi 4.\nconst SIM_PI_ID = 'x';\n",
    );
    assert.equal(outcome.status, 1);
    assert.match(outcome.stdout, /tool\.sh:1:const HEATER/);
    assert.match(outcome.stdout, /tool\.sh:2:run\('tools\/simulator/);
    assert.doesNotMatch(outcome.stdout, /RELAYOUT/);
    assert.match(outcome.stdout, /tool\.sh:4:ssh pi@board\.local/);
    assert.match(outcome.stdout, /tool\.sh:5:That label exists only on a Pi 4/);
    assert.match(outcome.stdout, /tool\.sh:6:const SIM_PI_ID/);
  });

  it('passes the package, the plugin and the fixture as they are', () => {
    const outcome = spawnSync(CHECK, [], { encoding: 'utf8' });
    assert.equal(outcome.status, 0, outcome.stdout);
  });
});
