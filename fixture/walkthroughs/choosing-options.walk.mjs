import {
  caption,
  choose,
  click,
  scene,
  waitFor,
  walkthrough,
} from 'ptah/walkthrough';

const sortChosen = (page) => page.locator('#sort-chosen');
const printSettingsButton = (page) =>
  page.getByRole('button', { name: 'Print settings' });
const printChosen = (page) => page.locator('#print-chosen');
const doneButton = (page) => page.getByRole('button', { name: 'Done' });

walkthrough({
  name: 'choosing-options',
  title: 'Choosing from native selects and a combobox',
  startAt: '/settings',
  scenes: [
    scene('Sort the notes', 'A native select on the page.', [
      caption('The notes can be sorted by title.'),
      choose('Sort notes by', 'Title'),
      waitFor(sortChosen, 'Sorted by Title'),
    ]),
    scene(
      'Print settings',
      'A native select and an ARIA combobox in a dialog.',
      [
        caption('Print settings open in a dialog.'),
        click(printSettingsButton),
        choose('Paper size', 'Large'),
        choose('Margins', 'Wide'),
        waitFor(printChosen, 'Large paper, Wide margins'),
        click(doneButton),
      ],
    ),
  ],
});
