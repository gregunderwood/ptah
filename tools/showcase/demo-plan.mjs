// The order and length of a demo's parts: its title card, then each chapter's card followed by its clips at their recorded pace, held where a spoken caption needs longer.

import { countCardWords } from './reel-cards.mjs';
import {
  NARRATION_LEAD_SECONDS,
  cardSeconds,
  listNarrationPlacements,
  narratedPartSeconds,
  roundUpToTenth,
} from './reel-plan.mjs';

export const TITLE_SEGMENT_ID = 'title';
export const CAPTION_LEAD_SECONDS = NARRATION_LEAD_SECONDS;
export const CAPTION_PAUSE_SECONDS = 0.5;
// Held a moment before the caption is taken down, so the frozen frame still shows the words being spoken.
export const HOLD_BEFORE_CAPTION_ENDS_SECONDS = 0.2;
const SHORTEST_PLAYED_SECONDS = 0.1;

export function nameChapter(chapterIndex) {
  return `chapter-${chapterIndex + 1}`;
}

export function nameClip(chapterIndex, clipIndex) {
  return `${nameChapter(chapterIndex)}-clip-${clipIndex + 1}`;
}

export function nameCaption(chapterIndex, clipIndex, captionIndex) {
  return `${nameClip(chapterIndex, clipIndex)}-caption-${captionIndex + 1}`;
}

