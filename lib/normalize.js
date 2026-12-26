/**
 * Title text normalization and UTF-8-safe truncation.
 *
 * A local copy of the rules in the shipped `@deepseek-ai/dsh-session-title`
 * (MIT, © DeepSeek). The plugin keeps no dependency on that package so it also
 * loads when a profile installs it as a linked directory, where a linked
 * package's own dependencies are not installed.
 */

/** Operating-system-command escape sequences, including unterminated tails. */
const OSC_SEQUENCE = /(?:\u001B\]|\u009D)(?:(?!\u0007|\u001B\\)[\s\S])*(?:\u0007|\u001B\\|$)/gu
/** Control-sequence-introducer escapes such as SGR color codes. */
const CSI_SEQUENCE = /(?:\u001B\[|\u009B)[0-?]*[ -/]*[@-~]/gu
/** Remaining two-byte ESC control sequences. */
const ESC_SEQUENCE = /\u001B[@-_]/gu
/** Non-whitespace C0/C1 control characters. */
const CONTROL_CHARACTER = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/gu
/** Directional and invisible controls that can make a displayed title deceptive. */
const DIRECTIONAL_CONTROL = /[\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF]/gu

/**
 * Truncate a string to a UTF-8 byte budget without splitting a Unicode code point.
 * @param {string} input - normalized title text.
 * @param {number} maxBytes - positive UTF-8 byte budget.
 * @returns {string} the longest leading code-point prefix within the budget.
 */
export function truncateTitleUtf8(input, maxBytes) {
  if (!Number.isInteger(maxBytes) || maxBytes <= 0) {
    throw new Error('maxBytes must be a positive integer')
  }
  if (Buffer.byteLength(input, 'utf8') <= maxBytes) return input
  let used = 0
  let output = ''
  for (const character of input) {
    const bytes = Buffer.byteLength(character, 'utf8')
    if (used + bytes > maxBytes) break
    output += character
    used += bytes
  }
  return output
}

/**
 * Normalize one accepted session title and enforce its UTF-8 byte budget.
 * @param {string} input - untrusted title text.
 * @param {number} maxBytes - positive maximum encoded size.
 * @returns {string} a terminal-safe one-line title, possibly empty after sanitization.
 */
export function normalizeSessionTitle(input, maxBytes) {
  const cleaned = input
    .replace(OSC_SEQUENCE, '')
    .replace(CSI_SEQUENCE, '')
    .replace(ESC_SEQUENCE, '')
    .replace(CONTROL_CHARACTER, '')
    .replace(DIRECTIONAL_CONTROL, '')
    .replace(/\s+/gu, ' ')
    .trim()
  return truncateTitleUtf8(cleaned, maxBytes).trimEnd()
}
