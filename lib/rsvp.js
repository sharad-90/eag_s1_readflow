// RSVP (Rapid Serial Visual Presentation) tokenizer, ORP calculator, and timing engine.

/**
 * Compute the Optimal Recognition Point (ORP) character index for a word.
 * The eye naturally fixates slightly left of center.
 * @param {string} word
 * @returns {number}
 */
export function getOrpIndex(word) {
  const cleanLen = word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').length || word.length;
  if (cleanLen <= 1) return 0;
  if (cleanLen <= 5) return 1;
  if (cleanLen <= 9) return 2;
  if (cleanLen <= 13) return 3;
  return 4;
}

/**
 * Split a word into { before, focus, after } around the ORP letter.
 * @param {string} word
 * @returns {{ before: string, focus: string, after: string, orpIndex: number }}
 */
export function splitWordForOrp(word) {
  if (!word) return { before: '', focus: '', after: '', orpIndex: 0 };
  const leadMatch = word.match(/^[^\p{L}\p{N}]+/u);
  const leadOffset = leadMatch ? leadMatch[0].length : 0;
  const idx = Math.min(leadOffset + getOrpIndex(word), Math.max(0, word.length - 1));
  return {
    before: word.slice(0, idx),
    focus: word.charAt(idx),
    after: word.slice(idx + 1),
    orpIndex: idx
  };
}

/**
 * Calculate display duration in milliseconds for a single word at the given WPM.
 * Adds natural micro-pauses for long words and punctuation.
 * @param {string} word
 * @param {number} wpm
 * @returns {number}
 */
export function getWordDelayMs(word, wpm = 300) {
  const clampedWpm = Math.max(100, Math.min(1200, Number(wpm) || 300));
  const baseMs = 60000 / clampedWpm;
  if (!word) return baseMs;

  let multiplier = 1.0;
  if (/[.!?]["'”’)\]]*$/.test(word)) {
    multiplier = 2.1;
  } else if (/[,;:]["'”’)\]]*$/.test(word)) {
    multiplier = 1.45;
  } else if (word.length >= 11) {
    multiplier = 1.3;
  } else if (word.length >= 8) {
    multiplier = 1.15;
  }
  return Math.round(baseMs * multiplier);
}

/**
 * Tokenize text into RSVP tokens, recording sentence start indices for easy rewind/skip.
 * @param {string} text
 * @returns {{ words: string[], sentenceStarts: number[] }}
 */
export function tokenizeForRsvp(text) {
  const normalized = String(text || '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .trim();
  if (!normalized) return { words: [], sentenceStarts: [] };

  const words = normalized.split(/\s+/).filter(Boolean);
  const sentenceStarts = [0];
  for (let i = 0; i < words.length - 1; i++) {
    if (/[.!?]["'”’)\]]*$/.test(words[i])) {
      sentenceStarts.push(i + 1);
    }
  }
  return { words, sentenceStarts };
}

/**
 * Find the previous or next sentence start index relative to current word index.
 * @param {number[]} sentenceStarts
 * @param {number} currentIndex
 * @param {'prev'|'next'} direction
 * @returns {number}
 */
export function jumpSentence(sentenceStarts, currentIndex, direction) {
  if (!sentenceStarts || sentenceStarts.length === 0) return 0;
  if (direction === 'next') {
    const next = sentenceStarts.find((idx) => idx > currentIndex);
    return next !== undefined ? next : sentenceStarts[sentenceStarts.length - 1];
  }
  // prev: jump to start of current sentence if > 2 words into it, otherwise previous sentence
  let target = 0;
  for (const idx of sentenceStarts) {
    if (idx < currentIndex - 1) {
      target = idx;
    } else {
      break;
    }
  }
  return target;
}
