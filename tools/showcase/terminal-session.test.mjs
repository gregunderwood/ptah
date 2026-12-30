import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { REDACTED } from './api-examples.mjs';
import { findHostsNamed } from './recording-rules.mjs';
import {
  PAUSE_SECONDS_AT_MOST,
  PROMPT_SECONDS,
  buildPlayerData,
  buildSession,
  buildTerminalManifestItem,
  describeMasking,
  describeRefusals,
  describeTerminalMarker,
  findSecretVariables,
  findTypedSession,
  formatCommandLine,
  formatMaskedCommandLine,
  maskSecrets,
  readScriptRecording,
  renderAsciicast,
  renderTerminalComment,
  describeRun,
  shortenPauses,
} from './terminal-session.mjs';

const MADE_UP_TOKEN = 'made-up-demo-token-1234';
const DEMO_TOKEN_VARIABLE = { name: 'DEMO_TOKEN', value: MADE_UP_TOKEN };
const MEDIA = 'https://media.example/pr/312/abc1234-20261208T000000Z';

// Shaped as script(1) writes them with --logging-format advanced: a header line, then the bytes each timing entry counts.
function buildScriptLogs(chunks, exitCode = 0) {
  const header = 'Script started on 2026-12-08 [COMMAND="x"]\n';
  const timingLines = [
    'H 0.000000 START_TIME 2026-12-08 15:52:15-07:00',
    ...chunks.map(
      (chunk) => `O ${chunk.delay.toFixed(6)} ${Buffer.byteLength(chunk.text)}`,
    ),
    `H 0.000000 EXIT_CODE ${exitCode}`,
  ];
  return {
    timingLog: timingLines.join('\n') + '\n',
    ioLog: Buffer.from(
      header + chunks.map((chunk) => chunk.text).join('') + '\nScript done\n',
    ),
  };
}

function recordChunks(chunks, exitCode) {
  const { timingLog, ioLog } = buildScriptLogs(chunks, exitCode);
  return readScriptRecording(timingLog, ioLog);
}

const REFUSED_HOSTS = ['host-one', 'host-two'];
const DEV_BOXES = ['bench-box'];
const HOST_RULES = { refusedHosts: REFUSED_HOSTS, devBoxes: DEV_BOXES };

describe('refusing a command that names a real host', () => {
  it("refuses each of the project's real hosts, in any case and inside an address", () => {
    for (const host of REFUSED_HOSTS) {
      assert.deepEqual(
        findHostsNamed(
          [`ssh deploy@${host.toUpperCase()}.local`],
          REFUSED_HOSTS,
        ),
        [host],
      );
      for (const isLocal of [false, true]) {
        assert.match(
          describeRefusals({}, ['ssh', `deploy@${host}.local`], {
            ...HOST_RULES,
            isLocal,
          }).join(' '),
          new RegExp(`names the real host ${host}`),
        );
      }
    }
  });

  it('lets a command that names no real host through', () => {
    assert.deepEqual(
      findHostsNamed(
        ['tools/emulator/up.sh --name sample-node'],
        REFUSED_HOSTS,
      ),
      [],
    );
    assert.deepEqual(
      describeRefusals({}, ['printenv', 'HOME'], HOST_RULES),
      [],
    );
  });

  it('refuses no host when the project names none', () => {
    assert.deepEqual(describeRefusals({}, ['ssh', 'host-one']), []);
  });

  it('says why it refuses', () => {
    assert.match(
      describeRefusals({}, ['mosquitto_sub', '-h', 'host-one'], HOST_RULES)[0],
      /names the real host host-one. Record against the local stack/,
    );
  });
});

describe('a command that gives a host by number', () => {
  for (const isLocal of [false, true]) {
    const mode = isLocal ? 'under --local' : 'for a PR recording';

    it(`refuses it ${mode}, saying it could be any box`, () => {
      assert.deepEqual(
        describeRefusals({}, ['ssh', '10.0.0.50', 'true'], {
          ...HOST_RULES,
          isLocal,
        }),
        [
          'the command gives 10.0.0.50, and a box given by number could be any box. Give a dev box by name, or this machine as localhost. If it is no host, such as a version, put the command in a script and run that.',
        ],
      );
    });

    it(`refuses it ${mode} even when the project names no hosts`, () => {
      assert.match(
        describeRefusals({}, ['ping', 'fe80::1%eth0'], { isLocal })[0],
        /gives fe80::1%eth0, and a box given by number could be any box/,
      );
    });

    it(`records a loopback address ${mode}`, () => {
      for (const address of ['127.0.0.1', '[::1]']) {
        assert.deepEqual(
          describeRefusals({}, ['curl', `http://${address}:8610/`], {
            ...HOST_RULES,
            isLocal,
          }),
          [],
        );
      }
    });
  }
});

