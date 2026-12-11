// Bionic Reading text formatter: bolds the initial fixation prefix of each word.

/**
 * Compute how many leading letters of a word should be bolded.
 * @param {number} len
 * @returns {number}
 */
export function getBionicPrefixLength(len) {
  if (len <= 1) return 1;
  if (len <= 3) return 1;
  if (len <= 5) return 2;
  if (len <= 8) return 3;
  if (len <= 11) return 4;
  return Math.ceil(len * 0.42);
}

/**
 * Escape HTML special characters safely.
 * @param {string} str
 * @returns {string}
 */
export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Convert a plain text string into HTML with bionic <strong> prefixes.
 * Preserves whitespace and punctuation safely without injecting raw HTML.
 * @param {string} text
 * @returns {string}
 */
export function toBionicHtml(text) {
  if (!text) return '';
  return String(text).replace(/(\p{L}+)/gu, (word) => {
    const n = getBionicPrefixLength(word.length);
    const head = escapeHtml(word.slice(0, n));
    const tail = escapeHtml(word.slice(n));
    return `<strong class="rf-bionic">${head}</strong>${tail}`;
  });
}
