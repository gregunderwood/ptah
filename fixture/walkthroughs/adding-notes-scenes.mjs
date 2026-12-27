import {
  caption,
  click,
  emphasis,
  scene,
  type,
  waitFor,
} from 'ptah/walkthrough';

const newNoteField = (page) => page.getByLabel('New note');
const addNoteButton = (page) => page.getByRole('button', { name: 'Add note' });
const notesList = (page) => page.getByRole('list');
const lastNote = (page) => page.getByRole('listitem').last();

function addingNote({ note, beforeTyping, beforeAdding, isRepeat }) {
  return scene(
    `Add “${note}”`,
    'A note is typed under the list and joins its end.',
    [
      caption(beforeTyping),
      type(newNoteField, note),
      ...(beforeAdding ? [caption(beforeAdding)] : []),
      click(addNoteButton),
      waitFor(lastNote, note),
      emphasis(notesList),
    ],
    { fast: isRepeat },
  );
}

// The same action four times, so the last three can be marked as repeats to play fast.
export function listAddingNotesScenes({ areRepeatsFast }) {
  return [
    addingNote({
      note: 'Mend the trellis',
      beforeTyping: 'A new note is typed in the field under the list.',
      beforeAdding: 'Adding it puts it at the end of the list.',
      isRepeat: false,
    }),
    addingNote({
      note: 'Sow the beans',
      beforeTyping:
        'The beans go in once the trellis is up, so they come next.',
      isRepeat: areRepeatsFast,
    }),
    addingNote({
      note: 'Net the peas',
      beforeTyping: 'The peas need a net before the birds find them.',
      beforeAdding:
        'It is the third note added today, and the list still shows every one.',
      isRepeat: areRepeatsFast,
    }),
    addingNote({
      note: 'Oil the shears',
      beforeTyping: 'The shears are oiled last, when the cutting is done.',
      isRepeat: areRepeatsFast,
    }),
  ];
}
