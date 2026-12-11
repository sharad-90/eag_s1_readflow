// Pure article-metrics and text cleaning helpers (usable in both browser & Node tests).

/**
 * Count words in a string.
 * @param {string} text
 * @returns {number}
 */
export function countWords(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

/**
 * Estimate reading time in minutes (rounded up, minimum 1 min if non-empty).
 * @param {number} wordCount
 * @param {number} wpm
 * @returns {number}
 */
export function estimateReadingMinutes(wordCount, wpm = 230) {
  if (!wordCount || wordCount <= 0) return 0;
  return Math.max(1, Math.ceil(wordCount / Math.max(100, wpm)));
}

/**
 * Normalize an array of extracted blocks into clean article metadata.
 * @param {{ title?: string, byline?: string, url?: string, blocks?: Array<{ type: string, text: string }> }} raw
 */
export function buildArticleModel(raw = {}) {
  const blocks = (raw.blocks || [])
    .map((b) => ({
      type: b.type || 'p',
      text: String(b.text || '').replace(/\s+/g, ' ').trim()
    }))
    .filter((b) => b.text.length > 0);

  const plainText = blocks.map((b) => b.text).join('\n\n');
  const wordCount = countWords(plainText);
  return {
    title: String(raw.title || 'Untitled Article').trim(),
    byline: String(raw.byline || '').trim(),
    url: String(raw.url || '').trim(),
    blocks,
    plainText,
    wordCount,
    readingMinutes: estimateReadingMinutes(wordCount)
  };
}
