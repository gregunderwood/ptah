import { NOTES } from './notes.mjs';

for (const note of NOTES) {
  console.log(`${note.isDone ? '[x]' : '[ ]'} ${note.title}`);
}
console.log(`${NOTES.length} notes`);
