import { caption, click, emphasis, scene, walkthrough } from 'ptah/walkthrough';

const seeTheNotes = (page) => page.getByRole('link', { name: 'See the notes' });
const notesList = (page) => page.getByRole('list');

walkthrough({
  name: 'notes-tour',
  title: 'Finding the notes',
  startAt: '/',
  scenes: [
    scene('Open the notes', 'The home page links to every note.', [
      caption('The home page has one link, to the notes.'),
      click(seeTheNotes, { navigates: true }),
    ]),
    scene('Read them', 'Each note is listed on its own line.', [
      caption('Every note is here, one to a line.'),
      emphasis(notesList),
    ]),
  ],
});
