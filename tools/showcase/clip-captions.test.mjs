import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  findCaptionsFile,
  parseCaptionsVtt,
  readClipCaptions,
  readVttSeconds,
} from './clip-captions.mjs';

const CAPTIONS_VTT = `WEBVTT

1
00:00:02.536 --> 00:00:11.503
The notes list opens on today’s notes.

2
00:01:14.963 --> 00:01:21.113
Added. It joins the end
of the list.
`;

describe('reading a clip’s captions', () => {
  it('reads each cue’s times and words, joining a cue’s lines', () => {
    assert.deepEqual(parseCaptionsVtt(CAPTIONS_VTT), [
      {
        fromSeconds: 2.536,
        toSeconds: 11.503,
        text: 'The notes list opens on today’s notes.',
      },
      {
        fromSeconds: 74.963,
        toSeconds: 81.113,
        text: 'Added. It joins the end of the list.',
      },
    ]);
  });

  it('reads a timestamp with or without its hours', () => {
    assert.equal(readVttSeconds('01:02:03.500'), 3723.5);
    assert.equal(readVttSeconds('02:03.250'), 123.25);
  });

  it('skips a cue with no words, and reads Windows line endings', () => {
    assert.deepEqual(
      parseCaptionsVtt(
        'WEBVTT\r\n\r\n00:01.000 --> 00:02.000\r\n\r\n00:03.000 --> 00:04.000\r\nSaid.\r\n',
      ),
      [{ fromSeconds: 3, toSeconds: 4, text: 'Said.' }],
    );
  });
});

describe('the words of a cue', () => {
  it('speaks a cue’s words without its markup', () => {
    assert.deepEqual(
      parseCaptionsVtt(
        'WEBVTT\n\n00:01.000 --> 00:02.000\n<v Guide>Notes <b>&amp;</b> lists&nbsp;stay.</v>\n',
      ).map((cue) => cue.text),
      ['Notes & lists stay.'],
    );
  });
});

describe('finding a clip’s captions file', () => {
  let folder;
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'clip-captions-'));
  });
  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  it('finds captions named after the video, as the walkthrough player keeps them', () => {
    writeFileSync(join(folder, 'notes-tour.captions.vtt'), CAPTIONS_VTT);
    assert.equal(
      findCaptionsFile(join(folder, 'notes-tour.mp4')),
      join(folder, 'notes-tour.captions.vtt'),
    );
  });

  it('finds a recording folder’s captions for the video its walkthrough.json names, and not for the realtime one', () => {
    writeFileSync(join(folder, 'captions.vtt'), CAPTIONS_VTT);
    writeFileSync(
      join(folder, 'walkthrough.json'),
      JSON.stringify({ name: 'add-a-note' }),
    );
    assert.equal(
      findCaptionsFile(join(folder, 'add-a-note.mp4')),
      join(folder, 'captions.vtt'),
    );
    assert.equal(
      findCaptionsFile(join(folder, 'add-a-note.realtime.mp4')),
      null,
    );
  });

  it('names a recording folder’s walkthrough.json when it is not JSON', () => {
    writeFileSync(join(folder, 'captions.vtt'), CAPTIONS_VTT);
    writeFileSync(join(folder, 'walkthrough.json'), '{ unfinished');
    assert.throws(
      () => findCaptionsFile(join(folder, 'add-a-note.mp4')),
      /cannot read .*walkthrough\.json as JSON/,
    );
  });

  it('finds no captions for a terminal clip recorded without say steps', () => {
    writeFileSync(join(folder, 'terminal.json'), '{}');
    assert.equal(findCaptionsFile(join(folder, 'terminal.mp4')), null);
    assert.deepEqual(readClipCaptions(join(folder, 'terminal.mp4')), []);
  });

  it('finds a terminal recording’s captions beside its terminal.mp4', () => {
    writeFileSync(join(folder, 'terminal.json'), '{}');
    writeFileSync(join(folder, 'captions.vtt'), CAPTIONS_VTT);
    assert.equal(
      findCaptionsFile(join(folder, 'terminal.mp4')),
      join(folder, 'captions.vtt'),
    );
    assert.equal(readClipCaptions(join(folder, 'terminal.mp4')).length, 2);
  });

  it('finds no folder captions for a video that is neither a walkthrough’s nor a terminal’s', () => {
    writeFileSync(join(folder, 'captions.vtt'), CAPTIONS_VTT);
    assert.equal(findCaptionsFile(join(folder, 'terminal.mp4')), null);
  });
});