describe('a command that names a dev box', () => {
  it('records it under --local, which posts nothing', () => {
    assert.deepEqual(
      describeRefusals({}, ['ssh', 'bench-box', 'uptime'], {
        ...HOST_RULES,
        isLocal: true,
      }),
      [],
    );
  });

  it('refuses it for a PR recording, saying why', () => {
    assert.deepEqual(
      describeRefusals({}, ['ssh', 'Bench-Box', 'uptime'], HOST_RULES),
      [
        'the command names the dev box bench-box, which a recording reaches only under --local, which uploads and posts nothing.',
      ],
    );
  });
});

describe('finding values that look like credentials', () => {
  it('finds a variable whose name has a secret word, and skips the rest', () => {
    const found = findSecretVariables({
      SHOWCASE_DEMO_TOKEN: MADE_UP_TOKEN,
      AMQP_PASSWORD: 'made-up-password',
      HOME: '/home/someone',
      EMPTY_SECRET: '',
    });
    assert.deepEqual(
      found.map((variable) => variable.name),
      ['SHOWCASE_DEMO_TOKEN', 'AMQP_PASSWORD'],
    );
  });

  it('finds one the command line sets for itself', () => {
    const found = findSecretVariables({}, [
      'env',
      'API_KEY=made-up-key',
      'true',
    ]);
    assert.deepEqual(found, [{ name: 'API_KEY', value: 'made-up-key' }]);
  });

  it('takes assignments only from the words before the command, past env options', () => {
    const found = findSecretVariables({}, [
      'env',
      '-u',
      'HOME',
      'API_KEY=made-up-key',
      'sh',
      '-c',
      'DEMO_TOKEN=made-up-script-value; echo "$DEMO_TOKEN"',
    ]);
    assert.deepEqual(found, [{ name: 'API_KEY', value: 'made-up-key' }]);
  });

  it('refuses a credential set inside a script, where it cannot be masked', () => {
    assert.match(
      describeRefusals({}, [
        'sh',
        '-c',
        'DEMO_TOKEN=made-up-script-value; echo "token is $DEMO_TOKEN"',
      ])[0],
      /DEMO_TOKEN is set inside the command, where its value cannot be masked\. Pass it as env NAME=value/,
    );
  });

  it('lets a script use a credential passed through env before it', () => {
    assert.deepEqual(
      describeRefusals({}, [
        'env',
        `DEMO_TOKEN=${MADE_UP_TOKEN}`,
        'sh',
        '-c',
        'echo "token is $DEMO_TOKEN"; curl --api-key=placeholder localhost',
      ]),
      [],
    );
  });

  it('refuses a credential too short to mask without hiding ordinary text', () => {
    assert.match(
      describeRefusals({ PIN_CODE: '12' }, ['true'])[0],
      /PIN_CODE looks like a credential but is shorter than 4 characters/,
    );
  });
});

describe('masking', () => {
  it('masks a value wherever it is printed, and names its variable', () => {
    const masked = maskSecrets(
      [`token=${MADE_UP_TOKEN}\r\n`],
      [DEMO_TOKEN_VARIABLE],
    );
    assert.deepEqual(masked.texts, [`token=${REDACTED}\r\n`]);
    assert.deepEqual(masked.maskedVariables, ['DEMO_TOKEN']);
    assert.deepEqual(masked.maskedPatterns, []);
  });

  it('masks and names a value split between two chunks of output', () => {
    const masked = maskSecrets(
      [`a ${MADE_UP_TOKEN.slice(0, 6)}`, `${MADE_UP_TOKEN.slice(6)} b`],
      [DEMO_TOKEN_VARIABLE],
    );
    assert.equal(masked.texts.join(''), `a ${REDACTED} b`);
    assert.doesNotMatch(masked.texts.join(''), /demo/);
    assert.deepEqual(masked.maskedVariables, ['DEMO_TOKEN']);
  });

  it('names no variable whose value was never printed', () => {
    const masked = maskSecrets(['nothing secret\r\n'], [DEMO_TOKEN_VARIABLE]);
    assert.deepEqual(masked.maskedVariables, []);
    assert.deepEqual(masked.maskedPatterns, []);
  });

  it('masks and names a bearer token even when no variable holds it', () => {
    const masked = maskSecrets(['Authorization: Bearer abc.def'], []);
    assert.deepEqual(masked.texts, [`Authorization: ${REDACTED}`]);
    assert.deepEqual(masked.maskedPatterns, ['a bearer token or JWT']);
  });

  it('masks and names a JWT split between two chunks', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJkZW1vIn0.c2lnbmF0dXJl';
    const masked = maskSecrets([`jwt ${jwt.slice(0, 10)}`, jwt.slice(10)], []);
    assert.equal(masked.texts.join(''), `jwt ${REDACTED}`);
    assert.deepEqual(masked.maskedPatterns, ['a bearer token or JWT']);
  });

  it('masks the password in a URL and keeps its user and host', () => {
    const masked = maskSecrets(
      ['AMQP_URL=amqp://demo:made-up-pass@localhost:1883\r\n'],
      [],
    );
    assert.deepEqual(masked.texts, [
      `AMQP_URL=amqp://demo:${REDACTED}@localhost:1883\r\n`,
    ]);
    assert.deepEqual(masked.maskedPatterns, ['a password in a URL']);
  });
});

