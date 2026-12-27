// Reads a demo file: a project's demo, its title and its chapters in order, each with a card, narration and the recorded clips it shows, whose captions it speaks unless a clip says not to.

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { isAbsolute, join, normalize, relative, sep } from 'node:path';
import { REALTIME_VIDEO_SUFFIX } from './video-encoding.mjs';

export const DEMO_FILE_SUFFIX = '.demo.json';
export const LOCAL_RECORDINGS_FOLDER = join('dist', 'showcase', 'local');
export const DEMOS_OUTPUT_FOLDER = join('dist', 'showcase', 'demos');

const KEBAB_CASE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const VIDEO_EXTENSION = '.mp4';
const DEMO_KEYS = ['title', 'chapters'];
const CHAPTER_KEYS = ['card', 'narration', 'clips'];
const CLIP_KEYS = ['recording', 'areCaptionsSpoken'];
const PARENT_FOLDER = '..';

export function isDemoName(name) {
  return KEBAB_CASE.test(name ?? '');
}

export function describeDemoPaths({ projectRoot, demoFilesFolder, name }) {
  const demoDir = join(projectRoot, DEMOS_OUTPUT_FOLDER, name);
  const workDir = join(demoDir, 'work');
  return {
    projectRoot,
    demoFilesDir: join(projectRoot, demoFilesFolder),
    demoFile: join(projectRoot, demoFilesFolder, `${name}${DEMO_FILE_SUFFIX}`),
    recordingsDir: join(projectRoot, LOCAL_RECORDINGS_FOLDER),
    demoDir,
    workDir,
    plan: join(workDir, 'demo.json'),
    picturesDir: join(workDir, 'pictures'),
    segmentsDir: join(workDir, 'segments'),
    video: join(demoDir, `${name}${VIDEO_EXTENSION}`),
  };
}

export function readDemoFile(paths) {
  if (!existsSync(paths.demoFile)) {
    throw new Error(
      `there is no ${relative(paths.projectRoot, paths.demoFile)}. ${describeDemosThere(paths.demoFilesDir)}`,
    );
  }
  let demo;
  try {
    demo = JSON.parse(readFileSync(paths.demoFile, 'utf8'));
  } catch (error) {
    throw new Error(`cannot read ${paths.demoFile} as JSON: ${error.message}`);
  }
  const problems = validateDemo(demo);
  if (problems.length > 0) {
    throw new Error(
      `${paths.demoFile} is not a valid demo file:\n- ${problems.join('\n- ')}`,
    );
  }
  return demo;
}

export function listDemoNames(demoFilesDir) {
  if (!existsSync(demoFilesDir)) return [];
  return readdirSync(demoFilesDir)
    .filter((file) => file.endsWith(DEMO_FILE_SUFFIX))
    .map((file) => file.slice(0, -DEMO_FILE_SUFFIX.length))
    .sort();
}

function describeDemosThere(demoFilesDir) {
  const names = listDemoNames(demoFilesDir);
  if (names.length === 0) return `${demoFilesDir} holds no demo files.`;
  return `The demos there: ${names.join(', ')}.`;
}

export function validateDemo(demo) {
  if (!isPlainObject(demo)) return ['the demo file must hold an object'];
  const problems = [
    ...findUnexpectedKeys(demo, DEMO_KEYS, 'the demo'),
    ...(isFilledString(demo.title) ? [] : ['title must be the demo’s title']),
  ];
  if (!Array.isArray(demo.chapters) || demo.chapters.length === 0) {
    return [...problems, 'chapters must list the demo’s chapters in order'];
  }
  return [
    ...problems,
    ...demo.chapters.flatMap((chapter, index) =>
      validateChapter(chapter, `chapter ${index + 1}`),
    ),
  ];
}

function validateChapter(chapter, label) {
  if (!isPlainObject(chapter)) return [`${label} must be an object`];
  const problems = [
    ...findUnexpectedKeys(chapter, CHAPTER_KEYS, label),
    ...(isFilledString(chapter.card)
      ? []
      : [`${label}: card must be the words on its card`]),
    ...(chapter.narration === undefined || typeof chapter.narration === 'string'
      ? []
      : [`${label}: narration must be the words spoken over it`]),
  ];
  if (!Array.isArray(chapter.clips) || chapter.clips.length === 0) {
    return [
      ...problems,
      `${label}: clips must list the recordings it shows, by folder under ${LOCAL_RECORDINGS_FOLDER}`,
    ];
  }
  return [
    ...problems,
    ...chapter.clips.flatMap((clip) => validateClip(clip, label)),
  ];
}

