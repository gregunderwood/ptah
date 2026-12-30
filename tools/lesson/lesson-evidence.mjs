// A finished lesson as evidence on its pull request: how its comment is recognised, and what the presentation needs from it.

import { readNewcomerCheck } from './newcomer-check.mjs';

export const LESSON_KIND = 'lesson';
export const LESSON_MARKER = '<!-- showcase-lesson -->';

const RECORDED_AT_COMMIT = /Recorded at `([0-9a-f]{7,40})`/;
const SCRIPT_LINE = /^`([^`]+)`, \d+:\d{2} long:$/m;
const TITLE_LINE = /^### (.+)$/m;
const LESSON_DATA_LINK = /\[lesson\.json\]\((https:[^)\s]+)\)/;

export function readLessonComment(commentText) {
  const dataUrl = LESSON_DATA_LINK.exec(commentText)?.[1];
  if (!dataUrl) return [];
  const newcomer = readNewcomerCheck(commentText);
  return [
    {
      id: LESSON_KIND,
      kind: LESSON_KIND,
      commit: RECORDED_AT_COMMIT.exec(commentText)?.[1] ?? null,
      commentMarker: LESSON_MARKER,
      script: SCRIPT_LINE.exec(commentText)?.[1] ?? null,
      files: { data: dataUrl },
      ...(newcomer ? { newcomer } : {}),
      summary: TITLE_LINE.exec(commentText)?.[1] ?? '',
    },
  ];
}

// lessonData is the finished lesson's own lesson.json, whose files sit beside it.
export function describeLessonForPage(item, lessonData) {
  const besideData = (fileName) =>
    `${item.files.data.slice(0, item.files.data.lastIndexOf('/') + 1)}${fileName}`;
  const { files } = lessonData;
  return {
    title: lessonData.title,
    video: besideData(files.mp4),
    poster: besideData(files.poster),
    durationSeconds: lessonData.durationSeconds,
    chapters: lessonData.chapters,
    notYet: lessonData.notYet ?? null,
    newcomer: findCurrentCheck(item.newcomer, lessonData.videoKey),
  };
}

function findCurrentCheck(newcomer, videoKey) {
  const isPassed = newcomer?.hasPassed && newcomer.videoKey === videoKey;
  return isPassed ? newcomer : null;
}