describe('describing what was masked', () => {
  const nothingMasked = { maskedVariables: [], maskedPatterns: [] };

  it('says nothing looked like a credential only when nothing was masked', () => {
    assert.equal(
      describeMasking(nothingMasked),
      'Nothing it printed looked like a credential.',
    );
  });

  it('names a token found without a variable', () => {
    assert.equal(
      describeMasking({
        ...nothingMasked,
        maskedPatterns: ['a bearer token or JWT', 'a password in a URL'],
      }),
      `A bearer token or JWT and a password in a URL in the recording were masked as \`${REDACTED}\`.`,
    );
  });

  it('names the variables first, then the tokens', () => {
    assert.match(
      describeMasking({
        maskedVariables: ['DEMO_TOKEN'],
        maskedPatterns: ['a password in a URL'],
      }),
      /^The value of `DEMO_TOKEN`.*printed\. A password in a URL in the recording was masked/,
    );
  });
});

describe('reading what script(1) recorded', () => {
  it('reads each chunk at its time since the start, and the exit code', () => {
    const recording = recordChunks(
      [
        { delay: 0.01, text: 'one\r\n' },
        { delay: 0.5, text: 'two\r\n' },
      ],
      3,
    );
    assert.deepEqual(
      recording.events.map((event) => [event.seconds, event.text]),
      [
        [0.01, 'one\r\n'],
        [0.51, 'two\r\n'],
      ],
    );
    assert.equal(recording.exitCode, 3);
  });

  it('keeps a character whose bytes are split between chunks whole', () => {
    const { timingLog, ioLog } = buildScriptLogs([
      { delay: 0, text: '°C\r\n' },
    ]);
    const splitTiming = timingLog.replace(
      'O 0.000000 5',
      'O 0.000000 1\nO 0.000000 4',
    );
    const recording = readScriptRecording(splitTiming, ioLog);
    assert.equal(
      recording.events.map((event) => event.text).join(''),
      '°C\r\n',
    );
  });
});

describe('shortening pauses', () => {
  it(`cuts a pause longer than ${PAUSE_SECONDS_AT_MOST} s to ${PAUSE_SECONDS_AT_MOST} s and keeps the rest`, () => {
    const shortened = shortenPauses([
      { seconds: 0.5, type: 'o', text: 'a' },
      { seconds: 30.5, type: 'o', text: 'b' },
      { seconds: 31, type: 'o', text: 'c' },
    ]);
    assert.deepEqual(
      shortened.map((event) => event.seconds),
      [0.5, 0.5 + PAUSE_SECONDS_AT_MOST, 1 + PAUSE_SECONDS_AT_MOST],
    );
  });
});

