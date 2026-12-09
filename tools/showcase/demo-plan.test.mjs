import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  listChapterStarts,
  listNarratedChapters,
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

function plan({ clipSeconds = [[7.03], [4, 12.5]], narrationClips } = {}) {
  return planDemo({
    demo: DEMO,
    name: 'getting-started',
    clipVideos: CLIP_VIDEOS,
    clipSeconds,
    narrationClips,
    footer: FOOTER,
  });
}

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
    assert.deepEqual(listNarratedChapters(DEMO), {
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
