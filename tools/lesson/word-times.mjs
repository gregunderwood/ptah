// Works out when each word of a line is said from the pauses in its clip, since a voice on this machine gives no word times.

import { execFileSync } from 'node:child_process';
import { readFfmpegPath } from '../showcase/video-encoding.mjs';

export const SAMPLES_PER_SECOND = 16_000;

const WINDOW_SECONDS = 0.01;
const SAMPLES_PER_WINDOW = SAMPLES_PER_SECOND * WINDOW_SECONDS;
const BYTES_PER_SAMPLE = 2;
const LOUDEST_SHARE_HEARD = 0.95;
const QUIET_SHARE_OF_LOUD = 0.06;
const SHORTEST_PAUSE_SECONDS = 0.09;
const VOWEL_GROUP = /[aeiouy]+/g;
const SILENT_ENDING = /[^aeiouyl]e$/;
const LETTER_WEIGHT = 0.25;
const DIGIT = /\d/g;
// Each is said as a word of its own: at, dot, slash.
const SPOKEN_SYMBOL = /(?<=[\p{L}\p{N}])[@./](?=[\p{L}\p{N}])/gu;
const SENTENCE_END = /[.!?…]["')\]]*$/;
const CLAUSE_END = /[,;:]["')\]]*$/;
const NOT_LETTERS_OR_DIGITS = /[^\p{L}\p{N}]+/gu;
const EDGE_PUNCTUATION = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;
const MISSED_BREAK_COSTS = { sentence: 0.9, clause: 0.3 };
const UNUSED_PAUSE_COST_PER_SECOND = 2;

export function readClipSamples(clipFile) {
  const bytes = execFileSync(
    readFfmpegPath(),
    [
      '-v',
      'error',
      '-i',
      clipFile,
      '-ac',
      '1',
      '-ar',
      String(SAMPLES_PER_SECOND),
      '-f',
      's16le',
      '-',
    ],
    { maxBuffer: Infinity },
  );
  return new Int16Array(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    0,
    Math.floor(bytes.byteLength / BYTES_PER_SAMPLE),
  );
}

// Resolves to every word of the text, in order, with the second it is said from.
export function findWordTimes(text, samples) {
  const words = splitWords(text);
  const stretches = findSpokenStretches(measureLoudness(samples));
  if (words.length === 0 || stretches.length === 0) return [];
  const speech = describeSpeech(stretches);
  const breaks = listExpectedBreaks(words, speech.seconds);
  const anchors = matchBreaksToPauses(breaks, speech.pauses);
  return spreadWordsBetweenAnchors(words, anchors, speech);
}

export function splitWords(text) {
  return text
    .split(/\s+/)
    .filter((word) => word.replace(NOT_LETTERS_OR_DIGITS, '') !== '')
    .map((word) => ({
      word: word.replace(EDGE_PUNCTUATION, ''),
      weight: weighWord(word),
      breakAfter: findBreakAfter(word),
    }));
}

function findBreakAfter(word) {
  if (SENTENCE_END.test(word)) return 'sentence';
  return CLAUSE_END.test(word) ? 'clause' : null;
}

// Syllables and letters together track how long a word takes to say better than either alone.
function weighWord(word) {
  const letters = word.toLowerCase().replace(NOT_LETTERS_OR_DIGITS, '');
  const syllables =
    countMatches(letters, VOWEL_GROUP) +
    countMatches(letters, DIGIT) +
    countMatches(word, SPOKEN_SYMBOL) -
    (SILENT_ENDING.test(letters) ? 1 : 0);
  return Math.max(syllables, 1) + letters.length * LETTER_WEIGHT;
}

function countMatches(text, pattern) {
  return (text.match(pattern) ?? []).length;
}

function measureLoudness(samples) {
  const windowCount = Math.floor(samples.length / SAMPLES_PER_WINDOW);
  return Array.from({ length: windowCount }, (unused, index) => {
    const start = index * SAMPLES_PER_WINDOW;
    const window = samples.subarray(start, start + SAMPLES_PER_WINDOW);
    const energy = window.reduce((sum, sample) => sum + sample * sample, 0);
    return Math.sqrt(energy / window.length);
  });
}

function findSpokenStretches(loudness) {
  const sorted = [...loudness].sort((first, second) => first - second);
  const loud = sorted[Math.floor(sorted.length * LOUDEST_SHARE_HEARD)] ?? 0;
  if (loud === 0) return [];
  const quietBelow = loud * QUIET_SHARE_OF_LOUD;
  const stretches = [];
  loudness.forEach((level, index) => {
    if (level < quietBelow) return;
    const from = index * WINDOW_SECONDS;
    const to = from + WINDOW_SECONDS;
    const last = stretches.at(-1);
    if (last && from - last.to < SHORTEST_PAUSE_SECONDS) last.to = to;
    else stretches.push({ from, to });
  });
  return stretches;
}

// spokenSeconds counts only time somebody is speaking, so a pause never shifts the words around it.
function describeSpeech(stretches) {
  let spokenBefore = 0;
  const spokenStretches = stretches.map((stretch) => {
    const spoken = { ...stretch, spokenBefore };
    spokenBefore += stretch.to - stretch.from;
    return spoken;
  });
  return {
    stretches: spokenStretches,
    seconds: spokenBefore,
    pauses: spokenStretches.slice(1).map((stretch, index) => ({
      atSpokenSeconds: stretch.spokenBefore,
      seconds: stretch.from - spokenStretches[index].to,
    })),
  };
}

function listExpectedBreaks(words, speechSeconds) {
  const totalWeight = sumWeights(words);
  let weightBefore = 0;
  return words.slice(0, -1).flatMap((word, index) => {
    weightBefore += word.weight;
    if (!word.breakAfter) return [];
    return [
      {
        nextWordIndex: index + 1,
        kind: word.breakAfter,
        atSpokenSeconds: (weightBefore / totalWeight) * speechSeconds,
      },
    ];
  });
}

function sumWeights(words) {
  return words.reduce((sum, word) => sum + word.weight, 0);
}

// The cheapest in-order pairing: a break far from its pause, a break with none, and a long pause left unused all cost.
function matchBreaksToPauses(breaks, pauses) {
  const costs = Array.from({ length: breaks.length + 1 }, () =>
    Array(pauses.length + 1).fill(null),
  );
  const choose = (breakIndex, pauseIndex) => {
    if (costs[breakIndex][pauseIndex]) return costs[breakIndex][pauseIndex];
    const choice = findCheapest(breakIndex, pauseIndex);
    costs[breakIndex][pauseIndex] = choice;
    return choice;
  };
  const findCheapest = (breakIndex, pauseIndex) => {
    const nextBreak = breaks[breakIndex];
    const nextPause = pauses[pauseIndex];
    if (!nextBreak && !nextPause) return { cost: 0, pairs: [] };
    const options = [];
    if (nextBreak) {
      const rest = choose(breakIndex + 1, pauseIndex);
      options.push({
        cost: rest.cost + MISSED_BREAK_COSTS[nextBreak.kind],
        pairs: rest.pairs,
      });
    }
    if (nextPause) {
      const rest = choose(breakIndex, pauseIndex + 1);
      options.push({
        cost: rest.cost + nextPause.seconds * UNUSED_PAUSE_COST_PER_SECOND,
        pairs: rest.pairs,
      });
    }
    if (nextBreak && nextPause) {
      const rest = choose(breakIndex + 1, pauseIndex + 1);
      const distance = Math.abs(
        nextBreak.atSpokenSeconds - nextPause.atSpokenSeconds,
      );
      options.push({
        cost: rest.cost + distance,
        pairs: [
          {
            nextWordIndex: nextBreak.nextWordIndex,
            atSpokenSeconds: nextPause.atSpokenSeconds,
          },
          ...rest.pairs,
        ],
      });
    }
    return options.sort((first, second) => first.cost - second.cost)[0];
  };
  return choose(0, 0).pairs;
}

function spreadWordsBetweenAnchors(words, anchors, speech) {
  const bounds = [
    { nextWordIndex: 0, atSpokenSeconds: 0 },
    ...anchors,
    { nextWordIndex: words.length, atSpokenSeconds: speech.seconds },
  ];
  return bounds.slice(0, -1).flatMap((bound, index) => {
    const nextBound = bounds[index + 1];
    const phrase = words.slice(bound.nextWordIndex, nextBound.nextWordIndex);
    const secondsPerWeight =
      (nextBound.atSpokenSeconds - bound.atSpokenSeconds) / sumWeights(phrase);
    let spokenSeconds = bound.atSpokenSeconds;
    return phrase.map(({ word, weight }) => {
      const seconds = toClipSeconds(spokenSeconds, speech.stretches);
      spokenSeconds += weight * secondsPerWeight;
      return { word, seconds: Math.round(seconds * 1000) / 1000 };
    });
  });
}

function toClipSeconds(spokenSeconds, stretches) {
  const stretch =
    stretches.findLast(
      (candidate) => candidate.spokenBefore <= spokenSeconds + 1e-9,
    ) ?? stretches[0];
  return stretch.from + spokenSeconds - stretch.spokenBefore;
}
