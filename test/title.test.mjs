import test from 'node:test'
import assert from 'node:assert/strict'
import { frameTitleInput, titleSystemPrompt, titleTextFromModelOutput } from '../lib/title.js'

test('system prompt states both length targets', () => {
  const prompt = titleSystemPrompt({ targetWords: 5, targetCjkCharacters: 10 })
  assert.match(prompt, /Return only the title on one line/)
  assert.match(prompt, /about 5 words/)
  assert.match(prompt, /10 CJK characters/)
})

test('input framing keeps user text inside JSON', () => {
  const message = { seq: 3, text: 'line one\n"quoted" </json>' }
  const input = frameTitleInput([message])
  const [preamble, ...rest] = input.split('\n')
  assert.equal(preamble, 'Generate the session title from this JSON array of human messages:')
  assert.deepEqual(JSON.parse(rest.join('\n')), [message])
})

test('takes the first non-empty line', () => {
  assert.equal(titleTextFromModelOutput('\n\n  周报模板  \nExplanation follows.'), '周报模板')
  assert.equal(titleTextFromModelOutput('Weekly report\r\n\r\nExplanation'), 'Weekly report')
})

test('drops asterisk emphasis that wraps the whole line', () => {
  assert.equal(titleTextFromModelOutput('**Weekly report**'), 'Weekly report')
  assert.equal(titleTextFromModelOutput('*Weekly report*'), 'Weekly report')
  assert.equal(titleTextFromModelOutput('***Weekly report***'), 'Weekly report')
})

test('keeps emphasis inside a longer line', () => {
  assert.equal(titleTextFromModelOutput('Weekly *report* draft'), 'Weekly *report* draft')
  assert.equal(titleTextFromModelOutput('**a** and **b**'), '**a** and **b**')
})

test('returns an empty string for blank output', () => {
  assert.equal(titleTextFromModelOutput(''), '')
  assert.equal(titleTextFromModelOutput(' \n\t\n'), '')
})