// Every line a demo speaks, chapters and captions alike, in the shape the deck's voicing reads, so a demo is voiced and cached as a deck is.
// clipCaptions holds, for each chapter's clips, the captions to speak: none for a clip that has none or keeps them silent.
export function listSpokenParts(demo, clipCaptions = []) {
  return {
    scenes: demo.chapters.flatMap((chapter, chapterIndex) => [
      { id: nameChapter(chapterIndex), narration: chapter.narration ?? '' },
      ...(clipCaptions[chapterIndex] ?? []).flatMap((captions, clipIndex) =>
        captions.map((caption, captionIndex) => ({
          id: nameCaption(chapterIndex, clipIndex, captionIndex),
          narration: caption.text,
        })),
      ),
    ]),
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

// clipSeconds holds each chapter's clips' recorded lengths; narrationClips maps a chapter's or caption's id to its voiced clip's file and length.
export function planDemo({
  demo,
  name,
  clipVideos,
  clipSeconds,
  clipCaptions = [],
  narrationClips = {},
  footer,
}) {
  const parts = [
    buildCardPart(TITLE_SEGMENT_ID, describeDemoTitleCard(demo, footer)),
    ...demo.chapters.flatMap((chapter, chapterIndex) =>
      planChapter({
        chapterIndex,
        card: describeChapterCard(demo, chapterIndex, footer),
        clips: clipVideos[chapterIndex].map((video, clipIndex) => ({
          id: nameClip(chapterIndex, clipIndex),
          video,
          recordedSeconds: clipSeconds[chapterIndex][clipIndex],
          voicedCaptions: listVoicedCaptions({
            captions: clipCaptions[chapterIndex]?.[clipIndex] ?? [],
            narrationClips,
            nameOne: (captionIndex) =>
              nameCaption(chapterIndex, clipIndex, captionIndex),
          }),
        })),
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

// A caption Polly could not voice stays silent and needs no time of its own.
function listVoicedCaptions({ captions, narrationClips, nameOne }) {
  return captions
    .map((caption, captionIndex) => ({
      ...caption,
      voice: narrationClips[nameOne(captionIndex)],
    }))
    .filter((caption) => caption.voice);
}

// The narration starts on the chapter's card and runs on over its clips, holding their last frame if it outlasts them, unless a clip speaks its captions: then the card holds until the narration ends.
function planChapter({ chapterIndex, card, clips, narrationClip }) {
  const cardPart = buildCardPart(nameChapter(chapterIndex), card);
  const narrationSeconds = narrationClip
    ? narratedPartSeconds(narrationClip.seconds)
    : 0;
  const hasSpokenCaptions = clips.some(
    (clip) => clip.voicedCaptions.length > 0,
  );
  const cardSegment = {
    ...cardPart,
    ...(hasSpokenCaptions
      ? { seconds: Math.max(cardPart.seconds, narrationSeconds) }
      : {}),
    ...(narrationClip
      ? {
          narration: {
            file: narrationClip.file,
            seconds: narrationClip.seconds,
          },
        }
      : {}),
  };
  const clipSegments = clips.map((clip) => planClip(clip, card.heading));
  const chapterSeconds = [cardSegment, ...clipSegments].reduce(
    (sum, segment) => sum + segment.seconds,
    0,
  );
  const lastClip = clipSegments.at(-1);
  if (narrationSeconds > chapterSeconds) {
    lastClip.seconds = roundUpToTenth(
      lastClip.seconds + narrationSeconds - chapterSeconds,
    );
  }
  return [cardSegment, ...clipSegments];
}

function planClip({ id, video, recordedSeconds, voicedCaptions }, title) {
  const { holds, spokenCaptions } = holdForSpokenCaptions(
    voicedCaptions,
    recordedSeconds,
  );
  const heldSeconds = holds.reduce((sum, hold) => sum + hold.seconds, 0);
  return {
    id,
    title,
    kind: 'clip',
    clip: { video, recordedSeconds, holds },
    ...(spokenCaptions.length > 0 ? { spokenCaptions } : {}),
    seconds: roundUpToTenth(recordedSeconds + heldSeconds),
  };
}

// Each caption is spoken from its cue. Its speech must end while the caption is still shown, and pause before the next cue; when it would not, the frame holds until it does, and everything after starts that much later.
export function holdForSpokenCaptions(voicedCaptions, recordedSeconds) {
  const holds = [];
  const spokenCaptions = [];
  let heldSoFar = 0;
  voicedCaptions.forEach((caption, captionIndex) => {
    const nextCueSeconds = Math.min(
      voicedCaptions[captionIndex + 1]?.fromSeconds ?? recordedSeconds,
      recordedSeconds,
    );
    const takenDownSeconds = Math.min(caption.toSeconds, nextCueSeconds);
    const startsAt = roundUpToTenth(
      caption.fromSeconds + heldSoFar + CAPTION_LEAD_SECONDS,
    );
    const speechEndsAt = startsAt + caption.voice.seconds;
    const overrunSeconds = Math.max(
      speechEndsAt - (takenDownSeconds + heldSoFar),
      speechEndsAt + CAPTION_PAUSE_SECONDS - (nextCueSeconds + heldSoFar),
    );
    const holdSeconds = overrunSeconds > 0 ? roundUpToTenth(overrunSeconds) : 0;
    spokenCaptions.push({
      text: caption.text,
      file: caption.voice.file,
      seconds: caption.voice.seconds,
      startsAt,
      holdSeconds,
    });
    if (holdSeconds === 0) return;
    addHold(holds, {
      atSeconds: findHoldFrame(caption, takenDownSeconds, recordedSeconds),
      seconds: holdSeconds,
    });
    heldSoFar += holdSeconds;
  });
  return { holds, spokenCaptions };
}

// Held a moment before the caption comes down, or just after it appears when another cue starts with it, and never past the clip's end.
function findHoldFrame(caption, takenDownSeconds, recordedSeconds) {
  const lastShownSeconds = takenDownSeconds - HOLD_BEFORE_CAPTION_ENDS_SECONDS;
  const firstShownSeconds = Math.min(
    caption.fromSeconds + SHORTEST_PLAYED_SECONDS,
    caption.toSeconds,
  );
  return Math.min(
    Math.max(lastShownSeconds, firstShownSeconds),
    recordedSeconds,
  );
}

// Two holds on the same frame, as when two cues start together, are one longer hold, since a clip cut twice at one frame loses the second.
function addHold(holds, hold) {
  const lastHold = holds.at(-1);
  if (lastHold && hold.atSeconds <= lastHold.atSeconds) {
    lastHold.seconds = roundUpToTenth(lastHold.seconds + hold.seconds);
    return;
  }
  holds.push(hold);
}

// Chapter narration starts on its card; each caption's speech starts at its cue within its clip.
export function listDemoNarrationPlacements(plan) {
  const captionPlacements = plan.segments.flatMap((segment) =>
    (segment.spokenCaptions ?? []).map((spokenCaption) => ({
      file: spokenCaption.file,
      startsAt: roundUpToTenth(segment.startsAt + spokenCaption.startsAt),
    })),
  );
  return [...listNarrationPlacements(plan), ...captionPlacements].sort(
    (first, second) => first.startsAt - second.startsAt,
  );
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
