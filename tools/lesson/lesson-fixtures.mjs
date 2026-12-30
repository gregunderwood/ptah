// A small valid lesson for the specs, with any part replaced.

import { line, outline, press, step, typeText } from './lesson-script.mjs';

export const findField = (page) => page.getByLabel('New note');
export const findButton = (page) => page.getByRole('button');

export function buildLessonScript(changes = {}) {
  return {
    name: 'add-a-note',
    title: 'Add a note',
    startAt: '/notes',
    outcome: 'You will learn how to add a note.',
    words: [
      {
        word: 'A note',
        meaning: 'One thing to remember.',
        say: 'A note is one thing to remember.',
      },
    ],
    overview: 'Two steps. Type it. Add it.',
    steps: [
      step('Type it', 'under the list', [
        line('Type the note here.', [
          typeText(findField, 'Mend', { at: 'note' }),
        ]),
      ]),
      step('Add it', 'and see it', [
        line('Press Add note.', [press(findButton)]),
        line('There it is.', [outline(findField, { at: 'There' })]),
      ]),
    ],
    trouble: [line('If nothing is added, type it again.')],
    recap: 'Type it. Add it.',
    ...changes,
  };
}
