import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  describeReviewState,
  listHardeningFindings,
  readReviewRounds,
} from './review-rounds.mjs';

const REVIEW_ROUND_SKILL = new URL(
  '../../plugins/ptah/skills/review-round/SKILL.md',
  import.meta.url,
);
const MARKDOWN_EXAMPLE = /^( *)```markdown\n([\s\S]*?)^\1```$/gm;
const NITS_ANSWERED = '## Nits addressed\n\n1. **Fixed.** Renamed.';

function readExamples() {
  const skill = readFileSync(REVIEW_ROUND_SKILL, 'utf8');
  return [...skill.matchAll(MARKDOWN_EXAMPLE)].map(([, indent, example]) =>
    example.replaceAll(new RegExp(`^${indent}`, 'gm'), ''),
  );
}

function findExample(phrase) {
  const example = readExamples().find((candidate) =>
    candidate.includes(phrase),
  );
  assert.ok(example, `the skill has no example with "${phrase}"`);
  return example;
}

function fillRoundNumber(example, round) {
  return example.replace('ound N', `ound ${round}`);
}

function asComments(...bodies) {
  return bodies.map((body) => ({ body }));
}

function buildRound(round, ...lines) {
  return [`## Review round ${round}`, ...lines].join('\n\n');
}

const ROUND_EXAMPLE = findExample('## Review round N');
const ANSWER_EXAMPLE = findExample('## Round N addressed');
const PRIVATE_FINDING = findExample('sent to the user privately').trim();
const [, FIRST_LINE_WITH_RULINGS] = ROUND_EXAMPLE.split('\n\n');

describe('the comment shapes the review-round skill describes', () => {
  it('reads each finding below the reviewed commit and the rulings', () => {
    assert.match(FIRST_LINE_WITH_RULINGS, /^Reviewed at .* Round 1's findings/);
    const [round] = readReviewRounds(
      asComments(fillRoundNumber(ROUND_EXAMPLE, 2)),
    );
    assert.equal(round.round, 2);
    assert.equal(round.unreadReason, null);
    assert.deepEqual(
      round.findings.map((finding) => [finding.number, finding.rating]),
      [
        [1, 'blocking'],
        [2, 'important'],
        [3, 'nit'],
      ],
    );
  });

  it('pairs the example answers with the findings', () => {
    const findings = listHardeningFindings(
      asComments(
        fillRoundNumber(ROUND_EXAMPLE, 2),
        fillRoundNumber(ANSWER_EXAMPLE, 2),
      ),
    );
    assert.deepEqual(
      findings.map((finding) => finding.outcome),
      ['fixed', 'declined'],
    );
  });

  it('ends review on a round of rulings with no findings', () => {
    const state = describeReviewState(
      asComments(
        buildRound(
          2,
          FIRST_LINE_WITH_RULINGS,
          'No findings.',
          'Count: 0 blocking, 0 important, 0 nits.',
        ),
      ),
    );
    assert.equal(state.hasEnded, true);
  });

  it('ends review on rulings above nits, once the nits are answered', () => {
    const nitsRound = buildRound(
      2,
      FIRST_LINE_WITH_RULINGS,
      '1. **nit**: **A name could be clearer.** `notes.mjs:4`.',
      'Count: 0 blocking, 0 important, 1 nit.',
    );
    assert.equal(describeReviewState(asComments(nitsRound)).hasEnded, false);
    assert.equal(
      describeReviewState(asComments(nitsRound, NITS_ANSWERED)).hasEnded,
      true,
    );
  });

  it('cannot read a round whose ruling puts a rating in bold, as the skill warns', () => {
    const [round] = readReviewRounds(
      asComments(
        buildRound(
          2,
          'The **important** finding is fixed.',
          'Count: 0 blocking, 0 important, 0 nits.',
        ),
      ),
    );
    assert.match(round.unreadReason, /no such finding could be read/);
  });

  it('keeps review open for a finding held off the PR until it is answered fixed', () => {
    const lastRound = buildRound(
      3,
      PRIVATE_FINDING,
      'Count: 1 blocking, 0 important, 0 nits.',
    );
    assert.equal(describeReviewState(asComments(lastRound)).hasEnded, false);
    assert.equal(
      describeReviewState(
        asComments(lastRound, '## Round 3 addressed\n\n1. **Fixed.**'),
      ).hasEnded,
      true,
    );
  });
});
