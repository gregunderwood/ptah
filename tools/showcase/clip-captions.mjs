// Reads the captions a walkthrough or terminal clip draws on screen, from the WebVTT file recorded beside it, so a demo can speak them.

import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

export const CAPTIONS_SUFFIX = '.captions.vtt';

const FOLDER_CAPTIONS_FILE = 'captions.vtt';
const FOLDER_RECORDING_FILE = 'walkthrough.json';
const TERMINAL_VIDEO_NAME = 'terminal';
const TERMINAL_RECORDING_FILE = 'terminal.json';
const VIDEO_EXTENSION = '.mp4';
const CUE_TIMING = /^(\S+)\s+-->\s+(\S+)/;
const CUE_TAG = /<[^>]*>/g;
const CUE_ENTITIES = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&nbsp;': ' ',
  '&lrm;': '',
  '&rlm;': '',
};
const CUE_ENTITY = /&(amp|lt|gt|nbsp|lrm|rlm);/g;
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;

export function parseCaptionsVtt(vttText) {
  return vttText
    .replaceAll('\r\n', '\n')
    .split(/\n{2,}/)
    .map((block) => block.split('\n').filter((line) => line.trim() !== ''))
    .map(readCue)
    .filter((cue) => cue !== null);
}

function readCue(lines) {
  const timingIndex = lines.findIndex((line) => CUE_TIMING.test(line));
  if (timingIndex === -1) return null;
  const [, from, to] = lines[timingIndex].match(CUE_TIMING);
  const text = toSpokenText(lines.slice(timingIndex + 1).join(' '));
  if (text === '') return null;
  return {
    fromSeconds: readVttSeconds(from),
    toSeconds: readVttSeconds(to),
    text,
  };
}

// A cue may carry WebVTT markup, such as a voice tag or an escaped ampersand, which Polly would otherwise read aloud.
function toSpokenText(cueText) {
  return cueText
    .replace(CUE_TAG, '')
    .replace(CUE_ENTITY, (entity) => CUE_ENTITIES[entity])
    .replace(/\s+/g, ' ')
    .trim();
}

export function readVttSeconds(timestamp) {
  const parts = timestamp.split(':').map(Number);
  const [seconds, minutes = 0, hours = 0] = parts.reverse();
  return hours * SECONDS_PER_HOUR + minutes * SECONDS_PER_MINUTE + seconds;
}

// The walkthrough player names captions after their video; a demo or terminal recording's folder holds one captions.vtt, for the video its walkthrough.json names or its terminal.mp4.
export function findCaptionsFile(video) {
  const folder = dirname(video);
  const videoName = basename(video, VIDEO_EXTENSION);
  const namedCaptions = join(folder, `${videoName}${CAPTIONS_SUFFIX}`);
  if (existsSync(namedCaptions)) return namedCaptions;
  const folderCaptions = join(folder, FOLDER_CAPTIONS_FILE);
  if (!existsSync(folderCaptions)) return null;
  return isRecordingOfFolder(folder, videoName) ||
    isTerminalRecordingOfFolder(folder, videoName)
    ? folderCaptions
    : null;
}

function isTerminalRecordingOfFolder(folder, videoName) {
  return (
    videoName === TERMINAL_VIDEO_NAME &&
    existsSync(join(folder, TERMINAL_RECORDING_FILE))
  );
}

function isRecordingOfFolder(folder, videoName) {
  const recordingFile = join(folder, FOLDER_RECORDING_FILE);
  if (!existsSync(recordingFile)) return false;
  try {
    return JSON.parse(readFileSync(recordingFile, 'utf8')).name === videoName;
  } catch (error) {
    throw new Error(`cannot read ${recordingFile} as JSON: ${error.message}`);
  }
}

export function readClipCaptions(video) {
  const captionsFile = findCaptionsFile(video);
  if (!captionsFile) return [];
  return parseCaptionsVtt(readFileSync(captionsFile, 'utf8'));
}
