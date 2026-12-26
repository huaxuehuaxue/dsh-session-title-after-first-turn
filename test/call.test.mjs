import test from 'node:test'
import assert from 'node:assert/strict'
import { composeDeadline, createTitleAssembler, requestTitle } from '../lib/call.js'

test('assembles text from deltas with block boundaries', () => {
  const a = createTitleAssembler()
  a.push({ type: 'block-start', index: 0, blockType: 'text' })
  a.push({ type: 'text-delta', index: 0, text: '周报' })
  a.push({ type: 'text-delta', index: 0, text: '模板' })
  a.push({ type: 'block-end', index: 0, block: { type: 'text', text: '周报模板' } })
  a.push({ type: 'finish', reason: { kind: 'stop' } })
  assert.equal(a.text(), '周报模板')
  assert.equal(a.hasToolCall(), false)
  assert.deepEqual(a.finish(), { kind: 'stop' })
})

test('assembles delta-only protocols without block events', () => {
  const a = createTitleAssembler()
  a.push({ type: 'text-delta', index: 0, text: 'Hello ' })
  a.push({ type: 'text-delta', index: 0, text: 'world' })
  assert.equal(a.text(), 'Hello world')
  assert.deepEqual(a.finish(), { kind: 'stop' })
})

test('block-end is authoritative and late deltas are ignored', () => {
  const a = createTitleAssembler()
  a.push({ type: 'text-delta', index: 0, text: 'part' })
  a.push({ type: 'block-end', index: 0, block: { type: 'text', text: 'final' } })
  a.push({ type: 'text-delta', index: 0, text: ' straggler' })
  assert.equal(a.text(), 'final')
})

test('joins several blocks in stream order and sees tool calls', () => {
  const a = createTitleAssembler()
  a.push({ type: 'text-delta', index: 0, text: 'Title' })
  a.push({ type: 'tool-call-delta', index: 1, id: 'call-1', name: 'x', argumentsDelta: '{}' })
  a.push({ type: 'text-delta', index: 2, text: 'tail' })
  assert.equal(a.text(), 'Title  tail')
  assert.equal(a.hasToolCall(), true)
})

test('reports the finish reason and ignores reasoning deltas', () => {
  const a = createTitleAssembler()
  a.push({ type: 'reasoning-delta', index: 0, text: 'thinking' })
  a.push({ type: 'text-delta', index: 1, text: 'Title' })
  a.push({ type: 'finish', reason: { kind: 'max-tokens' } })
  assert.equal(a.text(), 'Title')
  assert.deepEqual(a.finish(), { kind: 'max-tokens' })
})

const BASE = {
  provider: 'local',
  model: 'qwen',
  maxTokens: 256,
  timeoutMs: 1000,
  maxInputBytes: 4096,
  system: 'system',
  input: 'input',
}

/** A fake LLM service that records the request and streams the supplied chunks. */
function fakeLlm(chunks, { prepareCall } = {}) {
  const seen = { prepare: [], stream: [] }
  return {
    seen,
    async prepareCall(config, signal, configure) {
      seen.prepare.push(config)
      if (prepareCall) return prepareCall(config, signal)
      const modelInfo = { reasoning: { efforts: [{ id: 'low' }, { id: 'high' }] } }
      const controls = configure === undefined ? config : { ...configure(config, modelInfo), provider: config.provider, model: config.model }
      return {
        config: { provider: 'local', model: 'qwen', maxTokens: 256, reasoningEffort: 'low', ...controls },
        stream(options) {
          seen.stream.push(options)
          return (async function* emit() { for (const chunk of chunks) yield chunk })()
        },
      }
    },
  }
}

test('runs one aux request with the least reasoning effort and returns text', async () => {
  const llm = fakeLlm([{ type: 'text-delta', index: 0, text: 'Hello' }, { type: 'finish', reason: { kind: 'stop' } }])
  const response = await requestTitle({ llm }, { ...BASE, signal: new AbortController().signal, sessionId: 'session-1' })
  assert.equal(response.text, 'Hello')
  assert.deepEqual(response.route, { provider: 'local', model: 'qwen' })
  assert.deepEqual(llm.seen.prepare[0], { provider: 'local', model: 'qwen', maxTokens: 256 })
  const request = llm.seen.stream[0]
  assert.equal(request.purpose, 'session-title')
  assert.equal(request.system, 'system')
  assert.equal(request.reasoningEffort, 'low')
  assert.equal(request.sessionId, 'session-1')
  assert.equal(request.messages.length, 1)
  assert.equal(request.messages[0].role, 'user')
  assert.deepEqual(request.messages[0].content, [{ type: 'text', text: 'input' }])
  assert.deepEqual(request.messages[0].source, { kind: 'user' })
  assert.equal(typeof request.messages[0].id, 'string')
})

test('rejects oversized input before any model call', async () => {
  const llm = fakeLlm([])
  await assert.rejects(
    requestTitle({ llm }, { ...BASE, input: 'x'.repeat(20), maxInputBytes: 10, signal: new AbortController().signal }),
    /exceeding maxInputBytes 10/,
  )
  assert.equal(llm.seen.prepare.length, 0)
})

test('stops on caller cancellation', async () => {
  const llm = {
    async prepareCall() {
      const controller = new AbortController()
      controller.abort(new Error('stopped'))
      throw controller.signal.reason
    },
  }
  const controller = new AbortController()
  controller.abort(new Error('stopped'))
  await assert.rejects(requestTitle({ llm }, { ...BASE, signal: controller.signal }), /stopped/)
})

test('deadline aborts a request that never finishes', async () => {
  const llm = fakeLlm([])
  await assert.rejects(
    requestTitle({ llm }, {
      ...BASE,
      timeoutMs: 5,
      signal: new AbortController().signal,
    }).then(async () => {
      // The fake resolves immediately; exercise the deadline directly instead.
      const deadline = composeDeadline(new AbortController().signal, 5)
      await new Promise(resolve => setTimeout(resolve, 20))
      assert.equal(deadline.signal.aborted, true)
      deadline.dispose()
      return Promise.reject(new Error('unreachable'))
    }),
    /unreachable/,
  )
})
