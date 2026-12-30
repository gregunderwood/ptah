import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  describeUnmatchedProofs,
  listDeckMedia,
  listPicturesToCrop,
  renderDeck,
} from './deck.mjs';
import { escapeHtml } from './html-text.mjs';
import { buildStoryboard } from './storyboard.mjs';
import { renderTerminalComment } from './terminal-session.mjs';
import {
  combineEvidence,
  readEvidenceFromComments,
} from './evidence-comments.mjs';
import {
  API_ITEM,
  HEAD,
  LESSON_DATA,
  LESSON_ITEM,
  MEDIA,
  OLD_COMMIT,
  PLAN,
  RED_GREEN_ITEM,
  TERMINAL_ITEM,
  TERMINAL_SESSION,
  WALKTHROUGH_ITEM,
  buildCommentsAnsweredAs,
  buildInputs,
} from './storyboard-fixtures.mjs';

function buildStoryboardForPage(overrides = {}, lessonItem = LESSON_ITEM) {
  const inputs = buildInputs(overrides);
  return buildStoryboard({
    ...inputs,
    evidence: combineEvidence(
      [lessonItem, WALKTHROUGH_ITEM, API_ITEM, RED_GREEN_ITEM].filter(Boolean),
      readEvidenceFromComments(inputs.comments),
      HEAD,
    ),
    evidenceData: {
      ...inputs.evidenceData,
      [LESSON_ITEM.files.data]: LESSON_DATA,
    },
  });
}

function renderPage(storyboard) {
  return renderDeck(storyboard)['index.html'];
}

function renderEdited(editStoryboard) {
  const storyboard = structuredClone(buildStoryboardForPage());
  editStoryboard(storyboard);
  return renderPage(storyboard);
}

function buildTerminalPage(sessionChanges) {
  const session = { ...TERMINAL_SESSION, ...sessionChanges };
  const comment = renderTerminalComment({
    session,
    planItem: { proves: 'The package is made.' },
    commit: HEAD.slice(0, 7),
    mediaUrl: MEDIA,
  });
  const [item] = readEvidenceFromComments([{ body: comment }]);
  const inputs = buildInputs();
  return renderPage(
    buildStoryboard({
      ...inputs,
      evidence: [item],
      evidenceData: { ...inputs.evidenceData, [item.files.data]: session },
    }),
  );
}

function findPart(page, heading) {
  const start = page.indexOf(`>${heading}</h3>`);
  assert.notEqual(start, -1, `no part headed ${heading}`);
  const end = page.indexOf('<h3', start);
  return page.slice(start, end === -1 ? page.length : end);
}

function listHeadings(page) {
  return [...page.matchAll(/<h([123])[^>]*>([^<]+)</g)].map(
    ([, level, text]) => `${level} ${text}`,
  );
}

function findScene(storyboard, sceneId) {
  return storyboard.scenes.find((scene) => scene.id === sceneId);
}

describe('the lesson at the top of the page', () => {
  const page = renderPage(buildStoryboardForPage());
  const beforeProof = page.slice(0, page.indexOf('id="proof"'));

  it('comes before the proof, with its own picture and controls', () => {
    assert.match(beforeProof, /<h1>Configure a node from its page<\/h1>/);
    assert.match(beforeProof, /Watch the two-minute lesson/);
    assert.ok(
      beforeProof.includes(
        `<video id="lesson" controls playsinline preload="metadata" poster="${MEDIA}/configure-a-node.poster.png" src="${MEDIA}/configure-a-node.mp4"`,
      ),
    );
    assert.doesNotMatch(beforeProof, /<video[^>]* muted/);
  });

  it('has a button for the start, each step and what to do when it goes wrong', () => {
    const buttons = [
      ...beforeProof.matchAll(/data-start="([^"]+)">([^<]+)</g),
    ].map(([, start, label]) => [start, label]);
    assert.deepEqual(buttons, [
      ['0.00', '0:00 Start'],
      ['30.50', '0:30 1. Choose a level'],
      ['62.00', '1:02 2. Send it'],
      ['90.00', '1:30 If something goes wrong'],
    ]);
  });

  it('says plainly what does not work yet, when the lesson does', () => {
    const notice = renderEdited(({ lesson }) => {
      lesson.notYet = {
        lead: 'Not switched on yet.',
        detail: 'The button stays off for now.',
      };
    });
    assert.match(
      notice,
      /<div class="notice"><p><strong>Not switched on yet\.<\/strong> The button stays off for now\./,
    );
  });

  it('gives the plan’s reason when there is no lesson', () => {
    const plan = {
      ...PLAN,
      lesson: { whyNone: 'Nothing a person does changes.' },
    };
    const withoutLesson = renderPage(buildStoryboardForPage({ plan }, null));
    assert.match(
      withoutLesson,
      /<strong>No lesson\.<\/strong> Nothing a person does changes\./,
    );
    assert.doesNotMatch(withoutLesson, /id="lesson"/);
  });

  it('opens an older pull request on the proof, saying it was planned without a lesson', () => {
    const older = structuredClone(buildStoryboardForPage({}, null));
    delete older.lesson;
    for (const scene of older.scenes) delete scene.pageText;
    const olderPage = renderPage(older);
    assert.match(olderPage, /No lesson\.<\/strong> .*planned without one/);
    assert.match(olderPage, /<h2 id="proof">Proof for reviewers<\/h2>/);
    assert.doesNotMatch(olderPage, /Watch for this/);
  });
});

