// The presentation: one page that opens on the lesson, with the reviewer's proof below it under its own heading.

import { DECK_STYLES } from './deck-styles.mjs';
import { escapeAttribute, escapeHtml } from './html-text.mjs';
import { splitSentences } from './markdown-text.mjs';
import { ANSWER_LABELS, UNANSWERED_TEXT } from './review-rounds.mjs';
import {
  INTRODUCES_VIDEO,
  MADE_ELSEWHERE,
  ON_SCREEN_WORDS_AT_MOST,
  describeExchangeStatus,
  describeReadyMadePosting,
  findWordyScenes,
  isPlannedProof,
  shortenCommit,
} from './storyboard.mjs';
import { FRAME_SIZE } from './video-encoding.mjs';
import { formatSeconds } from './terminal-session.mjs';
import { formatClock } from './walkthrough-media.mjs';
import { FORM_FACTORS } from '../lib/full-page-screenshot.mjs';

export const DECK_PAGE_FILE = 'index.html';
export const DECK_STYLESHEET_FILE = 'deck.css';
// The folder beside the page that holds the presenter's crops, uploaded with it.
export const CROPS_FOLDER = 'crops';
const CHANGED_PARTS_SHOWN_AT_MOST = 3;

const LESSON_ID = 'lesson';
const LESSON_PROBLEM_ID = 'lesson-problem';
const PROOF_ID = 'proof';
const SECONDS_PER_MINUTE = 60;
const WIDTHS_ON_PAGE = { pair: 546, alone: 1112 };
const COUNTS_IN_WORDS = { 1: 'one', 2: 'two', 3: 'three' };
const START_CHAPTER = 'outcome';
const TROUBLE_CHAPTER = 'trouble';
const STEP_CHAPTER = /^step-/;

const PROOF_RENDERERS = {
  screenshots: renderScreenshots,
  walkthrough: renderRecording,
  chapter: renderChapter,
  terminal: renderRecording,
  'api-examples': renderApiExamples,
  'red-green': renderRedGreen,
};

const PICTURE_TO_CROP_FINDERS = {
  screenshots: findScreenshotToCrop,
  terminal: findRecordingToCrop,
};

export function renderDeck(storyboard) {
  assertOnScreenWordLimit(storyboard);
  return {
    [DECK_PAGE_FILE]: renderPage(storyboard),
    [DECK_STYLESHEET_FILE]: DECK_STYLES,
  };
}

function assertOnScreenWordLimit(storyboard) {
  const wordyScenes = findWordyScenes(storyboard);
  if (wordyScenes.length === 0) return;
  throw new Error(
    `these scenes have more than ${ON_SCREEN_WORDS_AT_MOST} words on screen: ${wordyScenes.map((scene) => scene.id).join(', ')}`,
  );
}

