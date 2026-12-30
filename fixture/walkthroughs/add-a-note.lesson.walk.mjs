import {
  lesson,
  line,
  outline,
  press,
  runCommand,
  step,
  typeText,
} from 'ptah/lesson';

const notesLink = (page) => page.getByRole('link', { name: 'See the notes' });
const notesList = (page) => page.getByRole('list');
const newNoteField = (page) => page.getByLabel('New note');
const addNoteButton = (page) => page.getByRole('button', { name: 'Add note' });
const lastNote = (page) => page.getByRole('listitem').last();

lesson({
  name: 'add-a-note',
  title: 'Add a note to your list',
  subtitle: 'A one-minute lesson',
  startAt: '/',
  outcome:
    'In the next minute, you’ll learn how to add a note to your list, and how to check that it was saved.',
  words: [
    {
      word: 'A note',
      meaning: 'One thing to remember, on one line.',
      say: 'First, one word. A note is one thing you want to remember, written on one line.',
    },
  ],
  overview:
    'It takes two steps. Type the note. Then add it, and see it join the list.',
  steps: [
    step('Type the note', 'in the field under the list', [
      line('Start on the home page, and press See the notes.', [
        press(notesLink, { until: newNoteField }),
      ]),
      line('Here are the notes you already have.', [
        outline(notesList, { at: 'notes' }),
      ]),
      line('Under the list, type the note. We’ll type: Mend the trellis.', [
        typeText(newNoteField, 'Mend the trellis', { at: 'Mend' }),
      ]),
    ]),
    step('Add it', 'and see it join the list', [
      line('Now press Add note.', [press(addNoteButton)]),
      line('And there it is, at the end of the list.', [
        outline(lastNote, { at: 'there' }),
      ]),
      line(
        'You can check from a terminal too. This command lists every note, and the new one is last.',
        [
          runCommand('notes list', {
            title: 'In a terminal',
            at: 'command',
            output:
              'done  Water the tomatoes\nopen  Order more twine\nopen  Mend the trellis',
            outputAt: 'new',
          }),
        ],
      ),
    ]),
  ],
  trouble: [
    line(
      'If nothing is added, the field was empty. Type the note again, and press Add note.',
      [outline(newNoteField, { at: 'field' })],
    ),
  ],
  recap:
    'So: type the note. Then add it, and look for it at the end of the list.',
  recapTitle: 'To add a note',
});
