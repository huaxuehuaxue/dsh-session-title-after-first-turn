/**
 * Title prompt, input framing, and model-output parsing.
 *
 * Pure: no DSH imports. The wording and the parsing rules follow the shipped
 * `@deepseek-ai/dsh-session-title-first-prompt-llm` (MIT, © DeepSeek) so both
 * providers ask a model for the same kind of title.
 */

/**
 * Language-aware system instruction for a title derived from one message.
 * @param {{ targetWords: number, targetCjkCharacters: number }} options
 * @returns {string} the system prompt.
 */
export function titleSystemPrompt({ targetWords, targetCjkCharacters }) {
  return [
    'Create a concise title for an AI coding-assistant session from the supplied human messages.',
    'Return only the title on one line, **in plain text of natural language**, with no quotes, prefix, explanation, Markdown, XML, or terminal control codes. No code is allowed.',
    'Use the language of the messages.',
    `Aim for about ${targetWords} words in non-CJK languages or ${targetCjkCharacters} CJK characters.`,
    'If the messages give little to name, still return a short best-effort title, such as Greeting, instead of explaining.',
  ].join('\n')
}

/**
 * Frame the selected messages as JSON so user text cannot break structural delimiters.
 * @param {readonly { seq: number, text: string }[]} messages
 * @returns {string} the user input for the title request.
 */
export function frameTitleInput(messages) {
  return `Generate the session title from this JSON array of human messages:\n${JSON.stringify(messages)}`
}

/** Asterisk emphasis wrapping a whole line, such as `**Title**`. */
const EMPHASIS_WRAPPER = /^(?<marker>\*{1,3})(?<inner>\S(?:.*\S)?)\k<marker>$/u

/**
 * Take the title from model output: the first non-empty line, without asterisk
 * emphasis that wraps that whole line. Models that disregard the one-line
 * instruction put the title first and commentary after it. A line that is
 * entirely `*` emphasis loses the marker pair even when the model meant it
 * literally; the inner-marker check keeps emphasis inside a longer line.
 * @param {string} text - raw model text.
 * @returns {string} the candidate title, possibly empty.
 */
export function titleTextFromModelOutput(text) {
  const line = text.split(/\r?\n/u).map(item => item.trim()).find(item => item.length > 0) ?? ''
  const groups = EMPHASIS_WRAPPER.exec(line)?.groups
  const marker = groups?.marker
  const inner = groups?.inner
  return marker === undefined || inner === undefined || inner.includes(marker) ? line : inner
}
