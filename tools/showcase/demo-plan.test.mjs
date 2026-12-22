import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  holdForSpokenCaptions,
  listChapterStarts,
  listDemoNarrationPlacements,
  listSpokenParts,
  planDemo,
} from './demo-plan.mjs';
import { cardSeconds, listNarrationPlacements } from './reel-plan.mjs';

const DEMO = {
  title: 'Getting started',
  chapters: [
    {
      card: 'List the notes',
      narration: 'One command lists every note.',
      clips: ['terminal/notes-listed'],
    },
    {
      card: 'Tour the app',
      clips: [
        'walkthrough-player/notes-tour.mp4',
        'walkthrough-player/choosing-options.mp4',
      ],
    },
  ],
};
const CLIP_VIDEOS = [
  ['/local/terminal/notes-listed/terminal.mp4'],
  [
    '/local/walkthrough-player/notes-tour.mp4',
    '/local/walkthrough-player/choosing-options.mp4',
  ],
];
const FOOTER = {
  project: 'notes-app',
  source: 'notes-app at b52ac50',
  commit: 'b52ac50',
};

function plan({
  clipSeconds = [[7.03], [4, 12.5]],
  clipCaptions,
  narrationClips,
} = {}) {
  return planDemo({
    demo: DEMO,
    name: 'getting-started',
    clipVideos: CLIP_VIDEOS,
    clipSeconds,
    clipCaptions,
    narrationClips,
    footer: FOOTER,
  });
}

const TOUR_CAPTIONS = [
  { fromSeconds: 1, toSeconds: 3.5, text: 'The notes are one click away.' },
  { fromSeconds: 4, toSeconds: 7, text: 'Each note shows when it is due.' },
];

describe('the order of a demo’s parts', () => {
  it('opens on the title card, then puts each chapter’s card before its clips, in the file’s order', () => {
    assert.deepEqual(
      plan().segments.map((segment) => [segment.kind, segment.id]),
      [
        ['card', 'title'],
        ['card', 'chapter-1'],
        ['clip', 'chapter-1-clip-1'],
        ['card', 'chapter-2'],
        ['clip', 'chapter-2-clip-1'],
        ['clip', 'chapter-2-clip-2'],
      ],
    );
  });

  it('shows the title on the title card, and each chapter’s card with its place among the chapters', () => {
    const [title, firstChapter] = plan().segments;
    assert.equal(title.card.layout, 'title');
    assert.equal(title.card.heading, 'Getting started');
    assert.equal(title.card.eyebrow, 'notes-app');
    assert.equal(firstChapter.card.heading, 'List the notes');
    assert.equal(firstChapter.card.eyebrow, 'Chapter 1 of 2');
    assert.equal(firstChapter.card.footer.source, 'notes-app at b52ac50');
  });

  it('keeps each clip’s recorded pace and holds each card long enough to read', () => {
    const segments = plan().segments;
    assert.equal(segments[0].seconds, cardSeconds(2));
    assert.deepEqual(
      segments
        .filter((segment) => segment.kind === 'clip')
        .map((segment) => [segment.seconds, segment.clip.recordedSeconds]),
      [
        [7.1, 7.03],
        [4, 4],
        [12.5, 12.5],
      ],
    );
  });

  it('starts each part where the one before it ends, and jumps to each chapter’s card', () => {
    const demoPlan = plan();
    demoPlan.segments.slice(1).forEach((segment, index) => {
      const before = demoPlan.segments[index];
      assert.equal(
        segment.startsAt,
        Math.round((before.startsAt + before.seconds) * 10) / 10,
      );
    });
    assert.deepEqual(listChapterStarts(demoPlan), [
      { title: 'List the notes', seconds: demoPlan.segments[1].startsAt },
      { title: 'Tour the app', seconds: demoPlan.segments[3].startsAt },
    ]);
  });
});

describe('a demo’s narration', () => {
  it('voices only the chapters that have narration, as scenes the deck’s voicing reads', () => {
    assert.deepEqual(listSpokenParts(DEMO), {
      scenes: [
        { id: 'chapter-1', narration: 'One command lists every note.' },
        { id: 'chapter-2', narration: '' },
      ],
    });
  });

  it('starts a chapter’s narration on its card, after the fade in', () => {
    const demoPlan = plan({
      narrationClips: { 'chapter-1': { file: '/n/one.mp3', seconds: 3 } },
    });
    assert.deepEqual(listNarrationPlacements(demoPlan), [
      {
        file: '/n/one.mp3',
        startsAt: Math.round((demoPlan.segments[1].startsAt + 0.4) * 10) / 10,
      },
    ]);
  });

  it('holds the chapter’s last clip on its final frame when the narration outlasts the chapter', () => {
    const demoPlan = plan({
      clipSeconds: [[2], [4, 12.5]],
      narrationClips: { 'chapter-1': { file: '/n/one.mp3', seconds: 20 } },
    });
    const [, card, clip] = demoPlan.segments;
    assert.equal(
      Math.round((card.seconds + clip.seconds) * 10) / 10,
      0.4 + 20 + 1,
    );
    assert.equal(clip.clip.recordedSeconds, 2);
  });
});

