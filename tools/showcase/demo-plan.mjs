// The order and length of a demo's parts: its title card, then each chapter's card followed by its clips at their recorded pace.

import { countCardWords } from './reel-cards.mjs';
import {
  cardSeconds,
  narratedPartSeconds,
  roundUpToTenth,
} from './reel-plan.mjs';

export const TITLE_SEGMENT_ID = 'title';

export function nameChapter(chapterIndex) {
  return `chapter-${chapterIndex + 1}`;
}

// The narration's scenes, in the shape the deck's voicing reads, so a demo is voiced and cached as a deck is.
export function listNarratedChapters(demo) {
  return {
    scenes: demo.chapters.map((chapter, chapterIndex) => ({
      id: nameChapter(chapterIndex),
      narration: chapter.narration ?? '',
    })),
  };
}

export function describeDemoTitleCard(demo, footer) {
  return {
    layout: 'title',
    eyebrow: footer.project,
    heading: demo.title,
    details: [],
    table: null,
    areDetailsOptional: false,
    footer: { source: footer.source, staleNote: null },
  };
}

export function describeChapterCard(demo, chapterIndex, footer) {
  return {
    layout: 'chapter',
    eyebrow: `Chapter ${chapterIndex + 1} of ${demo.chapters.length}`,
    heading: demo.chapters[chapterIndex].card,
    details: [],
    table: null,
    areDetailsOptional: false,
    footer: { source: footer.source, staleNote: null },
  };
}

// clipSeconds holds each chapter's clips' recorded lengths; narrationClips maps a chapter's id to its voiced clip's file and length.
export function planDemo({
  demo,
  name,
  clipVideos,
  clipSeconds,
  narrationClips = {},
  footer,
}) {
  const parts = [
    buildCardPart(TITLE_SEGMENT_ID, describeDemoTitleCard(demo, footer)),
    ...demo.chapters.flatMap((chapter, chapterIndex) =>
      planChapter({
        id: nameChapter(chapterIndex),
        card: describeChapterCard(demo, chapterIndex, footer),
        videos: clipVideos[chapterIndex],
        recordedSeconds: clipSeconds[chapterIndex],
        narrationClip: narrationClips[nameChapter(chapterIndex)],
      }),
    ),
  ];
  const segments = placeInOrder(parts);
  return {
    name,
    title: demo.title,
    commit: footer.commit,
    segments,
    totalSeconds: roundUpToTenth(
      segments.reduce((sum, segment) => sum + segment.seconds, 0),
    ),
  };
}

function buildCardPart(id, card) {
  return {
    id,
    title: card.heading,
    kind: 'card',
    card,
    seconds: cardSeconds(countCardWords(card, true)),
  };
}

// The narration starts on the chapter's card and runs on over its clips; the last clip's final frame holds if the narration outlasts them.
function planChapter({ id, card, videos, recordedSeconds, narrationClip }) {
  const cardSegment = {
    ...buildCardPart(id, card),
    ...(narrationClip
      ? {
          narration: {
            file: narrationClip.file,
            seconds: narrationClip.seconds,
          },
        }
      : {}),
  };
  const clipSegments = videos.map((video, clipIndex) => ({
    id: `${id}-clip-${clipIndex + 1}`,
    title: card.heading,
    kind: 'clip',
    clip: { video, recordedSeconds: recordedSeconds[clipIndex] },
    seconds: roundUpToTenth(recordedSeconds[clipIndex]),
  }));
  const chapterSeconds = [cardSegment, ...clipSegments].reduce(
    (sum, segment) => sum + segment.seconds,
    0,
  );
  const narrationSeconds = narrationClip
    ? narratedPartSeconds(narrationClip.seconds)
    : 0;
  const lastClip = clipSegments.at(-1);
  if (narrationSeconds > chapterSeconds) {
    lastClip.seconds = roundUpToTenth(
      lastClip.seconds + narrationSeconds - chapterSeconds,
    );
  }
  return [cardSegment, ...clipSegments];
}

function placeInOrder(parts) {
  let startsAt = 0;
  return parts.map((part) => {
    const placed = { ...part, startsAt: roundUpToTenth(startsAt) };
    startsAt += part.seconds;
    return placed;
  });
}

export function listChapterStarts(plan) {
  return plan.segments
    .filter(
      (segment) => segment.kind === 'card' && segment.id !== TITLE_SEGMENT_ID,
    )
    .map((segment) => ({ title: segment.title, seconds: segment.startsAt }));
}
