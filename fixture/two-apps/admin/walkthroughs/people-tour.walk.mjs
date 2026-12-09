import { caption, click, emphasis, scene, walkthrough } from 'ptah/walkthrough';

const peopleLink = (page) => page.getByRole('link', { name: 'People' });
const peopleTable = (page) => page.getByRole('table');

walkthrough({
  name: 'people-tour',
  title: 'Seeing who has access',
  startAt: '/',
  scenes: [
    scene('Open the people page', 'The admin home links to everyone.', [
      caption('The admin home links to the people page.'),
      click(peopleLink, { navigates: true }),
    ]),
    scene('Read the roles', 'Each person is listed with their role.', [
      caption('Everyone with access, each with their role.'),
      emphasis(peopleTable),
    ]),
  ],
});