describe('the proof below it', () => {
  const storyboard = buildStoryboardForPage();
  const page = renderPage(storyboard);

  it('tells the story, shows the evidence, then the rules, the checks, the review and what is next', () => {
    assert.deepEqual(listHeadings(page), [
      '1 Configure a node from its page',
      '2 Proof for reviewers',
      '3 What changes',
      '3 The node page shows each line with its cut-off level',
      `3 ${findScene(storyboard, 'node-configuration').onScreen}`,
      `3 ${findScene(storyboard, 'configuration-api').onScreen}`,
      '3 The refusal spec fails before the fix',
      '3 What keeps it safe',
      '3 What was checked',
      '3 What review found',
      '3 What comes next',
      '3 Not captured',
    ]);
  });

  it('shows before beside after, each opening its full-size picture', () => {
    const shots = findPart(
      page,
      'The node page shows each line with its cut-off level',
    );
    for (const name of [
      'desktop-before',
      'phone-before',
      'desktop-after',
      'phone-after',
    ]) {
      const url = `${MEDIA}/nodes-sample-node-${name}.png`;
      assert.ok(shots.includes(`<a href="${url}"><img src="${url}"`), name);
    }
    assert.match(shots, /<div class="shots desktop pair">/);
  });

  it('never draws an empty frame for a picture the evidence lacks', () => {
    const withoutPhoneBefore = renderEdited((edited) => {
      findScene(
        edited,
        'pr-screenshots-nodes-sample-node',
      ).content.phone.before = null;
    });
    assert.equal([...withoutPhoneBefore.matchAll(/<img /g)].length, 3);
    assert.ok(!withoutPhoneBefore.includes('src=""'));
  });

  it('plays a recording muted, without repeating its chapters as pictures', () => {
    const recording = findPart(
      page,
      findScene(storyboard, 'node-configuration').onScreen,
    );
    assert.match(recording, /<video controls muted playsinline/);
    assert.ok(recording.includes(`src="${WALKTHROUGH_ITEM.files.mp4}"`));
    assert.ok(recording.includes(`href="${WALKTHROUGH_ITEM.files.player}"`));
    assert.match(recording, /Plays without sound/);
    assert.doesNotMatch(recording, /<img /);
  });

  it('shows a walkthrough’s stills when it has no video', () => {
    const withoutVideo = renderEdited((edited) => {
      findScene(edited, 'node-configuration').content.video = null;
    });
    assert.ok(
      withoutVideo.includes(`src="${WALKTHROUGH_ITEM.files.stills[2]}"`),
    );
  });

  it('says beside a safety rule that it is not proven, and which proof is only planned', () => {
    const safety = findPart(page, 'What keeps it safe');
    assert.match(
      safety,
      /No contact line is claimed unless the operator saw it/,
    );
    assert.match(
      safety,
      /operator saw it[^<]* <strong class="unproven">Not proven yet\.<\/strong>/,
    );
    assert.match(
      safety,
      /node-configurations\.service\.spec\.ts, <strong class="unproven">planned, and not proven at head</,
    );
    assert.doesNotMatch(safety, /Where it is proven/);
    assert.match(safety, /host-four bench run, the bench run on host-four/);
    const proven = renderEdited((edited) => {
      const { content } = findScene(edited, 'nothing-sent-unseen');
      content.isProven = true;
      content.proofs = content.proofs.filter(({ shownBy }) => shownBy);
    });
    assert.doesNotMatch(
      findPart(proven, 'What keeps it safe'),
      /unproven|not proven/,
    );
  });

  it('tells the presenter, not the reader, which proofs no capture shows', () => {
    assert.deepEqual(describeUnmatchedProofs(storyboard), [
      'Safety item nothing-sent-unseen names node-configurations.service.spec.ts, which no capture on the PR shows, so the page says it is planned and not proven.',
    ]);
  });

  it('leaves out a proof the draft already explains, so it is printed once', () => {
    const explained = structuredClone(storyboard);
    explained.unprovenProofs = [
      {
        proof: 'node-configurations.service.spec.ts',
        problems: ['it is not at the path named'],
      },
    ];
    assert.deepEqual(describeUnmatchedProofs(explained), []);
  });

  it('names what was captured before head, and whether it has changed since', () => {
    assert.match(
      page,
      /Captured earlier, and something they show has changed since: configuration-api at <code>0ld0000<\/code>/,
    );
    const inputs = buildInputs();
    const current = renderPage(
      buildStoryboard({
        ...inputs,
        evidence: [API_ITEM],
        changedFilesSinceCapture: { [OLD_COMMIT]: ['docs/Showcase.md'] },
      }),
    );
    assert.match(
      current,
      /and nothing they show has changed since: configuration-api/,
    );
  });

  it('says once that everything was captured at head, when it was', () => {
    const atHead = renderPage(
      buildStoryboard({ ...buildInputs(), evidence: [RED_GREEN_ITEM] }),
    );
    assert.match(
      atHead,
      /Everything here was captured at <code>abc1234<\/code>/,
    );
  });

  it('says an unexpected status in the API table', () => {
    assert.ok(page.includes('<td>400, expected 409</td>'));
  });

  it('links the gate’s run and the pull request', () => {
    assert.match(
      findPart(page, 'What was checked'),
      /<a href="https:\/\/github.com\/owner\/repo\/actions\/runs\/1\/job\/2">See the run<\/a>/,
    );
    assert.match(page, /Back to the pull request<\/a>/);
  });

  it('says a review stopped at the cap', () => {
    const capped = renderEdited((edited) => {
      findScene(edited, 'verified').content.reviewNote =
        'Review stopped at the round-3 cap';
    });
    assert.match(
      findPart(capped, 'What was checked'),
      /Review stopped at the round-3 cap\. Its last findings were fixed/,
    );
  });

  it('refuses a storyboard edited past twelve words in a heading', () => {
    assert.throws(
      () =>
        renderEdited((edited) => {
          edited.scenes[0].onScreen = 'word '.repeat(13).trim();
        }),
      /more than 12 words on screen: problem/,
    );
  });

  it('shows a crop the presenter points at in place of the pair', () => {
    const cropped = renderEdited((edited) => {
      findScene(edited, 'pr-screenshots-nodes-sample-node').content.focus = {
        url: 'crops/nodes-sample-node-card.png',
        alt: 'The Configuration card',
        label: 'After: the Configuration card',
      };
    });
    const shots = findPart(
      cropped,
      'The node page shows each line with its cut-off level',
    );
    assert.match(shots, /After: the Configuration card/);
    assert.equal([...shots.matchAll(/<img /g)].length, 2);
  });

  it('shows the part that changed, the same on both sides, with each whole page behind it', () => {
    const changedArea = { x: 300, y: 600, width: 400, height: 200 };
    const cropped = renderEdited((edited) => {
      Object.assign(
        findScene(edited, 'pr-screenshots-nodes-sample-node').content.desktop,
        {
          changedAreas: [changedArea],
          sizes: {
            before: { width: 1200, height: 1500 },
            after: { width: 1200, height: 1800 },
          },
        },
      );
    });

    const windows = [
      ...cropped.matchAll(
        /<a class="crop" style="([^"]+)" href="([^"]+)"><img style="([^"]+)"/g,
      ),
    ];
    assert.equal(windows.length, 2);
    const [before, after] = windows;
    assert.equal(before[1], after[1]);
    assert.equal(before[3], after[3]);
    assert.equal(before[1], 'aspect-ratio:400/200;max-width:400px');
    assert.equal(before[3], 'width:300.000%;left:-75.000%;top:-300.000%');
    assert.ok(before[2].endsWith('-desktop-before.png'));
    assert.match(cropped, /Before, the part that changed/);
  });

  it('takes the presenter’s own area, or the whole page, over the one it found', () => {
    const renderWithCrop = (crop) =>
      renderEdited((edited) => {
        const { content } = findScene(
          edited,
          'pr-screenshots-nodes-sample-node',
        );
        const size = { width: 1200, height: 1500 };
        content.desktop.changedAreas = [
          { x: 0, y: 0, width: 400, height: 200 },
        ];
        content.desktop.sizes = { before: size, after: size };
        content.crop = crop;
      });

    assert.match(
      renderWithCrop({ desktop: { x: 0, y: 0, width: 500, height: 100 } }),
      /aspect-ratio:500\/100/,
    );
    for (const wholePage of [
      null,
      { desktop: null },
      { desktop: null, phone: null },
    ]) {
      assert.doesNotMatch(renderWithCrop(wholePage), /class="crop"/);
    }
  });

  function buildWithChangedAreas(count) {
    const edited = structuredClone(storyboard);
    const size = { width: 1200, height: 5000 };
    Object.assign(
      findScene(edited, 'pr-screenshots-nodes-sample-node').content.desktop,
      {
        changedAreas: Array.from({ length: count }, (unused, index) => ({
          x: 0,
          y: 1000 * index,
          width: 400,
          height: 200,
        })),
        sizes: { before: size, after: size },
      },
    );
    return edited;
  }

  it('shows each part when a page changed in two places', () => {
    const shown = renderPage(buildWithChangedAreas(2));

    assert.equal([...shown.matchAll(/class="crop"/g)].length, 4);
    for (const caption of [
      'Before, part 1 of the 2 that changed',
      'After, part 1 of the 2 that changed',
      'Before, part 2 of the 2 that changed',
      'After, part 2 of the 2 that changed',
    ]) {
      assert.ok(shown.includes(caption), caption);
    }
  });

  it('shows the whole page, saying so, when it changed in too many places', () => {
    const scattered = buildWithChangedAreas(5);
    const shown = renderPage(scattered);

    assert.doesNotMatch(shown, /class="crop"/);
    assert.match(shown, /Before, the whole page, which changed in 5 places/);
    assert.ok(
      listPicturesToCrop(scattered).some(
        ({ sceneId }) => sceneId === 'pr-screenshots-nodes-sample-node',
      ),
    );
  });

  it('lists a recording’s chapters out of sight until asked for', () => {
    assert.match(
      findPart(page, findScene(storyboard, 'node-configuration').onScreen),
      /<details><summary>Chapters<\/summary>\n<ol>\n<li>0:00 /,
    );
  });

  it('opens a recording on its first picture', () => {
    assert.ok(page.includes(`poster="${WALKTHROUGH_ITEM.files.stills[0]}"`));
  });

  it('says how much of a cut recording it shows, with all of it one click away', () => {
    const cut = buildTerminalPage({
      seconds: 147,
      marks: {
        captions: [],
        timelapses: [],
        cut: { startMilliseconds: 130_000, stopMilliseconds: 138_200 },
      },
      isStillFromStart: true,
    });

    assert.match(
      cut,
      /Shows 8\.2 s of a 147\.0 s recording\. <a href="[^"]+\/terminal\.whole\.mp4">Watch all of it<\/a>/,
    );
    assert.match(cut, /poster="[^"]+terminal\.png"/);
  });

  it('never opens an older recording on how it ends', () => {
    assert.doesNotMatch(buildTerminalPage({}), /poster="[^"]+terminal\.png"/);
  });

  it('says which images were made elsewhere, apart from what was captured', () => {
    const madeElsewhere = renderEdited((edited) => {
      const scene = findScene(edited, 'pr-screenshots-nodes-sample-node');
      Object.assign(scene.evidence[0], {
        isReadyMade: true,
        isStale: true,
        isCapturedAtHead: false,
        commit: '0ddc0de',
      });
    });
    assert.match(
      madeElsewhere,
      /Made elsewhere, not captured by ptah: pr-screenshots \(posted at 0ddc0de, and what it shows may have changed since\)/,
    );
    assert.doesNotMatch(
      madeElsewhere,
      /Captured earlier[^.]*pr-screenshots|Everything here was captured/,
    );
  });

  it('never says ready-made images were captured at head when there is nothing else', () => {
    const onlyMadeElsewhere = renderEdited((edited) => {
      const scene = findScene(edited, 'pr-screenshots-nodes-sample-node');
      Object.assign(scene.evidence[0], {
        isReadyMade: true,
        isStale: false,
        isCapturedAtHead: true,
        commit: HEAD,
      });
      edited.scenes = [edited.scenes[0], scene];
      edited.lesson = { whyNone: null };
    });
    assert.match(
      onlyMadeElsewhere,
      /Made elsewhere, not captured by ptah: pr-screenshots \(posted at/,
    );
    assert.doesNotMatch(
      onlyMadeElsewhere,
      /captured at <code>|Captured earlier/,
    );
  });

  it('labels ready-made images as made elsewhere, whole, cropped or alone', () => {
    const renderShots = (change) =>
      findPart(
        renderEdited((edited) => {
          const { content } = findScene(
            edited,
            'pr-screenshots-nodes-sample-node',
          );
          Object.assign(content, { isReadyMade: true, ...change });
        }),
        'The node page shows each line with its cut-off level',
      );
    const whole = renderShots({});
    assert.match(whole, />Before, made elsewhere</);
    assert.match(whole, />After, made elsewhere, on a phone</);
    const focus = { url: 'crops/a.png', alt: 'A card', label: 'After: a card' };
    assert.match(renderShots({ focus }), />After: a card, made elsewhere</);
    const alone = renderShots({ hasBefore: false });
    assert.match(alone, />Made elsewhere</);
    assert.doesNotMatch(alone, /As it is now/);
  });

  it('escapes markup in what it shows', () => {
    assert.equal(escapeHtml('<b> & </b>'), '&lt;b&gt; &amp; &lt;/b&gt;');
    const page = renderEdited((edited) => {
      edited.title = 'Show <script> tags';
    });
    assert.match(page, /<h1>Show &lt;script&gt; tags<\/h1>/);
  });
});

