// Reads the captions a walkthrough clip draws on screen, from the WebVTT file recorded beside it, so a demo can speak them.

import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

export const CAPTIONS_SUFFIX = '.captions.vtt';

const FOLDER_CAPTIONS_FILE = 'captions.vtt';
const FOLDER_RECORDING_FILE = 'walkthrough.json';
const VIDEO_EXTENSION = '.mp4';
const CUE_TIMING = /^(\S+)\s+-->\s+(\S+)/;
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
  const text = lines
    .slice(timingIndex + 1)
    .join(' ')
    .trim();
  if (text === '') return null;
  return {
    fromSeconds: readVttSeconds(from),
    toSeconds: readVttSeconds(to),
    text,
  };
}

export function readVttSeconds(timestamp) {
  const parts = timestamp.split(':').map(Number);
  const [seconds, minutes = 0, hours = 0] = parts.reverse();
  return hours * SECONDS_PER_HOUR + minutes * SECONDS_PER_MINUTE + seconds;
}

// The walkthrough player names captions after their video; a demo recording's folder holds one captions.vtt, for the video its walkthrough.json names.
export function findCaptionsFile(video) {
  const folder = dirname(video);
  const videoName = basename(video, VIDEO_EXTENSION);
  const namedCaptions = join(folder, `${videoName}${CAPTIONS_SUFFIX}`);
  if (existsSync(namedCaptions)) return namedCaptions;
  const folderCaptions = join(folder, FOLDER_CAPTIONS_FILE);
  if (!existsSync(folderCaptions)) return null;
  return isRecordingOfFolder(folder, videoName) ? folderCaptions : null;
}

function isRecordingOfFolder(folder, videoName) {
  const recordingFile = join(folder, FOLDER_RECORDING_FILE);
  if (!existsSync(recordingFile)) return false;
  return JSON.parse(readFileSync(recordingFile, 'utf8')).name === videoName;
}

export function readClipCaptions(video) {
  const captionsFile = findCaptionsFile(video);
  if (!captionsFile) return [];
  return parseCaptionsVtt(readFileSync(captionsFile, 'utf8'));
}
