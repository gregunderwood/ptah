import {
  caption,
  click,
  emphasis,
  scene,
  type,
  walkthrough,
} from 'ptah/walkthrough';

const newNoteField = (page) => page.getByLabel('New note');
const addNoteButton = (page) => page.getByRole('button', { name: 'Add note' });
const lastNote = (page) => page.getByRole('listitem').last();
const CLOSE = { zoom: true };

walkthrough({
  name: 'closer-look',
  title: 'Adding a note, up close',
  startAt: '/notes',
  scenes: [
    scene('Add a note', 'The picture moves in on each step.', [
      caption('The note is typed under the list.', CLOSE),
      type(newNoteField, 'Mend the trellis', CLOSE),
      click(addNoteButton, CLOSE),
      caption('It joins the end of the list.'),
      emphasis(lastNote, CLOSE),
    ]),
  ],
});
