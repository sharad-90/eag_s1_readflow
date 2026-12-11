// Local comprehension quiz generator: creates key-concept cloze & recall questions
// directly from an article without requiring any external API.

const STOP_WORDS = new Set([
  'about', 'above', 'after', 'again', 'against', 'all', 'almost', 'alone', 'along',
  'already', 'also', 'although', 'always', 'among', 'another', 'any', 'around',
  'because', 'been', 'before', 'being', 'below', 'between', 'both', 'cannot',
  'could', 'different', 'does', 'doing', 'done', 'down', 'during', 'each', 'either',
  'enough', 'even', 'every', 'everyone', 'everything', 'first', 'found', 'from',
  'further', 'great', 'have', 'having', 'here', 'hers', 'herself', 'himself',
  'however', 'into', 'itself', 'just', 'large', 'last', 'later', 'least', 'less',
  'little', 'made', 'make', 'making', 'many', 'maybe', 'might', 'more', 'most',
  'much', 'must', 'myself', 'never', 'next', 'none', 'nothing', 'often', 'only',
  'other', 'others', 'ours', 'ourselves', 'over', 'part', 'people', 'perhaps',
  'place', 'point', 'possible', 'rather', 'really', 'right', 'same', 'second',
  'several', 'should', 'since', 'small', 'some', 'someone', 'something', 'sometimes',
  'still', 'such', 'take', 'taken', 'than', 'that', 'their', 'theirs', 'them',
  'themselves', 'then', 'there', 'therefore', 'these', 'they', 'thing', 'things',
  'think', 'this', 'those', 'though', 'three', 'through', 'time', 'times', 'today',
  'together', 'toward', 'under', 'until', 'upon', 'used', 'using', 'very', 'want',
  'well', 'were', 'what', 'when', 'where', 'whether', 'which', 'while', 'whole',
  'whose', 'will', 'with', 'within', 'without', 'work', 'working', 'world', 'would',
  'year', 'years', 'your', 'yours', 'yourself'
]);

/**
 * Split article text into clean candidate sentences.
 * @param {string} text
 * @returns {string[]}
 */
export function splitSentences(text) {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 45 && s.length <= 240);
}

/**
 * Extract top content keywords with frequency scoring.
 * @param {string} text
 * @returns {Array<{ word: string, count: number }>}
 */
export function extractKeywords(text) {
  const freq = new Map();
  const matches = String(text || '').match(/\b[A-Za-z][a-z]{4,}\b/g) || [];
  for (const raw of matches) {
    const lower = raw.toLowerCase();
    if (STOP_WORDS.has(lower)) continue;
    freq.set(lower, (freq.get(lower) || 0) + 1);
  }
  return [...freq.entries()]
    .map(([word, count]) => ({ word, count }))
    .sort((a, b) => b.count - a.count || b.word.length - a.word.length);
}

/**
 * Deterministic shuffle using a simple seed so quiz options are varied yet testable.
 * @param {Array} items
 * @param {number} seed
 */
function deterministicShuffle(items, seed) {
  const arr = [...items];
  let s = seed || 1;
  for (let i = arr.length - 1; i > 0; i--) {
    s = (s * 1664525 + 1013904223) % 4294967296;
    const j = s % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Generate up to `count` multiple-choice comprehension questions from article text.
 * @param {string} text
 * @param {number} count
 * @returns {Array<{ id: string, prompt: string, options: string[], answer: string, sourceSentence: string }>}
 */
export function generateComprehensionQuiz(text, count = 4) {
  const sentences = splitSentences(text);
  const keywords = extractKeywords(text);
  if (sentences.length === 0 || keywords.length < 4) return [];

  const questions = [];
  const usedKeywords = new Set();
  const usedSentences = new Set();

  for (const kw of keywords) {
    if (questions.length >= count) break;
    if (usedKeywords.has(kw.word)) continue;

    const regex = new RegExp(`\\b(${kw.word})\\b`, 'i');
    const sentenceIdx = sentences.findIndex(
      (s, idx) => !usedSentences.has(idx) && regex.test(s)
    );
    if (sentenceIdx === -1) continue;

    const sentence = sentences[sentenceIdx];
    const match = sentence.match(regex);
    const exactAnswer = match ? match[1] : kw.word;
    const prompt = sentence.replace(regex, '______');

    // Pick 3 distractors from other keywords
    const distractors = keywords
      .filter((k) => k.word !== kw.word && !k.word.startsWith(kw.word.slice(0, 4)))
      .slice(0, 12)
      .map((k) => k.word);

    if (distractors.length < 3) continue;

    const pickedDistractors = deterministicShuffle(distractors, sentenceIdx + kw.count).slice(0, 3);
    // Match capitalization of the answer for clean UI
    const isCapitalized = /^[A-Z]/.test(exactAnswer);
    const formatOpt = (w) => (isCapitalized ? w.charAt(0).toUpperCase() + w.slice(1) : w.toLowerCase());

    const answerFormatted = formatOpt(exactAnswer);
    const options = deterministicShuffle(
      [answerFormatted, ...pickedDistractors.map(formatOpt)],
      sentence.length + questions.length * 17
    );

    usedKeywords.add(kw.word);
    usedSentences.add(sentenceIdx);
    questions.push({
      id: `q-${questions.length + 1}`,
      prompt,
      options,
      answer: answerFormatted,
      sourceSentence: sentence
    });
  }

  return questions;
}