// A clip is its recording's path, or an object naming the recording and whether its captions are spoken.
function validateClip(clip, label) {
  const clipLabel = `${label}: clip ${JSON.stringify(clip)}`;
  const problems = isPlainObject(clip)
    ? validateClipObject(clip, clipLabel)
    : [];
  if (isFolderInside(readClipRecording(clip))) return problems;
  return [
    ...problems,
    `${clipLabel} must be a folder under ${LOCAL_RECORDINGS_FOLDER}, such as terminal/notes-listed`,
  ];
}

function validateClipObject(clip, clipLabel) {
  const problems = findUnexpectedKeys(clip, CLIP_KEYS, clipLabel);
  if (clip.areCaptionsSpoken === undefined) return problems;
  if (typeof clip.areCaptionsSpoken === 'boolean') return problems;
  return [...problems, `${clipLabel}: areCaptionsSpoken must be true or false`];
}

export function readClipRecording(clip) {
  return isPlainObject(clip) ? clip.recording : clip;
}

export function areClipCaptionsSpoken(clip) {
  return !isPlainObject(clip) || clip.areCaptionsSpoken !== false;
}

function isFolderInside(clip) {
  if (!isFilledString(clip) || isAbsolute(clip)) return false;
  return !normalize(clip).split(sep).includes(PARENT_FOLDER);
}

// A folder holding one recording names it; a folder of several, such as the walkthrough player's, needs the file named too.
export function findClipVideos(demo, recordingsDir) {
  const videos = [];
  const problems = [];
  demo.chapters.forEach((chapter, chapterIndex) => {
    const chapterLabel = `chapter ${chapterIndex + 1}, "${chapter.card}"`;
    const chapterVideos = [];
    for (const clip of chapter.clips.map(readClipRecording)) {
      const found = findClipVideo(join(recordingsDir, clip));
      if (found.video) {
        chapterVideos.push(found.video);
        continue;
      }
      problems.push(
        `${chapterLabel}: ${found.problem(join(LOCAL_RECORDINGS_FOLDER, clip))}`,
      );
    }
    videos.push(chapterVideos);
  });
  return { videos, problems };
}

function findClipVideo(clipPath) {
  if (clipPath.endsWith(VIDEO_EXTENSION)) {
    return existsSync(clipPath)
      ? { video: clipPath }
      : { problem: describeNothingRecorded };
  }
  if (!isFolder(clipPath)) return { problem: describeNothingRecorded };
  const folderVideos = readdirSync(clipPath).filter(isFinalVideo);
  if (folderVideos.length === 1) {
    return { video: join(clipPath, folderVideos[0]) };
  }
  if (folderVideos.length === 0) return { problem: describeNothingRecorded };
  return {
    problem: (shownPath) =>
      `${shownPath} holds ${folderVideos.length} recordings, so name one, such as ${join(shownPath, folderVideos[0])}`,
  };
}

function isFinalVideo(file) {
  return (
    file.endsWith(VIDEO_EXTENSION) && !file.endsWith(REALTIME_VIDEO_SUFFIX)
  );
}

function describeNothingRecorded(shownPath) {
  return `nothing is recorded at ${shownPath}. Record it first, with ptah terminal --local or ptah walkthrough --local.`;
}

// Checked before anything is voiced, since Polly is paid for by the character.
export function requireEveryClip(demo, recordingsDir) {
  const { videos, problems } = findClipVideos(demo, recordingsDir);
  if (problems.length > 0) {
    throw new Error(
      `the demo is missing a clip, so nothing was rendered or voiced:\n- ${problems.join('\n- ')}`,
    );
  }
  return videos;
}

function isFolder(path) {
  return existsSync(path) && statSync(path).isDirectory();
}

function findUnexpectedKeys(object, allowedKeys, label) {
  return Object.keys(object)
    .filter((key) => !allowedKeys.includes(key))
    .map((key) => `${label} has a key it does not take: ${key}`);
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isFilledString(value) {
  return typeof value === 'string' && value.trim() !== '';
}
