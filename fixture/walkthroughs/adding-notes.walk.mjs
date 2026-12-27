import { walkthrough } from 'ptah/walkthrough';
import { listAddingNotesScenes } from './adding-notes-scenes.mjs';

walkthrough({
  name: 'adding-notes',
  title: 'Adding four notes, the repeats played fast',
  startAt: '/notes',
  scenes: listAddingNotesScenes({ areRepeatsFast: true }),
});