describe('a recorded session', () => {
  const session = buildSession({
    id: 'credentials-masked',
    commandWords: ['printenv', 'SHOWCASE_DEMO_TOKEN'],
    recording: recordChunks([{ delay: 0.02, text: `${MADE_UP_TOKEN}\r\n` }]),
    environment: { SHOWCASE_DEMO_TOKEN: MADE_UP_TOKEN, HOME: '/home/someone' },
    startedAt: '2026-12-08T00:00:00Z',
  });

  it('opens with the command at a prompt, then what it printed', () => {
    assert.ok(
      session.events[0].text.endsWith(
        '$\u001b[0m printenv SHOWCASE_DEMO_TOKEN\r\n',
      ),
    );
    assert.equal(session.events[1].seconds, PROMPT_SECONDS + 0.02);
    assert.equal(
      session.transcript,
      `$ printenv SHOWCASE_DEMO_TOKEN\n${REDACTED}`,
    );
  });

  it('never holds the credential, and names the variable it masked', () => {
    assert.doesNotMatch(JSON.stringify(session), new RegExp(MADE_UP_TOKEN));
    assert.doesNotMatch(renderAsciicast(session), new RegExp(MADE_UP_TOKEN));
    assert.deepEqual(session.maskedVariables, ['SHOWCASE_DEMO_TOKEN']);
  });

  it('masks a credential set on the command line itself', () => {
    const typed = buildSession({
      id: 'typed',
      commandWords: ['env', `API_TOKEN=${MADE_UP_TOKEN}`, 'true'],
      recording: recordChunks([]),
      environment: {},
      startedAt: '2026-12-08T00:00:00Z',
    });
    assert.equal(typed.commandLine, `env API_TOKEN=${REDACTED} true`);
    assert.deepEqual(typed.maskedVariables, ['API_TOKEN']);
  });

  it('masks a multi-line credential printed with the line ends the pty writes', () => {
    const madeUpKey =
      '-----BEGIN MADE-UP KEY-----\nmadeupkeylineone\nmadeupkeylinetwo\n-----END MADE-UP KEY-----';
    const multiLine = buildSession({
      id: 'multi-line',
      commandWords: ['printenv', 'DEMO_PRIVATE_KEY'],
      recording: recordChunks([
        { delay: 0.01, text: `${madeUpKey.replaceAll('\n', '\r\n')}\r\n` },
      ]),
      environment: { DEMO_PRIVATE_KEY: madeUpKey },
      startedAt: '2026-12-08T00:00:00Z',
    });
    assert.doesNotMatch(JSON.stringify(multiLine), /madeupkeyline/);
    assert.doesNotMatch(renderAsciicast(multiLine), /madeupkeyline/);
    assert.deepEqual(multiLine.maskedVariables, ['DEMO_PRIVATE_KEY']);
  });

  it('keeps a script that opens with an assignment whole, naming nothing it did not mask', () => {
    const script =
      'DEMO_TOKEN=made-up-script-value; echo "token is $DEMO_TOKEN"';
    const scripted = buildSession({
      id: 'scripted',
      commandWords: ['sh', '-c', script],
      recording: recordChunks([]),
      environment: {},
      startedAt: '2026-12-08T00:00:00Z',
    });
    assert.equal(scripted.commandLine, formatCommandLine(['sh', '-c', script]));
    assert.deepEqual(scripted.maskedVariables, []);
  });

  it('masks a credential with an apostrophe set on the command line', () => {
    const quoted = buildSession({
      id: 'quoted',
      commandWords: ["FOO_TOKEN=made-up'value", 'printenv', 'FOO_TOKEN'],
      recording: recordChunks([]),
      environment: {},
      startedAt: '2026-12-08T00:00:00Z',
    });
    assert.equal(
      quoted.commandLine,
      `FOO_TOKEN=${REDACTED} printenv FOO_TOKEN`,
    );
    assert.doesNotMatch(JSON.stringify(quoted), /made-up/);
    assert.deepEqual(quoted.maskedVariables, ['FOO_TOKEN']);
  });

  it('names a credential that was printed split across two chunks', () => {
    const split = buildSession({
      id: 'split',
      commandWords: ['printenv', 'DEMO_TOKEN'],
      recording: recordChunks([
        { delay: 0.01, text: MADE_UP_TOKEN.slice(0, 4) },
        { delay: 0.01, text: `${MADE_UP_TOKEN.slice(4)}\r\n` },
      ]),
      environment: { DEMO_TOKEN: MADE_UP_TOKEN },
      startedAt: '2026-12-08T00:00:00Z',
    });
    assert.equal(split.transcript, `$ printenv DEMO_TOKEN\n${REDACTED}`);
    assert.deepEqual(split.maskedVariables, ['DEMO_TOKEN']);
  });

  it('names a bearer token and a URL password it printed', () => {
    const printed = buildSession({
      id: 'tokens',
      commandWords: ['./show-config'],
      recording: recordChunks([
        { delay: 0.01, text: 'Authorization: Bearer abc.def\r\n' },
        { delay: 0.01, text: 'amqp://demo:made-up-pass@localhost\r\n' },
      ]),
      environment: {},
      startedAt: '2026-12-08T00:00:00Z',
    });
    assert.doesNotMatch(JSON.stringify(printed), /abc\.def|made-up-pass/);
    assert.deepEqual(printed.maskedVariables, []);
    assert.deepEqual(printed.maskedPatterns, [
      'a bearer token or JWT',
      'a password in a URL',
    ]);
  });

  it('writes an asciicast v2: a header line, then one event a line', () => {
    const [header, ...events] = renderAsciicast(session).trimEnd().split('\n');
    assert.deepEqual(JSON.parse(header), {
      version: 2,
      width: 100,
      height: 28,
      timestamp: 1796688000,
      title: 'printenv SHOWCASE_DEMO_TOKEN',
      env: { TERM: 'xterm-256color' },
    });
    assert.deepEqual(JSON.parse(events[1]), [
      PROMPT_SECONDS + 0.02,
      'o',
      `${REDACTED}\r\n`,
    ]);
  });

  it('is posted as one Terminal comment marked with its plan id', () => {
    const comment = renderTerminalComment({
      session,
      planItem: {
        id: 'credentials-masked',
        proves: 'A credential never reaches the recording.',
      },
      commit: 'abc1234',
      mediaUrl: MEDIA,
    });
    assert.ok(comment.startsWith(describeTerminalMarker('credentials-masked')));
    assert.match(comment, /^## Terminal: `credentials-masked`$/m);
    assert.match(comment, /A credential never reaches the recording\./);
    assert.match(comment, /```console\n\$ printenv SHOWCASE_DEMO_TOKEN\n```/);
    assert.match(comment, /Recorded at `abc1234`.*exited 0/);
    assert.match(
      comment,
      /The value of `SHOWCASE_DEMO_TOKEN`, which looks like a credential, was masked/,
    );
    assert.match(comment, new RegExp(`<img src="${MEDIA}/terminal.gif"`));
    assert.match(
      comment,
      new RegExp(`\\[Watch in the player\\]\\(${MEDIA}/index.html\\)`),
    );
    assert.match(
      comment,
      new RegExp(`\\[Download the mp4\\]\\(${MEDIA}/terminal.mp4\\)`),
    );
    assert.match(
      comment,
      new RegExp(`\\[terminal.json\\]\\(${MEDIA}/terminal.json\\)`),
    );
  });

  it('fences a transcript that prints backticks with a longer fence', () => {
    const comment = renderTerminalComment({
      session: { ...session, transcript: '```json\n{}\n```' },
      planItem: { proves: 'x' },
      commit: 'abc1234',
      mediaUrl: MEDIA,
    });
    assert.match(comment, /````text\n```json\n\{\}\n```\n````/);
  });

  it('records its manifest item under the plan id', () => {
    const item = buildTerminalManifestItem({
      session,
      commit: 'abc1234',
      capturedAt: '2026-12-08T00:00:01Z',
      mediaUrl: MEDIA,
    });
    assert.equal(item.id, 'credentials-masked');
    assert.equal(item.kind, 'terminal');
    assert.equal(
      item.commentMarker,
      '<!-- showcase-terminal:credentials-masked -->',
    );
    assert.equal(item.command, 'printenv SHOWCASE_DEMO_TOKEN');
    assert.deepEqual(Object.keys(item.files).sort(), [
      'cast',
      'data',
      'gif',
      'mp4',
      'player',
      'poster',
    ]);
  });

  it('gives the player one video, labelled for a terminal', () => {
    const playerData = buildPlayerData({
      session,
      pullRequest: 312,
      commit: 'abc1234',
    });
    assert.equal(playerData.kind, 'terminal');
    assert.equal(playerData.videos[0].file, 'terminal.mp4');
    assert.equal(playerData.videos[0].title, '$ printenv SHOWCASE_DEMO_TOKEN');
  });
});

describe('describing how a session ran', () => {
  it('gives its recorded length, pauses aside', () => {
    assert.equal(
      describeRun({ seconds: 15, exitCode: 0 }),
      'it ran for 15.0 s as recorded and exited 0. A pause longer than 2 s is cut to 2 s.',
    );
  });

  it('names what a timelapse squeezed', () => {
    assert.equal(
      describeRun({
        seconds: 15,
        exitCode: 0,
        marks: {
          captions: [],
          timelapses: [
            { fromMilliseconds: 4000, toMilliseconds: 12000, speed: 4 },
          ],
        },
      }),
      'it ran for 15.0 s as recorded and exited 0. A pause longer than 2 s is cut to 2 s, and a timelapse squeezes 8.0 s of it into 2.0 s, labelled in the video.',
    );
  });

  const BURST_SESSION = {
    seconds: 4,
    exitCode: 0,
    marks: {
      captions: [],
      timelapses: [],
      outputDelays: [{ milliseconds: 995 }, { milliseconds: 4005 }],
    },
    silentVideoSeconds: 12,
  };

  it('says how long output was held back, and how long the video runs', () => {
    assert.equal(
      describeRun(BURST_SESSION),
      'it ran for 4.0 s as recorded and exited 0. A pause longer than 2 s is cut to 2 s, and output printed close together is held back, 5.0 s in all, so each caption can be read. The video runs for 12.0 s, resting on its last frame.',
    );
  });

  it('tells the silent GIF’s length from the spoken video’s', () => {
    assert.match(
      describeRun(BURST_SESSION, 20.4),
      /The GIF runs for 12\.0 s, resting on its last frame, and the video for 20\.4 s, holding each step until its line is said\.$/,
    );
  });
});

describe('quoting the command line', () => {
  it('quotes only the words a shell would split', () => {
    assert.equal(
      formatCommandLine(['node', 'x.mjs', 'two words', "it's"]),
      `node x.mjs 'two words' 'it'\\''s'`,
    );
  });

  it('masks a word before quoting it, keeping the rest of the word quoted', () => {
    const masked = formatMaskedCommandLine(
      ['echo', `two ${MADE_UP_TOKEN}`],
      [DEMO_TOKEN_VARIABLE],
    );
    assert.equal(masked.commandLine, `echo 'two ${REDACTED}'`);
    assert.deepEqual(masked.maskedVariables, ['DEMO_TOKEN']);
  });
});

describe('a command that runs env -S', () => {
  const FORGED_DIGEST_FILE = [
    'env',
    'A=PTAH_TERMINAL_MASKED_VARIABLES',
    'B=_FILE',
    'env',
    '-S',
    '${A}${B}=/path/forged',
    'ptah',
    'typed-session',
    'sign-in.steps',
  ];

  it('refuses it, since the variables it builds are hidden from the check', () => {
    assert.match(
      describeRefusals({}, FORGED_DIGEST_FILE, {
        readStepsFile: () => 'type ls\n',
      }).join(' '),
      /runs env -S, which sets variables the check cannot see/,
    );
  });

  for (const commandWords of [
    ['env', '--split-string=A=1 printenv'],
    ['/usr/bin/env', '-u', 'HOME', '-iS', 'A=1 printenv'],
    ['env', '--split-string', 'A=1 printenv'],
  ]) {
    it(`refuses ${commandWords.join(' ')}`, () => {
      assert.match(describeRefusals({}, commandWords).join(' '), /runs env -S/);
    });
  }

  it('lets env run a command whose own words include -S', () => {
    assert.deepEqual(
      describeRefusals({}, ['env', 'A=1', 'grep', '-S', 'notes']),
      [],
    );
  });
});

describe('masking the digests ptah terminal passes on', () => {
  it('masks a digest of a secret wherever it is printed, as it masks the value', () => {
    const digest = createHash('sha256').update('hunter2x').digest('hex');
    const session = buildSession({
      id: 'printenv',
      commandWords: ['printenv'],
      recording: recordChunks([
        { delay: 0.1, text: 'DEMO_PASSWORD=hunter2x\r\n' },
        { delay: 0.1, text: `DEMO_PASSWORD:${digest}\r\n` },
      ]),
      environment: { DEMO_PASSWORD: 'hunter2x' },
      startedAt: '2026-12-08T00:00:00Z',
    });
    assert.doesNotMatch(JSON.stringify(session), /hunter2x/);
    assert.doesNotMatch(JSON.stringify(session), new RegExp(digest));
    assert.deepEqual(session.maskedVariables, ['DEMO_PASSWORD']);
  });
});

describe('the command line of a typed session', () => {
  it('opens on its own prompt, masking what it typed', () => {
    const typedSession = buildSession({
      id: 'typed-session',
      commandWords: ['ptah', 'typed-session', 'x.steps'],
      recording: recordChunks([
        { delay: 0.5, text: 'deploy@bench-box:~$ ' },
        { delay: 0.1, text: `${MADE_UP_TOKEN}\r\n` },
      ]),
      environment: { SHOWCASE_DEMO_TOKEN: MADE_UP_TOKEN },
      startedAt: '2026-12-08T00:00:00Z',
    });
    assert.equal(typedSession.events[0].seconds, 0.5);
    assert.equal(typedSession.transcript, `deploy@bench-box:~$ ${REDACTED}`);
  });

  for (const commandWords of [
    ['ptah', 'typed-session', 'install.steps'],
    ['bin/ptah', 'typed-session', 'install.steps'],
    ['node', 'tools/showcase/typed-session.mjs', 'install.steps'],
  ]) {
    it(`finds the steps file in ${commandWords.join(' ')}`, () => {
      assert.equal(findTypedSession(commandWords).stepsFile, 'install.steps');
    });
  }

  it('finds no typed session in an ordinary command', () => {
    assert.equal(findTypedSession(['node', 'app/list-notes.mjs']), null);
  });
});

describe('the host rule for a typed session', () => {
  const TYPED_COMMAND = ['ptah', 'typed-session', 'install.steps'];

  function describeTypedRefusals(
    steps,
    { isLocal = true, environment = {} } = {},
  ) {
    return describeRefusals(environment, TYPED_COMMAND, {
      ...HOST_RULES,
      isLocal,
      readStepsFile: () => steps,
    });
  }

  it('records a session on a dev box under --local', () => {
    assert.deepEqual(
      describeTypedRefusals('host bench-box\ntype hostname\n'),
      [],
    );
  });

  it('refuses a dev box without --local', () => {
    assert.deepEqual(
      describeTypedRefusals('host bench-box\n', { isLocal: false }),
      [
        'the typed session opens on bench-box, a dev box, so it records only under --local, which uploads and posts nothing.',
      ],
    );
  });

  for (const host of REFUSED_HOSTS) {
    it(`refuses a session on ${host}, a refused host, even under --local`, () => {
      assert.deepEqual(describeTypedRefusals(`host ${host}\n`), [
        `the typed session opens on ${host}, which terminal.refusedHosts refuses for every recording.`,
      ]);
    });
  }

  it('refuses a host the adapter does not list as a dev box, naming the ones it does', () => {
    assert.deepEqual(describeTypedRefusals('host other-box\n'), [
      'the typed session opens on other-box, which is not a dev box the adapter lists in demos.devBoxes: bench-box.',
    ]);
  });

  it('refuses every host when the adapter lists no dev box', () => {
    assert.deepEqual(
      describeRefusals({}, TYPED_COMMAND, {
        isLocal: true,
        readStepsFile: () => 'host bench-box\n',
      }),
      [
        'the typed session opens on bench-box, which is not a dev box the adapter lists in demos.devBoxes, which lists none.',
      ],
    );
  });

  for (const isLocal of [false, true]) {
    const mode = isLocal ? 'under --local' : 'for a PR recording';

    for (const host of [
      '10.0.0.50',
      '10.50',
      '167772210',
      'fe80::1%eth0',
      '[fe80::1]',
      '::ffff:10.0.0.50',
      'deploy@10.0.0.50',
    ]) {
      it(`refuses a session on ${host} ${mode}, saying it could be any box`, () => {
        assert.deepEqual(describeTypedRefusals(`host ${host}\n`, { isLocal }), [
          `the typed session opens on ${host}, and a box given by number could be any box. Give a dev box by name: bench-box.`,
        ]);
      });
    }

    it(`refuses a session that types an address ${mode}`, () => {
      assert.deepEqual(
        describeTypedRefusals('type ssh 10.0.0.50\n', { isLocal }),
        [
          'the typed session types 10.0.0.50, and a box given by number could be any box. A session stays on its own host. If it is no host, such as a version, put the command in a script and run that.',
        ],
      );
    });

    it(`records a session that types a loopback address ${mode}`, () => {
      assert.deepEqual(
        describeTypedRefusals('type curl http://127.0.0.1:8610/\n', {
          isLocal,
        }),
        [],
      );
    });
  }

  it('refuses a typed secret that gives a host by number, without showing it', () => {
    const [refusal] = describeRefusals(
      { DEMO_PASSWORD: '10.0.0.50' },
      TYPED_COMMAND,
      { ...HOST_RULES, readStepsFile: () => 'type-secret DEMO_PASSWORD\n' },
    );
    assert.match(
      refusal,
      /DEMO_PASSWORD, whose value gives a host by number, and a box given by number could be any box/,
    );
    assert.doesNotMatch(refusal, /10\.0\.0\.50/);
  });

  it('refuses a loopback address as a host, saying a local session needs no host line', () => {
    for (const host of ['127.0.0.1', '::1']) {
      assert.deepEqual(describeTypedRefusals(`host ${host}\n`), [
        `the typed session opens on ${host}, a loopback address. A session on this machine needs no host line: leave it out for a local shell.`,
      ]);
    }
  });

  it('refuses a loopback host, saying a local session needs no host line', () => {
    assert.deepEqual(describeTypedRefusals('host localhost\n'), [
      'the typed session opens on localhost, a loopback name, which a terminal recording never counts as a dev box. A session on this machine needs no host line: leave it out for a local shell.',
    ]);
  });

  it('refuses typing the name of another host', () => {
    assert.match(
      describeTypedRefusals('host bench-box\ntype ssh host-one\n').join(' '),
      /types the host host-one. A session stays on its own host/,
    );
  });

  it('refuses a local session that types its way to a dev box', () => {
    assert.match(
      describeTypedRefusals('type ssh bench-box\n', { isLocal: false }).join(
        ' ',
      ),
      /types the host bench-box/,
    );
  });

  it('records a local session anywhere', () => {
    assert.deepEqual(
      describeTypedRefusals('type ls\n', { isLocal: false }),
      [],
    );
  });

  it('lets the steps file be named after the host it opens on', () => {
    assert.deepEqual(
      describeRefusals(
        {},
        ['ptah', 'typed-session', 'bench-box-install.steps'],
        {
          ...HOST_RULES,
          isLocal: true,
          readStepsFile: () => 'host bench-box\n',
        },
      ),
      [],
    );
  });

  it('refuses a credential typed in clear', () => {
    assert.match(
      describeTypedRefusals('type export DEMO_PASSWORD=made-up\n').join(' '),
      /types a value for DEMO_PASSWORD, where it cannot be masked/,
    );
  });

  it('refuses a typed secret whose name would not be masked', () => {
    assert.match(
      describeTypedRefusals('type-secret GREETING\n', {
        environment: { GREETING: 'hello there' },
      }).join(' '),
      /GREETING, which does not look like a credential/,
    );
  });

  it('refuses a typed secret that is not set', () => {
    assert.match(
      describeTypedRefusals('type-secret DEMO_PASSWORD\n').join(' '),
      /DEMO_PASSWORD, which is not set/,
    );
  });

  it('records a typed secret given as env NAME=value before the command', () => {
    assert.deepEqual(
      describeRefusals(
        {},
        ['env', 'DEMO_PASSWORD=made-up-password', ...TYPED_COMMAND],
        {
          ...HOST_RULES,
          isLocal: true,
          readStepsFile: () => 'type-secret DEMO_PASSWORD\n',
        },
      ),
      [],
    );
  });

  it('records a typed secret that will be masked', () => {
    assert.deepEqual(
      describeTypedRefusals('type-secret DEMO_PASSWORD\n', {
        environment: { DEMO_PASSWORD: 'made-up-password' },
      }),
      [],
    );
  });

  it('refuses a typed secret whose value names a host', () => {
    assert.match(
      describeTypedRefusals('type-secret DEMO_PASSWORD\n', {
        environment: { DEMO_PASSWORD: 'ssh-to-host-two' },
      }).join(' '),
      /DEMO_PASSWORD, whose value names the host host-two/,
    );
  });

  it('refuses a steps file it cannot read, naming it', () => {
    assert.deepEqual(
      describeRefusals({}, TYPED_COMMAND, {
        readStepsFile: () => {
          throw Object.assign(new Error('gone'), { code: 'ENOENT' });
        },
      }),
      ['cannot read the steps file install.steps (ENOENT).'],
    );
  });

  it('refuses a command that sets where the recording goes', () => {
    assert.match(
      describeRefusals(
        {},
        ['env', 'PTAH_TERMINAL_RECORDING=local', ...TYPED_COMMAND],
        { ...HOST_RULES, readStepsFile: () => 'host bench-box\n' },
      ).join(' '),
      /sets PTAH_TERMINAL_RECORDING, which only ptah terminal sets/,
    );
    assert.match(
      describeRefusals({}, [
        'env',
        'PTAH_TERMINAL_MASKED_VARIABLES_FILE=/tmp/masked',
        'true',
      ]).join(' '),
      /sets PTAH_TERMINAL_MASKED_VARIABLES_FILE, which only ptah terminal sets/,
    );
  });

  it('refuses a typed session that names no steps file', () => {
    assert.deepEqual(describeRefusals({}, ['ptah', 'typed-session']), [
      'the typed session names no steps file.',
    ]);
  });
});

describe("checking a command against the fixture's adapter", () => {
  const SESSION_SCRIPT = fileURLToPath(
    new URL('./terminal-session.mjs', import.meta.url),
  );
  const FIXTURE_ROOT = fileURLToPath(new URL('../../fixture', import.meta.url));
  const PTAH = fileURLToPath(new URL('../../bin/ptah', import.meta.url));

  function checkInFixture(commandWords) {
    return spawnSync('node', [SESSION_SCRIPT, 'check', '--', ...commandWords], {
      encoding: 'utf8',
      env: { ...process.env, PTAH_PROJECT_ROOT: FIXTURE_ROOT },
    });
  }

  it('records a PR session against the local stack, though localhost is a dev box for demos', () => {
    const check = checkInFixture([
      'curl',
      '-s',
      'http://localhost:3000/health',
    ]);
    assert.equal(check.status, 0, check.stderr);
  });

  it("refuses a PR session that names the fixture's remote dev box", () => {
    const check = checkInFixture(['ssh', 'bench-box', 'uptime']);
    assert.equal(check.status, 1);
    assert.match(check.stderr, /names the dev box bench-box/);
  });

  for (const [mode, modeArguments] of [
    ['under --local', ['--local']],
    ['for a PR', ['1']],
  ]) {
    it(`stops ptah terminal ${mode} before it runs a command that gives a host by number`, () => {
      const run = spawnSync(
        PTAH,
        [
          'terminal',
          ...modeArguments,
          'by-number',
          '--',
          'ssh',
          '10.0.0.50',
          'true',
        ],
        {
          encoding: 'utf8',
          env: { ...process.env, PTAH_PROJECT_ROOT: FIXTURE_ROOT },
        },
      );
      assert.equal(run.status, 1);
      assert.equal(run.stdout, '');
      assert.match(
        run.stderr,
        /refusing to record: the command gives 10\.0\.0\.50, and a box given by number could be any box/,
      );
    });
  }
});
