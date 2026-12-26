import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeSessionTitle, truncateTitleUtf8 } from '../lib/normalize.js'

test('collapses whitespace into one trimmed line', () => {
  assert.equal(normalizeSessionTitle('  Weekly\n\n report\t draft  ', 80), 'Weekly report draft')
})

test('removes terminal control sequences', () => {
  assert.equal(normalizeSessionTitle('\u001B[31mRed\u001B[0m title', 80), 'Red title')
  assert.equal(normalizeSessionTitle('a\u001B]0;window title\u0007b', 80), 'ab')
})

test('removes directional and invisible controls', () => {
  assert.equal(normalizeSessionTitle('abc\u202Edef\u200B', 80), 'abcdef')
})

test('truncates on a UTF-8 byte budget without splitting a code point', () => {
  assert.equal(truncateTitleUtf8('abcdef', 3), 'abc')
  // Each CJK character is three bytes: only two fit in seven.
  assert.equal(truncateTitleUtf8('标题测试', 7), '标题')
  assert.equal(truncateTitleUtf8('标题', 80), '标题')
  assert.throws(() => truncateTitleUtf8('x', 0), /positive integer/)
})

test('rejects a non-positive budget', () => {
  assert.throws(() => normalizeSessionTitle('x', -1), /positive integer/)
})
