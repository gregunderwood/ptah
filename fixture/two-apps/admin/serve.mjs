import { createServer } from 'node:http';
import { PAGES } from './pages.mjs';

const NOT_FOUND = 404;
const webPort = Number(process.env.PTAH_WEB_PORT ?? 8640);

function renderPage(request, response) {
  const renderBody = PAGES[request.url];
  if (!renderBody) {
    response.writeHead(NOT_FOUND).end('Not found');
    return;
  }
  response
    .writeHead(200, { 'Content-Type': 'text/html' })
    .end(`<!doctype html><title>Fixture admin</title>${renderBody()}`);
}

createServer(renderPage).listen(webPort, () =>
  console.log(`Fixture admin on http://localhost:${webPort}/`),
);
