import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyDefaults } from '../config/project-config.mjs';
import {
  combineEvidence,
  readEvidenceFromComments,
} from '../showcase/evidence-comments.mjs';
import { buildStoryboard } from '../showcase/storyboard.mjs';
import {
  HEAD,
  LESSON_DATA,
  MEDIA,
  PLAN,
  buildInputs,
} from '../showcase/storyboard-fixtures.mjs';
import {
  buildLessonItem,
  chooseLesson,
  describeStepDifference,
  renderLessonComment,
} from './lesson-media.mjs';

const LESSON = {
  ...LESSON_DATA,
  commit: HEAD.slice(0, 7),
  capturedAt: '2026-12-02T07:00:00Z',
  app: 'site',
  script: 'e2e/walkthroughs/configure-a-node.lesson.walk.ts',
  voice: 'a voice on this machine',
  files: { ...LESSON_DATA.files, captions: 'configure-a-node.captions.vtt' },
};
const PASSED = { hasPassed: true, videoKey: LESSON.videoKey, judgedCount: 2 };

function renderComment(newcomer) {
  return renderLessonComment({
    lesson: LESSON,
    newcomer,
    mediaUrlBase: MEDIA,
  });
}

function buildStoryboardFrom(evidence, lessonData = LESSON) {
  const inputs = buildInputs();
  return buildStoryboard({
    ...inputs,
    evidence,
    evidenceData: {
      ...inputs.evidenceData,
      [`${MEDIA}/lesson.json`]: lessonData,
    },
  });
}

describe('a posted lesson', () => {
  it('reads back from its comment to open the page, newcomer check and all', () => {
    const [item] = readEvidenceFromComments([{ body: renderComment(PASSED) }]);
    const { lesson } = buildStoryboardFrom([item]);
    assert.equal(item.script, LESSON.script);
    assert.equal(lesson.video, `${MEDIA}/configure-a-node.mp4`);
    assert.equal(lesson.isCapturedAtHead, true);
    assert.match(lesson.newcomer.note, /named each of the 2 things/);
  });

  it('says on the comment that nobody new has followed it yet', () => {
    assert.match(renderComment(null), /Newcomer check: not done yet/);
    const [item] = readEvidenceFromComments([{ body: renderComment(null) }]);
    assert.equal(buildStoryboardFrom([item]).lesson.newcomer, null);
  });

  it('takes no check made on an earlier video', () => {
    const [item] = readEvidenceFromComments([{ body: renderComment(PASSED) }]);
    const recordedAgain = { ...LESSON, videoKey: '0badcafe' };
    assert.equal(
      buildStoryboardFrom([item], recordedAgain).lesson.newcomer,
      null,
    );
  });

  it('is one item, whether read from the manifest or the comment', () => {
    const manifestItem = buildLessonItem({
      lesson: LESSON,
      newcomer: null,
      mediaUrlBase: MEDIA,
    });
    const commentItems = readEvidenceFromComments([
      { body: renderComment(null) },
    ]);
    assert.equal(combineEvidence([manifestItem], commentItems, HEAD).length, 1);
  });

  it('goes stale with the app it shows, and says how to record it again', () => {
    const item = buildLessonItem({
      lesson: { ...LESSON, commit: '0ld0000' },
      newcomer: null,
      mediaUrlBase: MEDIA,
    });
    const storyboard = buildStoryboardFrom([item]);
    assert.equal(storyboard.lesson.isStale, true);
    assert.deepEqual(storyboard.recaptureCommands, ['ptah lesson 270']);
  });

  it('is left out, and named, when the plan has one and nothing recorded it', () => {
    const plan = { ...PLAN, lesson: { script: LESSON.script } };
    const { leftOut } = buildStoryboard({ ...buildInputs(), plan });
    assert.equal(leftOut[0].id, 'lesson');
  });
});

