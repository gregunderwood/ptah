import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import Module from 'node:module';
import { resolveImport } from './project-import-resolver.mjs';

const SETTINGS_SPECIFIER = 'ptah/walkthrough/settings';
const SETTINGS_URL = new URL(
  '../walkthrough/recording-settings.mjs',
  import.meta.url,
).href;
const WALKTHROUGH_URL = new URL(
  '../walkthrough/walkthrough.mjs',
  import.meta.url,
).href;
const PROJECT_SCRIPT_URL = 'file:///srv/notes-app/tour.walk.ts';

const resolveFileName = Module._resolveFilename;

afterEach(() => {
  Module._resolveFilename = resolveFileName;
});

function refuseToResolve(specifier) {
  assert.fail(`${specifier} was left to Node`);
}

function requireFromProject(specifier, conditions, resolveNext) {
  return resolveImport(
    specifier,
    { parentURL: PROJECT_SCRIPT_URL, conditions },
    resolveNext,
  );
}

describe('resolving an import of ptah made with require', () => {
  it('takes the conditions as an array, or as the set Node 22.15.0 gives', () => {
    for (const conditions of [['node', 'require'], new Set(['require'])]) {
      assert.equal(
        requireFromProject(SETTINGS_SPECIFIER, conditions, refuseToResolve).url,
        SETTINGS_URL,
      );
    }
  });

  it('ends where the lookup it makes runs the hook again, as Node 24 does', () => {
    let hookRuns = 0;
    Module._resolveFilename = (specifier, ...lookupArguments) => {
      hookRuns += 1;
      const { url } = requireFromProject(specifier, ['require'], () => ({
        url: resolveFileName(specifier, ...lookupArguments),
      }));
      return url;
    };
    const { url } = requireFromProject(
      SETTINGS_SPECIFIER,
      ['require'],
      refuseToResolve,
    );
    assert.equal(url, SETTINGS_URL);
    assert.equal(hookRuns, 1);
  });

  it('answers the next import after one that is not found', () => {
    assert.throws(() =>
      requireFromProject('ptah/nothing', ['require'], refuseToResolve),
    );
    assert.equal(
      requireFromProject(SETTINGS_SPECIFIER, ['require'], refuseToResolve).url,
      SETTINGS_URL,
    );
  });
});

describe("resolving Playwright's test package for ptah", () => {
  for (const conditions of [['require'], ['import']]) {
    it(`says the project needs it when it has none, for ${conditions[0]}`, () => {
      requireFromProject(SETTINGS_SPECIFIER, ['require'], refuseToResolve);
      assert.throws(
        () =>
          resolveImport(
            '@playwright/test',
            { parentURL: WALKTHROUGH_URL, conditions },
            (specifier) => {
              throw Object.assign(new Error(`no ${specifier}`), {
                code: 'ERR_MODULE_NOT_FOUND',
              });
            },
          ),
        /ptah's walkthroughs need @playwright\/test in the project\. Install it there/,
      );
    });
  }
});
