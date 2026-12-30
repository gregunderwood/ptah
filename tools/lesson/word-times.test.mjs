import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import {
  SAMPLES_PER_SECOND,
  findWordTimes,
  splitWords,
} from './word-times.mjs';

const LOUD = 8000;

// Stands in for a voice: a steady tone wherever something is said, and silence between.
function buildSamples(spokenParts, seconds) {
  const samples = new Int16Array(Math.round(seconds * SAMPLES_PER_SECOND));
  for (const [from, to] of spokenParts) {
    for (
      let index = Math.round(from * SAMPLES_PER_SECOND);
      index < to * SAMPLES_PER_SECOND;
      index += 1
    ) {
      samples[index] = index % 2 === 0 ? LOUD : -LOUD;
    }
  }
  return samples;
}

function findSeconds(wordTimes, word) {
  return wordTimes.find((wordTime) => wordTime.word === word).seconds;
}

describe('findWordTimes', () => {
  it('starts a sentence where the sound starts again after its pause', () => {
    const wordTimes = findWordTimes(
      'Type the note. Then press the button.',
      buildSamples(
        [
          [0.2, 1.2],
          [2, 3.2],
        ],
        3.6,
      ),
    );
    assert.equal(wordTimes.length, 7);
    assert.ok(Math.abs(findSeconds(wordTimes, 'Type') - 0.2) < 0.1);
    assert.ok(Math.abs(findSeconds(wordTimes, 'Then') - 2) < 0.1);
  });

  it('gives longer words more time', () => {
    const wordTimes = findWordTimes(
      'an extraordinarily big day',
      buildSamples([[0, 2]], 2),
    );
    const [an, extraordinarily, big, day] = wordTimes.map(
      ({ seconds }) => seconds,
    );
    assert.ok(big - extraordinarily > extraordinarily - an);
    assert.ok(big - extraordinarily > day - big);
  });

  it('keeps every word in order inside the clip, even with no pause to go by', () => {
    const wordTimes = findWordTimes(
      'One. Two. Three. Four.',
      buildSamples([[0, 2]], 2),
    );
    const seconds = wordTimes.map((wordTime) => wordTime.seconds);
    assert.deepEqual(
      [...seconds].sort((first, second) => first - second),
      seconds,
    );
    assert.ok(seconds.at(-1) < 2);
  });
});

describe('splitWords', () => {
  it('gives a number and an address the time it takes to say each part', () => {
    const weigh = (text) => splitWords(text)[0].weight;
    assert.ok(weigh('1234567890') > 4 * weigh('two'));
    assert.ok(weigh('robin@example.com') > weigh('robinexamplecom') + 1.9);
    assert.equal(weigh('done.'), weigh('done'));
  });

  it('leaves out punctuation that is not said', () => {
    assert.deepEqual(
      splitWords('Press “Add note” — now.').map(({ word }) =>
        word.replace(/\W/g, ''),
      ),
      ['Press', 'Add', 'note', 'now'],
    );
  });
});