describe('a demo’s spoken captions', () => {
  function voice(seconds) {
    return { file: `/n/${seconds}.mp3`, seconds };
  }

  it('voices each caption of a clip, after its chapter’s narration', () => {
    assert.deepEqual(listSpokenParts(DEMO, [[[]], [TOUR_CAPTIONS, []]]), {
      scenes: [
        { id: 'chapter-1', narration: 'One command lists every note.' },
        { id: 'chapter-2', narration: '' },
        {
          id: 'chapter-2-clip-1-caption-1',
          narration: 'The notes are one click away.',
        },
        {
          id: 'chapter-2-clip-1-caption-2',
          narration: 'Each note shows when it is due.',
        },
      ],
    });
  });

  it('starts each caption’s speech at its cue, holding nothing when it fits before the next', () => {
    const { holds, spokenCaptions } = holdForSpokenCaptions(
      [
        { ...TOUR_CAPTIONS[0], voice: voice(2) },
        { ...TOUR_CAPTIONS[1], voice: voice(2) },
      ],
      12,
    );
    assert.deepEqual(holds, []);
    assert.deepEqual(
      spokenCaptions.map((spoken) => spoken.startsAt),
      [1.4, 4.4],
    );
  });

  it('holds a frame while the caption is still shown when its speech outlasts the gap, and starts the next caption that much later', () => {
    const { holds, spokenCaptions } = holdForSpokenCaptions(
      [
        { ...TOUR_CAPTIONS[0], voice: voice(4) },
        { ...TOUR_CAPTIONS[1], voice: voice(2) },
      ],
      12,
    );
    assert.deepEqual(holds, [{ atSeconds: 3.3, seconds: 1.9 }]);
    assert.deepEqual(
      spokenCaptions.map((spoken) => [spoken.startsAt, spoken.holdSeconds]),
      [
        [1.4, 1.9],
        [6.3, 0],
      ],
    );
    const firstEnds = spokenCaptions[0].startsAt + 4;
    assert.ok(firstEnds < spokenCaptions[1].startsAt);
  });

  it('holds the clip’s end when the last caption’s speech outlasts it', () => {
    const { holds } = holdForSpokenCaptions(
      [{ ...TOUR_CAPTIONS[1], voice: voice(6) }],
      8,
    );
    assert.deepEqual(holds, [{ atSeconds: 6.8, seconds: 3.4 }]);
  });

  it('holds until the speech ends while its caption is still shown, when the caption comes down well before the next cue', () => {
    const { holds, spokenCaptions } = holdForSpokenCaptions(
      [
        {
          fromSeconds: 2.5,
          toSeconds: 11.5,
          text: 'A long first line.',
          voice: voice(12),
        },
        {
          fromSeconds: 15,
          toSeconds: 21,
          text: 'A short second line.',
          voice: voice(2),
        },
      ],
      61,
    );
    assert.deepEqual(holds, [{ atSeconds: 11.3, seconds: 3.4 }]);
    const firstEndsAt = spokenCaptions[0].startsAt + 12;
    assert.ok(firstEndsAt <= 11.5 + holds[0].seconds);
  });

  it('holds on a frame showing the caption when the next cue starts with it', () => {
    const { holds } = holdForSpokenCaptions(
      [
        { fromSeconds: 1, toSeconds: 2, text: 'First.', voice: voice(3) },
        { fromSeconds: 1, toSeconds: 2, text: 'Second.', voice: voice(1) },
      ],
      6,
    );
    assert.equal(holds[0].atSeconds, 1.1);
  });

  it('makes one longer hold of two on the same frame, so neither is lost', () => {
    const { holds } = holdForSpokenCaptions(
      [
        { fromSeconds: 5, toSeconds: 6, text: 'First.', voice: voice(1) },
        { fromSeconds: 5, toSeconds: 6, text: 'Second.', voice: voice(1) },
      ],
      4,
    );
    assert.deepEqual(holds, [{ atSeconds: 4, seconds: 5.8 }]);
  });

  it('lengthens a clip by its holds, and keeps a caption Polly could not voice silent', () => {
    const demoPlan = plan({
      clipCaptions: [[[]], [TOUR_CAPTIONS, []]],
      narrationClips: { 'chapter-2-clip-1-caption-1': voice(4) },
    });
    const tour = demoPlan.segments.find(
      (segment) => segment.id === 'chapter-2-clip-1',
    );
    assert.equal(tour.seconds, 4 + 1.9);
    assert.deepEqual(tour.clip.holds, [{ atSeconds: 3.3, seconds: 1.9 }]);
    assert.equal(tour.spokenCaptions.length, 1);
  });

  it('holds the card until the chapter’s narration ends, so it never runs over a spoken caption', () => {
    const demoPlan = plan({
      clipCaptions: [[[]], [TOUR_CAPTIONS, []]],
      narrationClips: {
        'chapter-2': voice(9),
        'chapter-2-clip-1-caption-1': voice(2),
      },
    });
    const card = demoPlan.segments.find(
      (segment) => segment.id === 'chapter-2',
    );
    assert.equal(card.seconds, 0.4 + 9 + 1);
    const placements = listDemoNarrationPlacements(demoPlan);
    assert.deepEqual(
      placements.map((placement) => placement.file),
      ['/n/9.mp3', '/n/2.mp3'],
    );
    assert.equal(
      placements[1].startsAt,
      Math.round((card.startsAt + card.seconds + 1.4) * 10) / 10,
    );
  });

  it('leaves a chapter with no spoken captions as it was', () => {
    assert.deepEqual(
      plan({ clipCaptions: [[[]], [[], []]] }).segments,
      plan().segments,
    );
  });
});