function renderPage(storyboard) {
  return joinLines([
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(storyboard.title)}: PR ${storyboard.pullRequest}</title>`,
    `<link rel="stylesheet" href="${DECK_STYLESHEET_FILE}">`,
    '</head>',
    '<body>',
    '<main>',
    `<h1>${escapeHtml(storyboard.title)}</h1>`,
    ...renderLesson(storyboard.lesson),
    ...renderProof(storyboard),
    '</main>',
    `<script>${JUMP_SCRIPT}</script>`,
    '</body>',
    '</html>',
    '',
  ]);
}

function renderLesson(lesson) {
  if (!lesson?.video) return renderNoLesson(lesson);
  return [
    `<p class="lead">Watch the ${describeMinutes(lesson.durationSeconds)} lesson to see how it works. The proof for reviewers is <a href="#${PROOF_ID}">below it</a>.</p>`,
    `<video id="${LESSON_ID}" controls playsinline preload="metadata" poster="${escapeAttribute(lesson.poster)}" src="${escapeAttribute(lesson.video)}" aria-label="${escapeAttribute(`The lesson: ${lesson.title}`)}"></video>`,
    `<p class="facts" id="${LESSON_PROBLEM_ID}" role="alert" hidden>The lesson could not be played here. <a href="${escapeAttribute(lesson.video)}">Open the video by itself</a>.</p>`,
    '<div class="jumps" role="group" aria-label="Jump to a part of the lesson">',
    ...lesson.chapters.flatMap(renderJump),
    '</div>',
    ...(lesson.notYet ? [renderNotice(lesson.notYet)] : []),
  ];
}

export function describeMinutes(seconds) {
  const minutes = Math.max(1, Math.round(seconds / SECONDS_PER_MINUTE));
  return `${COUNTS_IN_WORDS[minutes] ?? minutes}-minute`;
}

// Only what a viewer comes back for: the start, each step, and what to do when it goes wrong.
function renderJump({ key, title, seconds }) {
  const isWorthAButton =
    [START_CHAPTER, TROUBLE_CHAPTER].includes(key) || STEP_CHAPTER.test(key);
  if (!isWorthAButton) return [];
  const label = key === START_CHAPTER ? 'Start' : title;
  return [
    `<button type="button" data-start="${seconds.toFixed(2)}">${formatClock(seconds)} ${escapeHtml(label)}</button>`,
  ];
}

function renderNoLesson(lesson) {
  const why =
    lesson?.whyNone ??
    'This pull request was planned without one, so the page opens on what changed and the proof.';
  return [renderNotice({ lead: 'No lesson.', detail: why })];
}

function renderNotice({ lead, detail }) {
  return `<div class="notice"><p><strong>${escapeHtml(lead)}</strong> ${escapeHtml(detail ?? '')}</p></div>`;
}

function renderProof(storyboard) {
  const scenesOf = (...layouts) =>
    storyboard.scenes.filter((scene) => layouts.includes(scene.layout));
  return [
    `<h2 id="${PROOF_ID}">Proof for reviewers</h2>`,
    `<p class="lead">${describeCaptures(storyboard)} Select a picture to open it full size.</p>`,
    ...renderStory(scenesOf('statement')),
    ...renderEvidence(storyboard.scenes),
    ...renderSafety(scenesOf('safety')),
    ...renderChecks(scenesOf('verified')),
    ...renderReview(scenesOf('review')),
    ...renderNext(scenesOf('next')),
    ...renderNotCaptured(storyboard.leftOut),
    `<p class="back"><a href="${escapeAttribute(storyboard.url)}">Back to the pull request</a></p>`,
  ];
}

// The page speaks for the pull request's head, so anything captured before it is named.
function describeCaptures(storyboard) {
  const head = `<code>${shortenCommit(storyboard.head)}</code>`;
  const references = listCaptureReferences(storyboard);
  const readyMade = references.filter(({ isReadyMade }) => isReadyMade);
  const captured = references.filter(({ isReadyMade }) => !isReadyMade);
  const earlier = captured.filter(({ isCapturedAtHead }) => !isCapturedAtHead);
  if (references.length === 0) {
    return `The pull request’s current head is ${head}.`;
  }
  if (earlier.length === 0 && readyMade.length === 0) {
    return `Everything here was captured at ${head}, the pull request’s current head.`;
  }
  return [
    `The pull request’s current head is ${head}.`,
    describeEarlierCaptures(
      earlier.filter(({ isStale }) => !isStale),
      'and nothing they show has changed since',
    ),
    describeEarlierCaptures(
      earlier.filter(({ isStale }) => isStale),
      'and something they show has changed since',
    ),
    describeReadyMade(readyMade),
  ]
    .filter(Boolean)
    .join(' ');
}

function listCaptureReferences({ scenes, lesson }) {
  const references = scenes
    .filter(({ layout }) => PROOF_RENDERERS[layout])
    .flatMap((scene) => scene.evidence);
  if (lesson?.video) references.unshift({ id: LESSON_ID, ...lesson });
  return [
    ...new Map(
      references.map((reference) => [reference.id, reference]),
    ).values(),
  ];
}

function describeEarlierCaptures(references, whatChanged) {
  if (references.length === 0) return '';
  const names = references
    .map(({ id, commit }) => `${id} at <code>${shortenCommit(commit)}</code>`)
    .join(', ');
  return `Captured earlier, ${whatChanged}: ${names}.`;
}

function describeReadyMade(references) {
  if (references.length === 0) return '';
  const names = references
    .map(
      (reference) =>
        `${escapeHtml(reference.id)} (${describeReadyMadePosting(reference)})`,
    )
    .join(', ');
  return `Made elsewhere, not captured by ptah: ${names}.`;
}

function renderStory(scenes) {
  if (scenes.length === 0) return [];
  return ['<h3>What changes</h3>', ...scenes.map((scene) => renderText(scene))];
}

function renderText(scene) {
  return `<p>${escapeHtml(readPageText(scene))}</p>`;
}

// The narration of an older storyboard was written to be spoken before its video plays.
function readPageText(scene) {
  return (scene.pageText ?? scene.narration).replace(INTRODUCES_VIDEO, '');
}

function renderEvidence(scenes) {
  const shownScenes = scenes.filter(
    (scene) =>
      PROOF_RENDERERS[scene.layout] && !isShownByItsVideo(scene, scenes),
  );
  return shownScenes.flatMap((scene, index) => {
    const isSamePart = shownScenes[index - 1]?.onScreen === scene.onScreen;
    return [
      ...(isSamePart ? [] : renderHeading(scene)),
      ...PROOF_RENDERERS[scene.layout](scene),
    ];
  });
}

// A chapter's still repeats a moment of the video above it.
function isShownByItsVideo(scene, scenes) {
  if (scene.layout !== 'chapter') return false;
  return scenes.some(
    (candidate) =>
      candidate.layout === 'walkthrough' &&
      candidate.content.video &&
      candidate.evidence[0]?.id === scene.evidence[0]?.id,
  );
}

function renderHeading(scene) {
  const text = readPageText(scene);
  const [firstSentence, ...rest] = splitSentences(text);
  const isHeadingRepeated =
    firstSentence?.replace(/[.!?]$/, '') === scene.onScreen;
  const paragraph = isHeadingRepeated ? rest.join(' ') : text;
  return [
    `<h3 id="${scene.id}">${escapeHtml(scene.onScreen)}</h3>`,
    ...(paragraph ? [`<p>${escapeHtml(paragraph)}</p>`] : []),
  ];
}

function renderScreenshots({ content }) {
  if (content.focus) return renderFocusedScreenshots(content);
  const sides = content.hasBefore
    ? [
        ['before', labelShot('Before', content)],
        ['after', labelShot('After', content)],
      ]
    : [['after', content.isReadyMade ? 'Made elsewhere' : 'As it is now']];
  return Object.keys(FORM_FACTORS).flatMap((formFactor) =>
    listShownParts(content, formFactor).flatMap((part) =>
      renderFigures(
        formFactor,
        sides.map(([side, label]) => ({
          url: content[formFactor][side],
          caption: [
            label,
            ...(formFactor === 'phone' ? ['on a phone'] : []),
            ...(part.description ? [part.description] : []),
          ].join(', '),
          alt: `${content.page} at ${formFactor} width, ${side}`,
          crop: describeCrop(part.area, content[formFactor].sizes?.[side]),
        })),
      ),
    ),
  );
}

// The presenter's area wins over the ones found by comparing the two pictures, and null there shows the whole page.
export function listShownParts(content, formFactor) {
  const wholePage = { area: null, description: null };
  const canPlaceAnArea = Boolean(content[formFactor].sizes);
  if (content.crop === null || !canPlaceAnArea) return [wholePage];
  const chosenArea = content.crop?.[formFactor];
  if (chosenArea)
    return [{ area: chosenArea, description: 'part of the page' }];
  const { changedAreas = [] } = content[formFactor];
  if (chosenArea === null || changedAreas.length === 0) return [wholePage];
  if (changedAreas.length > CHANGED_PARTS_SHOWN_AT_MOST) {
    return [
      {
        area: null,
        description: `the whole page, which changed in ${changedAreas.length} places`,
      },
    ];
  }
  if (changedAreas.length === 1) {
    return [{ area: changedAreas[0], description: 'the part that changed' }];
  }
  return changedAreas.map((area, index) => ({
    area,
    description: `part ${index + 1} of the ${changedAreas.length} that changed`,
  }));
}

function describeCrop(area, size) {
  return area && size ? { area, size } : null;
}

function labelShot(label, { isReadyMade }) {
  return isReadyMade ? `${label}, ${MADE_ELSEWHERE}` : label;
}

function renderFocusedScreenshots(content) {
  const { focus, phone, page } = content;
  return [
    ...renderFigures('desktop', [
      {
        url: focus.url,
        caption: labelShot(focus.label, content),
        alt: focus.alt,
      },
    ]),
    ...renderFigures('phone', [
      {
        url: phone.after,
        caption: labelShot('On a phone', content),
        alt: `${page} at phone width, after`,
      },
    ]),
  ];
}

function renderFigures(formFactor, figures) {
  const shownFigures = figures.filter(({ url }) => url);
  if (shownFigures.length === 0) return [];
  const isPair = shownFigures.length > 1;
  const isCropped = shownFigures.some(({ crop }) => crop);
  const isWide = shownFigures.some(
    ({ crop }) => crop?.area.width > WIDTHS_ON_PAGE.pair,
  );
  return [
    `<div class="shots ${formFactor}${isPair ? ' pair' : ''}${isWide ? ' wide' : ''}${isCropped ? ' cropped' : ''}">`,
    ...shownFigures.map(renderFigure),
    '</div>',
  ];
}

// The whole picture, moved under a window the size of the area, so both sides show exactly the same part.
function renderCroppedFigure({ url, caption, alt, crop: { area, size } }) {
  const frameStyle = `aspect-ratio:${area.width}/${area.height};max-width:${area.width}px`;
  const pictureStyle = [
    `width:${describeShare(size.width, area.width)}`,
    `left:${describeShare(-area.x, area.width)}`,
    `top:${describeShare(-area.y, area.height)}`,
  ].join(';');
  return `<figure><figcaption>${escapeHtml(caption)}</figcaption><a class="crop" style="${frameStyle}" href="${escapeAttribute(url)}"><img style="${pictureStyle}" src="${escapeAttribute(url)}" alt="${escapeAttribute(alt)}" loading="lazy"></a></figure>`;
}

function describeShare(length, whole) {
  return `${((length / whole) * 100).toFixed(3)}%`;
}

function renderFigure(figure) {
  if (figure.crop) return renderCroppedFigure(figure);
  const { url, caption, alt } = figure;
  return `<figure><figcaption>${escapeHtml(caption)}</figcaption><a href="${escapeAttribute(url)}"><img src="${escapeAttribute(url)}" alt="${escapeAttribute(alt)}" loading="lazy"></a></figure>`;
}

function renderChapter({ content }) {
  return [
    ...renderFigures('desktop', [
      {
        url: content.still,
        caption: `${formatClock(content.startsAt)} into the recording`,
        alt: `${content.title}, from the walkthrough`,
      },
    ]),
    ...renderPlayerLink(content.player),
  ];
}

// Muted, since only the lesson is there to be listened to.
function renderRecording(scene) {
  const { content } = scene;
  const media = content.video
    ? [
        `<video controls muted playsinline preload="metadata"${isStillShown(content) ? ` poster="${escapeAttribute(content.picture)}"` : ''} src="${escapeAttribute(content.video)}" aria-label="${escapeAttribute(scene.onScreen)}"></video>`,
      ]
    : renderFigures('desktop', [
        { url: content.picture, caption: 'A still', alt: scene.onScreen },
      ]);
  return [
    ...media,
    ...(!content.video && content.transcript
      ? [`<pre>${escapeHtml(content.transcript)}</pre>`]
      : []),
    ...renderRecordingFacts(content),
    ...renderChapters(content),
  ];
}

// An older recording's picture is how it ends, which a video must not open on.
function isStillShown({ picture, isPictureTheEnd }) {
  return Boolean(picture) && (!isPictureTheEnd || isPresentersCrop(picture));
}

function isPresentersCrop(picture) {
  return picture.startsWith(`${CROPS_FOLDER}/`);
}

function renderChapters({ video, chapters = [] }) {
  if (!video || chapters.length === 0) return [];
  return [
    '<details><summary>Chapters</summary>',
    '<ol>',
    ...chapters.map(
      ({ title, seconds }) =>
        `<li>${formatClock(seconds)} ${escapeHtml(title)}</li>`,
    ),
    '</ol></details>',
  ];
}

function describeCutRecording({ whole, shownSeconds, seconds }) {
  if (!whole) return '';
  return `Shows ${formatSeconds(shownSeconds)} of a ${formatSeconds(seconds)} recording. <a href="${escapeAttribute(whole)}">Watch all of it</a>`;
}

function renderRecordingFacts(content) {
  const masked = content.maskedCredentials ?? [];
  const facts = [
    content.video ? 'Plays without sound' : '',
    describeCutRecording(content),
    content.command ? `<code>$ ${escapeHtml(content.command)}</code>` : '',
    Number.isInteger(content.exitCode) ? `Exited ${content.exitCode}` : '',
    masked.length > 0 ? `${escapeHtml(masked.join(', '))} masked` : '',
    content.player
      ? `<a href="${escapeAttribute(content.player)}">Open it in the player</a>`
      : '',
  ].filter(Boolean);
  return facts.length === 0
    ? []
    : [`<p class="facts">${facts.join(' · ')}</p>`];
}

function renderPlayerLink(playerUrl) {
  if (!playerUrl) return [];
  return [
    `<p class="facts"><a href="${escapeAttribute(playerUrl)}">Watch it in the player</a></p>`,
  ];
}

function renderApiExamples({ content }) {
  return renderTable(
    [
      'Request',
      'Call',
      `Before, <code>${shortenCommit(content.base)}</code>`,
      `After, <code>${shortenCommit(content.head)}</code>`,
    ],
    content.requests.map((request) => [
      escapeHtml(request.name),
      `<code>${request.method} ${escapeHtml(request.path)}</code>`,
      escapeHtml(describeExchangeStatus(request.before)),
      escapeHtml(describeAfterStatus(request)),
    ]),
  );
}

function describeAfterStatus(request) {
  const status = describeExchangeStatus(request.after);
  if (request.isAsExpected) return status;
  return `${status}, expected ${request.expectStatus}`;
}

function renderRedGreen({ content }) {
  return renderTable(
    [
      'Test',
      `Before, <code>${shortenCommit(content.base)}</code>`,
      `After, <code>${shortenCommit(content.head)}</code>`,
    ],
    content.specs.map((spec) => [
      `<code>${escapeHtml(spec.spec)}</code>`,
      escapeHtml(spec.base),
      escapeHtml(spec.head),
    ]),
  );
}

function renderSafety(scenes) {
  if (scenes.length === 0) return [];
  return [
    '<h3>What keeps it safe</h3>',
    ...renderTable(
      ['Rule', 'Proof'],
      scenes.map(({ content }) => [
        renderRule(content),
        `<ul>${content.proofs.map(renderSafetyProof).join('')}</ul>`,
      ]),
    ),
  ];
}

function renderRule({ invariant, isProven, isFailed }) {
  if (isProven) return escapeHtml(invariant);
  const verdict = isFailed ? 'Proof failed.' : 'Not proven yet.';
  return `${escapeHtml(invariant)} <strong class="unproven">${verdict}</strong>`;
}

// The plan names each rule's proof before the work, so one no capture shows is only a plan.
function renderSafetyProof(proof) {
  return `<li>${escapeHtml(proof.proof)}, ${renderProofStatus(proof)}</li>`;
}

function renderProofStatus({ shownBy, failedBy }) {
  if (failedBy) {
    return `<strong class="unproven">failed: ${escapeHtml(failedBy)}</strong>`;
  }
  if (shownBy) return escapeHtml(shownBy);
  return '<strong class="unproven">planned, and no capture shows it</strong>';
}

// Printed for the presenter rather than shown to the reader, who can do nothing about it. One the PR has some evidence for is printed with why instead.
export function describeUnmatchedProofs(storyboard) {
  const explained = (storyboard.unprovenProofs ?? []).map(({ proof }) => proof);
  return storyboard.scenes
    .filter(({ layout }) => layout === 'safety')
    .flatMap(({ id, content }) =>
      content.proofs
        .filter(isPlannedProof)
        .filter(({ proof }) => !explained.includes(proof))
        .map(
          ({ proof }) =>
            `Safety item ${id} names ${proof}, which no capture on the PR shows, so the page says it is planned and not proven.`,
        ),
    );
}

function renderChecks(scenes) {
  if (scenes.length === 0) return [];
  const [{ content }] = scenes;
  const checks = scenes.flatMap((scene) => scene.content.checks);
  return [
    '<h3>What was checked</h3>',
    '<ul>',
    ...(content.gate ? [renderGate(content)] : []),
    ...(content.reviewNote
      ? [
          `<li>${escapeHtml(content.reviewNote)}. Its last findings were fixed, but no later round reviewed the fixes.</li>`,
        ]
      : []),
    ...checks.map(renderCheck),
    '</ul>',
  ];
}

function renderGate({ gate, gateUrl }) {
  const link = gateUrl
    ? ` <a href="${escapeAttribute(gateUrl)}">See the run</a>`
    : '';
  return `<li>${escapeHtml(gate)}${link}</li>`;
}

function renderCheck({ lead, detail, isBench }) {
  const bench = isBench ? ' <strong>(bench run)</strong>' : '';
  return `<li><strong>${escapeHtml(lead)}.</strong>${detail ? ` ${escapeHtml(detail)}` : ''}${bench}</li>`;
}

function renderReview(scenes) {
  if (scenes.length === 0) return [];
  return [
    '<h3>What review found</h3>',
    `<p>${escapeHtml(scenes[0].onScreen)}.</p>`,
    '<ul>',
    ...scenes.flatMap((scene) => scene.content.findings).map(renderFinding),
    '</ul>',
  ];
}

function renderFinding(finding) {
  const label = ANSWER_LABELS[finding.outcome];
  const answer = label
    ? `<strong>${label}:</strong> ${escapeHtml(finding.fix)}`
    : UNANSWERED_TEXT;
  return `<li><strong>${escapeHtml(finding.rating)}, round ${finding.round}.</strong> ${escapeHtml(finding.problem)} ${answer}</li>`;
}

function renderNext(scenes) {
  if (scenes.length === 0) return [];
  return [
    '<h3>What comes next</h3>',
    '<ul>',
    ...scenes
      .flatMap((scene) => scene.content.steps)
      .map((step) => `<li>${escapeHtml(step)}</li>`),
    '</ul>',
  ];
}

function renderNotCaptured(leftOut) {
  if (leftOut.length === 0) return [];
  return [
    '<h3>Not captured</h3>',
    '<ul>',
    ...leftOut.map(
      ({ id, reason }) =>
        `<li><code>${escapeHtml(id)}</code>: ${escapeHtml(reason)}.</li>`,
    ),
    '</ul>',
  ];
}

function renderTable(headings, rows) {
  const renderRow = (cells, cellTag) =>
    `<tr>${cells.map((cell) => `<${cellTag}>${cell}</${cellTag}>`).join('')}</tr>`;
  return [
    '<div class="scroll"><table>',
    `<thead>${renderRow(headings, 'th')}</thead>`,
    '<tbody>',
    ...rows.map((cells) => renderRow(cells, 'td')),
    '</tbody></table></div>',
  ];
}

function joinLines(lines) {
  return lines.join('\n');
}

export function listDeckMedia(storyboard) {
  const media = [
    ...listLessonMedia(storyboard.lesson),
    ...storyboard.scenes.flatMap(listSceneMedia),
  ];
  const seenUrls = new Set();
  return media.filter(({ url }) => {
    if (!url || seenUrls.has(url)) return false;
    seenUrls.add(url);
    return true;
  });
}

function listLessonMedia(lesson) {
  if (!lesson?.video) return [];
  return [describeImage(lesson.poster), { url: lesson.video, role: 'video' }];
}

const SCENE_MEDIA_LISTERS = {
  screenshots: ({ desktop, phone, focus }) =>
    [desktop.before, phone.before, desktop.after, phone.after, focus?.url].map(
      describeImage,
    ),
  walkthrough: listRecordingMedia,
  terminal: listRecordingMedia,
  chapter: ({ still }) => [describeImage(still)],
};

function listSceneMedia({ layout, content }) {
  return SCENE_MEDIA_LISTERS[layout]?.(content) ?? [];
}

function listRecordingMedia({ picture, video }) {
  return [describeImage(picture), { url: video, role: 'video' }];
}

function describeImage(url) {
  return { url, role: 'image' };
}

// Every full-page shot and terminal recording is shrunk to the page's width until the presenter points it at a crop.
export function listPicturesToCrop(storyboard) {
  return storyboard.scenes.flatMap((scene) => {
    const picture = PICTURE_TO_CROP_FINDERS[scene.layout]?.(scene.content);
    return picture?.url ? [{ sceneId: scene.id, ...picture }] : [];
  });
}

function findScreenshotToCrop(content) {
  if (content.focus || isShownCropped(content, 'desktop')) return null;
  const shownWidth = content.hasBefore
    ? WIDTHS_ON_PAGE.pair
    : WIDTHS_ON_PAGE.alone;
  return {
    name: 'the desktop screenshot',
    url: content.desktop.after ?? content.desktop.before,
    cropField: 'focus',
    drawnPercent: describePercent(shownWidth, FORM_FACTORS.desktop.width),
  };
}

function isShownCropped(content, formFactor) {
  return listShownParts(content, formFactor).every(({ area }) => area);
}

function findRecordingToCrop(content) {
  if (!content.picture || isPresentersCrop(content.picture)) {
    return null;
  }
  return {
    name: 'the terminal recording',
    url: content.picture,
    cropField: 'picture',
    drawnPercent: describePercent(WIDTHS_ON_PAGE.alone, FRAME_SIZE.width),
  };
}

function describePercent(shownWidth, pictureWidth) {
  return Math.round((shownWidth / pictureWidth) * 100);
}

const JUMP_SCRIPT = `
const lesson = document.getElementById('${LESSON_ID}');
const showProblem = () => {
  document.getElementById('${LESSON_PROBLEM_ID}').hidden = false;
};
lesson?.addEventListener('error', showProblem);
if (lesson?.error) showProblem();
for (const button of document.querySelectorAll('.jumps button')) {
  button.addEventListener('click', () => {
    lesson.currentTime = Number(button.dataset.start);
    lesson.play().catch((problem) => {
      if (problem.name !== 'AbortError') showProblem();
    });
    lesson.scrollIntoView({ block: 'nearest' });
  });
}
`;
