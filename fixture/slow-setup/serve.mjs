import { createServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';

const SETUP_MILLISECONDS = 4000;
const box = { name: 'bench-box', status: 'pending' };

function serveApi() {
  createServer((request, response) =>
    response
      .writeHead(200, { 'Content-Type': 'application/json' })
      .end(JSON.stringify([box])),
  ).listen(Number(process.env.PTAH_SERVER_PORT));
}

async function admitBox() {
  await sleep(SETUP_MILLISECONDS);
  box.status = 'admitted';
}

function servePages() {
  createServer((request, response) =>
    response
      .writeHead(200, { 'Content-Type': 'text/html' })
      .end(`<!doctype html><title>Boxes</title><p>${box.name}: ${box.status}`),
  ).listen(Number(process.env.PTAH_WEB_PORT));
}

serveApi();
await admitBox();
servePages();
