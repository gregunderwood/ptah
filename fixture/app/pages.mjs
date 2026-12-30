import { renderClosingPage } from './closing-page.mjs';
import { NOTES } from './notes.mjs';
import { renderSettingsPage } from './settings-page.mjs';

const ADD_NOTE_FORM =
  '<form method="post" action="/notes"><label>New note <input name="title"></label> <button>Add note</button></form>';

function escapeHtml(text) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

export const PAGES = {
  '/': () => '<h1>Fixture notes</h1><p><a href="/notes">See the notes</a></p>',
  '/notes': () =>
    `<h1>Notes</h1><ul>${NOTES.map((note) => `<li>${escapeHtml(note.title)}</li>`).join('')}</ul>${ADD_NOTE_FORM}`,
  '/settings': renderSettingsPage,
  '/closing': renderClosingPage,
};
