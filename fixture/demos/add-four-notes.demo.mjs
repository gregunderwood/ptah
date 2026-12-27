import { walkthrough } from 'ptah/walkthrough';
import { listAddingNotesScenes } from '../walkthroughs/adding-notes-scenes.mjs';

walkthrough({
  name: 'add-four-notes',
  title: 'Adding four notes, each at normal speed',
  startAt: '/notes',
  scenes: listAddingNotesScenes({ areRepeatsFast: false }),
});
