// How a recording that speaks its captions is marked and timed: the file kept beside its video, the words its comment is recognised by, and where a moment lands once steps are held for speech.

import { readVttSeconds } from './clip-captions.mjs';
import { formatVttTimestamp } from './walkthrough-timeline.mjs';

export const SPOKEN_CAPTIONS_FILE = 'spoken-captions.json';
export const SPOKEN_VIDEO_NOTE =
  'The player and the mp4 speak the captions; the GIF is silent.';

const MILLISECONDS_PER_SECOND = 1000;
const CUE_TIMING_LINE = /^(\S+)(\s+-->\s+)(\S+)/gm;

export function hasSpokenVideoNote(commentText) {
  return commentText.includes(SPOKEN_VIDEO_NOTE);
}

// recordedSeconds counts in the silent video; the result counts in the one held for speech.
export function delayPastHolds(recordedSeconds, holds) {
  const heldSeconds = holds
    .filter((hold) => hold.atSeconds < recordedSeconds)
    .reduce((sum, hold) => sum + hold.seconds, 0);
  return roundToMilliseconds(recordedSeconds + heldSeconds);
}

function roundToMilliseconds(seconds) {
  return (
    Math.round(seconds * MILLISECONDS_PER_SECOND) / MILLISECONDS_PER_SECOND
  );
}

export function retimeCaptionsVtt(vttText, holds) {
  const retime = (timestamp) =>
    formatVttTimestamp(
      delayPastHolds(readVttSeconds(timestamp), holds) *
        MILLISECONDS_PER_SECOND,
    );
  return vttText.replace(
    CUE_TIMING_LINE,
    (line, from, arrow, to) => `${retime(from)}${arrow}${retime(to)}`,
  );
}

export function retimeChapters(chapters, holds) {
  return chapters.map((chapter) => ({
    ...chapter,
    seconds: delayPastHolds(chapter.seconds, holds),
  }));
}

// Every line's place in the soundtrack beside the step it belongs to, all in the final video's time.
export function describeSpokenLines(captions, { holds, spokenCaptions }) {
  return spokenCaptions.map((spokenCaption, index) => ({
    text: spokenCaption.text,
    shownFromSeconds: delayPastHolds(captions[index].fromSeconds, holds),
    shownToSeconds: delayPastHolds(captions[index].toSeconds, holds),
    spokenFromSeconds: spokenCaption.startsAt,
    spokenSeconds: spokenCaption.seconds,
    heldSeconds: spokenCaption.holdSeconds,
  }));
}
