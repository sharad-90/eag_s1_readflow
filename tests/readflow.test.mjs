import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getOrpIndex,
  splitWordForOrp,
  getWordDelayMs,
  tokenizeForRsvp,
  jumpSentence
} from '../lib/rsvp.js';
import { getBionicPrefixLength, toBionicHtml } from '../lib/bionic.js';
import { generateComprehensionQuiz } from '../lib/quiz.js';
import { countWords, estimateReadingMinutes, buildArticleModel } from '../lib/extractor.js';

test('RSVP ORP index and splitting', () => {
  assert.equal(getOrpIndex('a'), 0);
  assert.equal(getOrpIndex('hello'), 1);
  assert.equal(getOrpIndex('reading'), 2);
  assert.equal(getOrpIndex('comprehension'), 3);

  const split = splitWordForOrp('"reading"');
  assert.equal(split.before + split.focus + split.after, '"reading"');
  assert.equal(split.focus, 'a');
});

test('RSVP timing adds pauses on punctuation and long words', () => {
  const normal = getWordDelayMs('cat', 300);
  const comma = getWordDelayMs('cat,', 300);
  const period = getWordDelayMs('cat.', 300);
  const longWord = getWordDelayMs('internationalization', 300);

  assert.equal(normal, 200);
  assert.ok(comma > normal);
  assert.ok(period > comma);
  assert.ok(longWord > normal);
});

test('RSVP tokenizer tracks sentence starts and jumps cleanly', () => {
  const { words, sentenceStarts } = tokenizeForRsvp(
    'First sentence here. Second sentence follows! Third one?'
  );
  assert.equal(words.length, 8);
  assert.deepEqual(sentenceStarts, [0, 3, 6]);
  assert.equal(jumpSentence(sentenceStarts, 1, 'next'), 3);
  assert.equal(jumpSentence(sentenceStarts, 5, 'prev'), 3);
  assert.equal(jumpSentence(sentenceStarts, 3, 'prev'), 0);
});

test('Bionic formatter bolds prefixes and escapes raw HTML safely', () => {
  assert.equal(getBionicPrefixLength(1), 1);
  assert.equal(getBionicPrefixLength(5), 2);
  assert.equal(getBionicPrefixLength(8), 3);

  const html = toBionicHtml('Fast <script> reading');
  assert.ok(html.includes('<strong class="rf-bionic">Fa</strong>st'));
  assert.ok(!html.includes('<script>'));
});

test('Article model computes word count and reading time', () => {
  assert.equal(countWords('one two three'), 3);
  assert.equal(estimateReadingMinutes(460, 230), 2);
  const model = buildArticleModel({
    title: '  Deep Work  ',
    blocks: [{ type: 'p', text: 'Focus is a superpower in modern engineering.' }]
  });
  assert.equal(model.title, 'Deep Work');
  assert.equal(model.wordCount, 7);
  assert.equal(model.readingMinutes, 1);
});

test('Comprehension quiz generates valid 4-option questions from article text', () => {
  const sample = [
    'Photosynthesis converts sunlight into chemical energy inside plant chloroplasts every single day.',
    'Chlorophyll molecules absorb blue and red wavelengths while reflecting green light back to observers.',
    'Glucose produced during photosynthesis fuels cellular respiration and structural growth across ecosystems.',
    'Atmospheric oxygen released by photosynthesis sustains aerobic organisms throughout terrestrial and marine habitats.',
    'Scientists study photosynthesis efficiency to improve agricultural yields and renewable bioenergy systems.'
  ].join(' ');

  const quiz = generateComprehensionQuiz(sample, 3);
  assert.ok(quiz.length >= 2);
  for (const q of quiz) {
    assert.ok(q.prompt.includes('______'));
    assert.equal(q.options.length, 4);
    assert.ok(q.options.includes(q.answer));
  }
});
