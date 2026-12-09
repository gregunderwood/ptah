import {
  caption,
  click,
  emphasis,
  scene,
  type,
  waitFor,
  walkthrough,
} from 'ptah/walkthrough';

const NEW_NOTE = 'Mend the trellis';

const newNoteField = (page) => page.getByLabel('New note');
const addNoteButton = (page) => page.getByRole('button', { name: 'Add note' });
const notesList = (page) => page.getByRole('list');
const lastNote = (page) => page.getByRole('listitem').last();

walkthrough({
  name: 'add-note',
  title: 'Adding a note',
  startAt: '/notes',
  scenes: [
    scene('Write the note', 'A new note is typed under the list.', [
      caption('A note goes in the field under the list.'),
      type(newNoteField, NEW_NOTE),
    ]),
    scene('Add it', 'The note joins the list and stays there.', [
      caption('Adding it puts it at the end of the list.'),
      click(addNoteButton),
      waitFor(lastNote, NEW_NOTE),
      emphasis(notesList),
    ]),
  ],
});
