// The pictures a lesson shows between the app's own screens: its title, a word to know, a list of steps, a notice and a drawn terminal.

import { escapeHtml } from '../showcase/html-text.mjs';
import { PAGE_SIZE } from './lesson-timeline.mjs';

const CARD_BODIES = {
  title: renderTitle,
  word: renderWord,
  steps: renderSteps,
  notice: renderNotice,
  terminal: renderTerminal,
};

const TERMINAL_STATES = { typed: 1, answered: 2 };
const TYPING_BLOCK = '<span class="block"></span>';

// state is how much of the card has appeared: list items shown, or how far a command has got.
export function renderCard(card, state) {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><style>${CARD_STYLES}</style><body class="${card.kind}-card">${CARD_BODIES[card.kind](card, state)}</body></html>`;
}

function renderTitle({ title, subtitle }) {
  return `<h1>${escapeHtml(title)}</h1><p class="subtitle">${escapeHtml(subtitle)}</p>`;
}

function renderWord({ word, meaning, boxes }) {
  const heading = `<h2>${escapeHtml(word)}</h2>`;
  if (boxes.length === 0) {
    return `${heading}<p class="meaning">${escapeHtml(meaning)}</p>`;
  }
  const drawnBoxes = boxes
    .map(
      ({ name, does, isMain }) =>
        `<div class="box${isMain ? ' main' : ''}">${escapeHtml(name)}<small>${escapeHtml(does)}</small></div>`,
    )
    .join('<div class="link"></div>');
  return `${heading}<p class="meaning short">${escapeHtml(meaning)}</p><div class="boxes">${drawnBoxes}</div>`;
}

function renderSteps({ title, items }, shownCount) {
  const drawnItems = items
    .map(
      (item, index) =>
        `<li class="${index < shownCount ? '' : 'waiting'}"><b>${index + 1}</b><div>${escapeHtml(item.title)}${renderHint(item.hint)}</div></li>`,
    )
    .join('');
  return `<h2>${escapeHtml(title)}</h2><ol class="${items.length > 3 ? 'long' : ''}">${drawnItems}</ol>`;
}

function renderHint(hint) {
  return hint ? `<small>${escapeHtml(hint)}</small>` : '';
}

function renderNotice({ title, lead, detail }) {
  return `<h2>${escapeHtml(title)}</h2><div class="notice">${escapeHtml(lead)}${renderHint(detail)}</div>`;
}

function renderTerminal({ title, prompt, command, output }, state) {
  const typed =
    state >= TERMINAL_STATES.typed ? escapeHtml(command) : TYPING_BLOCK;
  const answered =
    state >= TERMINAL_STATES.answered ? `\n${escapeHtml(output)}` : '';
  return `<h2 class="terminal-title">${escapeHtml(title)}</h2><pre><span class="prompt">${escapeHtml(prompt)}</span> ${typed}${answered}</pre>`;
}

const CARD_STYLES = `
*{box-sizing:border-box;margin:0;padding:0}
body{width:${PAGE_SIZE.width}px;height:${PAGE_SIZE.height}px;padding:0 110px;display:flex;flex-direction:column;justify-content:center;font-family:Inter,"Noto Sans",sans-serif;background:#f4f6fb;color:#14213a}
h1{font-size:66px;line-height:1.1;letter-spacing:-1px;text-wrap:balance}
h2{font-size:46px;line-height:1.15;margin-bottom:34px}
small{display:block;font-size:27px;font-weight:400;color:#4b5a78;margin-top:4px}
.title-card{background:#0b3d91;color:#fff}
.subtitle{font-size:32px;color:#cfdcf7;margin-top:22px}
.meaning{font-size:40px;line-height:1.4}
.meaning.short{font-size:32px;margin-bottom:44px}
ol{list-style:none}
li,.notice{display:flex;align-items:center;gap:30px;font-size:38px;margin:14px 0;padding:18px 28px;border-radius:18px;background:#fff;box-shadow:0 2px 10px #0b3d9118}
.notice{display:block;line-height:1.35}
.notice small{margin-top:12px;line-height:1.4}
.long li{font-size:30px;margin:8px 0;padding:10px 24px}
.long small{font-size:22px}
li b{width:62px;height:62px;border-radius:50%;background:#0b57d0;color:#fff;display:flex;align-items:center;justify-content:center;flex:none}
.long b{width:48px;height:48px}
.waiting{visibility:hidden}
.boxes{display:flex;align-items:center}
.box{flex:0 1 300px;min-height:190px;padding:20px 16px;border:4px solid #c3cfe6;border-radius:20px;background:#fff;display:flex;flex-direction:column;justify-content:center;text-align:center;font-size:31px;font-weight:600}
.box small{font-size:23px;margin-top:8px}
.box.main{border-color:#0b57d0;background:#e4edff}
.link{flex:1;min-width:24px;height:5px;background:#0b57d0;margin:0 12px}
.terminal-title{font-size:34px;margin-bottom:22px}
pre{min-height:300px;padding:34px 38px;border-radius:18px;background:#10151f;color:#e6ebf5;font:29px/1.6 "DejaVu Sans Mono",monospace;white-space:pre-wrap;overflow-wrap:anywhere}
.prompt{color:#7ee2a0}
.block{display:inline-block;width:17px;height:33px;vertical-align:-6px;background:#e6ebf5}
`;
