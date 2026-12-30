import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { addNote } from './notes.mjs';
import { PAGES } from './pages.mjs';

const NOT_FOUND = 404;
const SEE_OTHER = 303;
const NOTES_PATH = '/notes';
const webPort = Number(process.env.PTAH_WEB_PORT ?? 8610);

function renderPage(request, response) {
  const renderBody = PAGES[request.url];
  if (!renderBody) {
    response.writeHead(NOT_FOUND).end('Not found');
    return;
  }
  response
    .writeHead(200, { 'Content-Type': 'text/html' })
    .end(`<!doctype html><title>Fixture notes</title>${renderBody()}`);
}

async function addNoteFromForm(request, response) {
  let body = '';
  for await (const chunk of request) body += chunk;
  addNote(new URLSearchParams(body).get('title') ?? '');
  response.writeHead(SEE_OTHER, { Location: NOTES_PATH }).end();
}

function isNoteBeingAdded(request) {
  return request.method === 'POST' && request.url === NOTES_PATH;
}

function answerRequest(request, response) {
  if (isNoteBeingAdded(request)) return addNoteFromForm(request, response);
  renderPage(request, response);
}

// The closing page reads PTAH_CLOCK, and copying it here lets ptah say so.
if (process.env.PTAH_CLOCK) {
  writeFileSync(process.env.PTAH_CLOCK_CONFIRMATION, process.env.PTAH_CLOCK);
}

createServer(answerRequest).listen(webPort, () =>
  console.log(`Fixture notes on http://localhost:${webPort}/`),
);
