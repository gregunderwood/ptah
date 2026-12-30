import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import {
  buildChromeArguments,
  buildClockScript,
  describeClockTimezone,
  buildPageListUrl,
  findDevToolsUrl,
  fitViewportToContent,
  FORM_FACTORS,
  parseArguments,
} from './full-page-screenshot.mjs';

const DEVTOOLS_URL =
  'ws://127.0.0.1:36381/devtools/browser/b41bcb08-e7ae-4815-b3e9-7abf779c47a1';

const CLOSING_DAY = '2027-01-01T09:00:00-07:00';
const PNG_HEIGHT_OFFSET = 20;
const DARK_PAGE_EXTRA_PIXELS = 5000;
// As tall as its year, and taller still in the dark, so the shot's height says what the page saw.
const PAGE_TELLING_ITS_CONDITIONS = `data:text/html,${encodeURIComponent(`<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0"><script>
  const isDark = matchMedia('(prefers-color-scheme: dark)').matches;
  document.body.style.height = new Date().getUTCFullYear() + (isDark ? ${DARK_PAGE_EXTRA_PIXELS} : 0) + 'px';
</script>`)}`;

// Told by Intl, in the browser's own setting for the time.
const PAGE_TELLING_ITS_YEAR = `data:text/html,${encodeURIComponent(`<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0"><script>
  document.body.style.height = new Intl.DateTimeFormat('en', { year: 'numeric' }).format() + 'px';
</script>`)}`;

function layoutWithContentHeight(height) {
  return { cssContentSize: { x: 0, y: 0, width: 1280, height } };
}

describe('parseArguments', () => {
  it('reads the form factor, url, file and profile folder', () => {
    assert.deepEqual(
      parseArguments([
        'phone',
        'http://localhost:3220/reports',
        'shot.png',
        'profile',
      ]),
      {
        formFactor: FORM_FACTORS.phone,
        url: 'http://localhost:3220/reports',
        pngFile: 'shot.png',
        profileFolder: 'profile',
        clock: null,
        colorScheme: null,
      },
    );
  });

  it('reads the clock and the colour scheme to shoot in', () => {
    const { clock, colorScheme } = parseArguments([
      '--clock',
      CLOSING_DAY,
      '--color-scheme',
      'dark',
      'phone',
      'http://localhost:3220/',
      'shot.png',
      'profile',
    ]);
    assert.equal(clock, CLOSING_DAY);
    assert.equal(colorScheme, 'dark');
  });

  it('refuses a form factor it does not know', () => {
    assert.throws(
      () =>
        parseArguments([
          'tablet',
          'http://localhost:3220/',
          'shot.png',
          'profile',
        ]),
      /Usage/,
    );
  });

  it('refuses a missing argument', () => {
    assert.throws(
      () => parseArguments(['desktop', 'http://localhost:3220/']),
      /Usage/,
    );
  });
});

describe('FORM_FACTORS', () => {
  it('keeps the widths the comment labels: 1280 px desktop and 390 px phone', () => {
    assert.equal(FORM_FACTORS.desktop.width, 1280);
    assert.equal(FORM_FACTORS.phone.width, 390);
  });

  it('lays the phone out as a mobile viewport, the desktop not', () => {
    assert.equal(FORM_FACTORS.phone.mobile, true);
    assert.equal(FORM_FACTORS.desktop.mobile, false);
  });
});

describe('buildChromeArguments', () => {
  it('runs headless on a free debugging port, with its own profile and the form factor window', () => {
    const chromeArguments = buildChromeArguments(
      FORM_FACTORS.phone,
      '/tmp/profile',
    );
    assert.ok(chromeArguments.includes('--headless=new'));
    assert.ok(chromeArguments.includes('--remote-debugging-port=0'));
    assert.ok(chromeArguments.includes('--user-data-dir=/tmp/profile'));
    assert.ok(chromeArguments.includes('--window-size=390,844'));
  });
});

describe('findDevToolsUrl', () => {
  it('finds the browser endpoint among the lines Chrome prints', () => {
    const chromeOutput = `[1:2:ERROR:ssl_client_socket_impl.cc] handshake failed\n\nDevTools listening on ${DEVTOOLS_URL}\n`;
    assert.equal(findDevToolsUrl(chromeOutput), DEVTOOLS_URL);
  });

  it('finds nothing before Chrome is listening', () => {
    assert.equal(
      findDevToolsUrl('[1:2:WARNING:something unrelated]\n'),
      undefined,
    );
  });
});

describe('buildPageListUrl', () => {
  it('asks the same host and port for its page targets', () => {
    assert.equal(
      buildPageListUrl(DEVTOOLS_URL),
      'http://127.0.0.1:36381/json/list',
    );
  });
});

