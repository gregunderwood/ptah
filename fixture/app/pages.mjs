import { NOTES } from './notes.mjs';
import { renderSettingsPage } from './settings-page.mjs';

export const PAGES = {
  '/': () => '<h1>Fixture notes</h1><p><a href="/notes">See the notes</a></p>',
  '/notes': () =>
    `<h1>Notes</h1><ul>${NOTES.map((note) => `<li>${note.title}</li>`).join('')}</ul>`,
  '/settings': renderSettingsPage,
};