describe('comparing a lesson with its plan', () => {
  it('names each step that is no longer the planned one', () => {
    assert.equal(
      describeStepDifference(
        ['Type the note', 'Add it'],
        ['Type the note', 'Delete it'],
      ),
      'step 2 is “Add it” in the plan and “Delete it” in the lesson',
    );
    assert.match(
      describeStepDifference(['Type it'], ['Type it', 'Add it']),
      /the plan has 1 steps, Type it, and the lesson teaches 2/,
    );
  });

  it('takes no notice of capitals or punctuation', () => {
    assert.equal(describeStepDifference(['Add it.'], ['add it']), '');
  });
});

describe('choosing the lesson to record', () => {
  function withProject(lessonFiles, check) {
    const projectRoot = mkdtempSync(join(tmpdir(), 'lessons-'));
    try {
      mkdirSync(join(projectRoot, 'walks'));
      for (const file of ['tour.walk.ts', ...lessonFiles]) {
        writeFileSync(join(projectRoot, 'walks', file), '');
      }
      const config = applyDefaults(
        {
          name: 'notes-app',
          evidenceKinds: ['walkthrough'],
          gate: { commands: ['npm test'] },
          media: { stackName: 'notes-pr-media', region: 'us-east-2' },
          app: { start: 'npm start' },
          walkthroughs: {
            folder: 'walks',
            suffix: '.walk.ts',
            record: 'npm run walkthroughs --',
            recordingsFolder: 'dist/walkthroughs',
          },
        },
        { projectRoot, repositoryName: 'notes-app' },
      );
      check(config);
    } finally {
      rmSync(projectRoot, { recursive: true });
    }
  }

  it('takes the one the plan names', () => {
    withProject([], (config) => {
      const chosen = chooseLesson({
        config,
        lessonPlan: { issue: 1, script: 'walks/add-a-note.lesson.walk.ts' },
      });
      assert.equal(chosen.name, 'add-a-note');
      assert.equal(chosen.script, 'walks/add-a-note.lesson.walk.ts');
    });
  });

  it('says why when the plan has none', () => {
    withProject([], (config) => {
      assert.throws(
        () =>
          chooseLesson({
            config,
            lessonPlan: { issue: 1, whyNone: 'It has no screen.' },
          }),
        /the plan for #1 has no lesson: It has no screen\./,
      );
    });
  });

  it('takes the app’s only lesson with no plan or name, and asks for a name among several', () => {
    withProject(['add.lesson.walk.ts'], (config) => {
      assert.equal(chooseLesson({ config }).name, 'add');
    });
    withProject(['add.lesson.walk.ts', 'edit.lesson.walk.ts'], (config) => {
      assert.throws(
        () => chooseLesson({ config }),
        /name one of the .* lessons: add, edit/,
      );
    });
  });
});

describe('an answer in the wrong form', () => {
  for (const changes of [
    { wouldHaveHelped: 'a bigger button' },
    { steps: undefined },
  ]) {
    it(`is refused with nothing saved, when it has ${JSON.stringify(changes)}`, () => {
      const folder = mkdtempSync(join(tmpdir(), 'lesson-answer-'));
      try {
        const answerFile = join(folder, 'answer.json');
        writeFileSync(join(folder, 'lesson.json'), JSON.stringify(LESSON));
        writeFileSync(
          answerFile,
          JSON.stringify({
            video: LESSON.videoKey,
            canDoIt: true,
            steps: [],
            wordsNotUnderstood: [],
            partsNotFollowed: [],
            ...changes,
          }),
        );
        const { status, stderr } = spawnSync(
          process.execPath,
          [
            fileURLToPath(new URL('./lesson-media.mjs', import.meta.url)),
            ...['answer', folder, answerFile],
          ],
          { encoding: 'utf8' },
        );
        assert.equal(status, 1);
        assert.match(stderr, /not in the form the packet shows/);
        assert.equal(existsSync(join(folder, 'newcomer.json')), false);
      } finally {
        rmSync(folder, { recursive: true });
      }
    });
  }
});
