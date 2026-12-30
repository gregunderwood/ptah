const CLOSED_FROM = new Date('2027-01-01T00:00:00Z');
const HEAD =
  '<meta name="viewport" content="width=device-width"><style>:root { color-scheme: light dark } @media (prefers-color-scheme: dark) { h1::after { content: " in the dark" } }</style>';
const SHOW_BROWSER_DATE =
  '<script>document.querySelector("time").textContent = new Date().toISOString().slice(0, 10)</script>';

function readServerClock() {
  return process.env.PTAH_CLOCK ? new Date(process.env.PTAH_CLOCK) : new Date();
}

export function renderClosingPage() {
  const isClosed = readServerClock() >= CLOSED_FROM;
  const notice = isClosed
    ? 'The notes closed on 1 January 2027.'
    : 'The notes close on 1 January 2027.';
  return `${HEAD}<h1>Closing</h1><p>${notice}</p><p>Your browser says it is <time></time>.</p>${SHOW_BROWSER_DATE}`;
}
