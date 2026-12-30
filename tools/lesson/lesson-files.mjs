// The files a lesson is made of, by the names the recorder and the renderer give them.

import { basename } from 'node:path';

export const LESSON_FILES = {
  recording: 'lesson-recording.json',
  shots: 'shots',
  cards: 'cards',
  result: 'lesson.json',
  chapters: 'chapters.json',
  captions: 'captions.vtt',
  poster: 'poster.png',
  address: 'media-address.txt',
};

const LESSON_NAME_ENDING = '.lesson';

export function describeLessonScript(name, scriptsLayout) {
  return `${scriptsLayout.folder}/${name}${LESSON_NAME_ENDING}${scriptsLayout.suffix}`;
}

export function isLessonScript(fileName, scriptsLayout) {
  return fileName.endsWith(`${LESSON_NAME_ENDING}${scriptsLayout.suffix}`);
}

export function nameLessonScript(script, scriptsLayout) {
  return basename(script, `${LESSON_NAME_ENDING}${scriptsLayout.suffix}`);
}