describe('fitViewportToContent', () => {
  it('stretches the viewport to a long page, at the same width and scale', () => {
    assert.deepEqual(
      fitViewportToContent(FORM_FACTORS.phone, layoutWithContentHeight(3120.4)),
      { ...FORM_FACTORS.phone, height: 3121 },
    );
  });

  it('keeps the window height for a page shorter than the window', () => {
    assert.deepEqual(
      fitViewportToContent(FORM_FACTORS.desktop, layoutWithContentHeight(400)),
      FORM_FACTORS.desktop,
    );
  });
});

describe('buildClockScript', () => {
  it('starts the page’s clock at the moment given, leaves other dates alone, and lets it run', () => {
    const page = { realNow: Date.parse('2026-06-01T00:00:00Z') };
    const seen = runInNewContext(
      `Date.now = () => realNow;
      ${buildClockScript(CLOSING_DAY)}
      const first = [Date.now(), new Date().getTime()];
      realNow += 1500;
      ({ first, later: Date.now(), given: new Date(0).getTime(), isDate: new Date() instanceof Date })`,
      page,
    );
    const closingDay = Date.parse(CLOSING_DAY);
    assert.deepEqual([...seen.first], [closingDay, closingDay]);
    assert.equal(seen.later, closingDay + 1500);
    assert.equal(seen.given, 0);
    assert.equal(seen.isDate, true);
  });
});

describe('every way a page can ask for the date', () => {
  function readDates() {
    return runInNewContext(
      `const madeByBrowser = new Date(0);
      ${buildClockScript(CLOSING_DAY)}
      const format = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC' });
      ({
        called: Date().slice(0, 15),
        constructed: new Date().toDateString(),
        formatted: format.format(),
        inParts: format.formatToParts().map(({ value }) => value).join(''),
        givenFormatted: format.format(new Date(0)),
        isBrowserDate: madeByBrowser instanceof Date,
        fromConstructor: new madeByBrowser.constructor().toDateString(),
        copied: new Date(new Date(0)).getTime(),
        isSubclassDate: new (class Day extends Date {})() instanceof Date,
        now: Date.now(),
        utc: Date.UTC(1970, 0, 1),
      })`,
    );
  }

  it('gives the same day, called, constructed or formatted', () => {
    const dates = readDates();
    const closingDay = new Date(CLOSING_DAY);
    assert.equal(dates.called, closingDay.toDateString());
    assert.equal(dates.constructed, closingDay.toDateString());
    assert.equal(dates.fromConstructor, closingDay.toDateString());
    assert.equal(dates.formatted, CLOSING_DAY.slice(0, 10));
    assert.equal(dates.inParts, CLOSING_DAY.slice(0, 10));
  });

  it('leaves dates it is given, and ones the browser makes, as they are', () => {
    const dates = readDates();
    assert.equal(dates.isBrowserDate, true);
    assert.equal(dates.isSubclassDate, true);
    assert.equal(dates.givenFormatted, '1970-01-01');
    assert.equal(dates.copied, 0);
    assert.equal(dates.utc, 0);
  });
});

describe('describeClockTimezone', () => {
  it('is the clock’s own offset, never the machine’s', () => {
    assert.equal(
      describeClockTimezone('2027-01-01T00:30:00+14:00'),
      'GMT+14:00',
    );
    assert.equal(
      describeClockTimezone('2027-01-01T09:00:00-07:00'),
      'GMT-07:00',
    );
    assert.equal(describeClockTimezone('2027-01-01T09:00:00Z'), 'UTC');
  });
});

describe('a shot at a clock and in a colour scheme', () => {
  function measureShot(page, ...conditions) {
    const folder = mkdtempSync(join(tmpdir(), 'conditions-'));
    const pngFile = join(folder, 'shot.png');
    try {
      const run = spawnSync(
        process.execPath,
        [
          fileURLToPath(new URL('./full-page-screenshot.mjs', import.meta.url)),
          ...conditions,
          'desktop',
          page,
          pngFile,
          join(folder, 'profile'),
        ],
        { encoding: 'utf8' },
      );
      assert.equal(run.status, 0, run.stderr);
      return readFileSync(pngFile).readUInt32BE(PNG_HEIGHT_OFFSET);
    } finally {
      rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
    }
  }

  it('shows the page as it is then, in the scheme asked for', () => {
    assert.equal(
      measureShot(
        PAGE_TELLING_ITS_CONDITIONS,
        '--clock',
        '2031-05-06T12:00:00Z',
      ),
      2031,
    );
    assert.equal(
      measureShot(
        PAGE_TELLING_ITS_CONDITIONS,
        '--clock',
        '2031-05-06T12:00:00Z',
        '--color-scheme',
        'dark',
      ),
      2031 + DARK_PAGE_EXTRA_PIXELS,
    );
  });

  it('shows the day it is at the clock’s own offset, wherever it is shot', () => {
    assert.equal(
      measureShot(
        PAGE_TELLING_ITS_YEAR,
        '--clock',
        '2031-01-01T00:30:00+14:00',
      ),
      2031,
    );
    assert.equal(
      measureShot(
        PAGE_TELLING_ITS_YEAR,
        '--clock',
        '2030-12-31T23:30:00-12:00',
      ),
      2030,
    );
  });
});