describe('what review found', () => {
  function renderReview(comments) {
    return findPart(
      renderPage(buildStoryboardForPage({ comments })),
      'What review found',
    );
  }

  it('gives each finding with its answer', () => {
    assert.match(
      renderReview(buildCommentsAnsweredAs('**Important, partly fixed.**')),
      /<strong>Partly fixed:<\/strong> The card now reads the revision from the node's state\./,
    );
    assert.match(
      renderReview(buildCommentsAnsweredAs('**Important, left.**')),
      /<strong>Left:<\/strong>/,
    );
  });

  it('says so when a finding has no answer', () => {
    const comments = buildInputs().comments.filter(
      (comment) => comment.id !== 3,
    );
    assert.match(renderReview(comments), /The answer is not on the PR\./);
  });
});

describe('a terminal recording', () => {
  function buildTerminalStoryboard(files) {
    return buildStoryboard(
      buildInputs({
        evidence: [{ ...TERMINAL_ITEM, files }],
        evidenceData: { [TERMINAL_ITEM.files.data]: TERMINAL_SESSION },
      }),
    );
  }

  it('plays muted, with its command and how it ended', () => {
    const page = renderPage(buildTerminalStoryboard(TERMINAL_ITEM.files));
    assert.match(
      page,
      new RegExp(`<video controls muted[^>]+src="${TERMINAL_ITEM.files.mp4}"`),
    );
    assert.match(page, /<code>\$ tools\/agent-update.sh --dry-run<\/code>/);
    assert.match(page, /Exited 0/);
  });

  it('shows the still and the end of the transcript when there is no video', () => {
    const page = renderPage(
      buildTerminalStoryboard({ ...TERMINAL_ITEM.files, mp4: undefined }),
    );
    assert.doesNotMatch(page, /<video/);
    assert.ok(page.includes(`src="${TERMINAL_ITEM.files.poster}"`));
    assert.match(
      page,
      /<pre>\$ tools\/agent-update.sh --dry-run\nnow 1.3.0<\/pre>/,
    );
  });
});

describe('the media the page needs', () => {
  it('lists each file once, the lesson’s first', () => {
    const media = listDeckMedia(buildStoryboardForPage());
    assert.deepEqual(
      media.slice(0, 2).map(({ url }) => url),
      [`${MEDIA}/configure-a-node.poster.png`, `${MEDIA}/configure-a-node.mp4`],
    );
    assert.equal(media.filter(({ role }) => role === 'video').length, 2);
    assert.equal(new Set(media.map(({ url }) => url)).size, media.length);
  });

  it('names a picture shrunk to fit until it is cropped', () => {
    const storyboard = structuredClone(buildStoryboardForPage());
    const listSceneIds = () =>
      listPicturesToCrop(storyboard).map(({ sceneId }) => sceneId);
    assert.deepEqual(listSceneIds(), ['pr-screenshots-nodes-sample-node']);
    findScene(storyboard, 'pr-screenshots-nodes-sample-node').content.focus =
      {};
    assert.deepEqual(listSceneIds(), []);
  });
});
