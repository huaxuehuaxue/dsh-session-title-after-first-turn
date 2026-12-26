import test from 'node:test'
import assert from 'node:assert/strict'
import { createDeferredTitleProvider, PROVIDER_ID } from '../lib/provider.js'
import { resolvePluginConfig } from '../index.js'

const DEBOUNCE_MS = 1500

const OPTIONS = {
  idleDebounceMs: DEBOUNCE_MS,
  targetWords: 5,
  targetCjkCharacters: 10,
  maxInputBytes: 4096,
  maxOutputTokens: 256,
  timeoutMs: 60000,
}

/** A fake Cordis context plus the deferred provider wired to fake DSH services. */
function harness({ open = true, chunks = [
  { type: 'text-delta', index: 0, text: 'Hello world' },
  { type: 'finish', reason: { kind: 'stop' } },
] } = {}) {
  const calls = []
  const listeners = new Set()
  const session = { id: 'session-1' }
  const state = { open }
  const ctx = {
    agents: {
      turnBoundaryOf: (candidate) => {
        assert.equal(candidate, session)
        return { openTurnStartSeq: state.open ? 7 : null }
      },
    },
    on: (event, listener) => {
      assert.equal(event, 'session/event')
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    llm: {
      async prepareCall(config) {
        calls.push({ config })
        return {
          config: { ...config },
          stream(options) {
            calls[calls.length - 1].request = options
            return (async function* emit() { for (const chunk of chunks) yield chunk })()
          },
        }
      },
    },
  }
  const provider = createDeferredTitleProvider({ ctx }, OPTIONS)
  /** Deliver one session event; defaults to this session. */
  const emit = (type, source = session) => {
    for (const listener of [...listeners]) listener(source, { type })
  }
  return { provider, calls, emit, state, session, listenerCount: () => listeners.size }
}

const request = (session, signal = new AbortController().signal, messages = [{ seq: 3, text: '帮我写一段周报' }]) => ({
  session,
  messages,
  route: { provider: 'local', model: 'qwen' },
  signal,
})

const PENDING = Symbol('pending')

async function isPending(done) {
  const raced = await Promise.race([done.then(() => 'settled', () => 'settled'), Promise.resolve(PENDING)])
  return raced === PENDING
}

test('registers as a first-prompt provider under a stable id', () => {
  const h = harness()
  assert.equal(h.provider.id, PROVIDER_ID)
  assert.equal(h.provider.automatic, 'first-prompt')
  assert.equal(typeof h.provider.generate, 'function')
})

test('holds the title request until the first turn has ended', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const h = harness()
  const done = h.provider.generate(request(h.session))

  h.emit('turn/start')
  t.mock.timers.tick(10000)
  assert.equal(h.calls.length, 0)
  assert.equal(await isPending(done), true)

  h.state.open = false
  h.emit('turn/end')
  t.mock.timers.tick(DEBOUNCE_MS - 1)
  assert.equal(h.calls.length, 0)
  t.mock.timers.tick(1)

  const result = await done
  assert.equal(h.calls.length, 1)
  assert.deepEqual(result, {
    title: 'Hello world',
    messageSeqs: [3],
    model: { provider: 'local', model: 'qwen' },
  })
  assert.equal(h.listenerCount(), 0)

  const [{ config, request: prompt }] = h.calls
  assert.deepEqual(config, { provider: 'local', model: 'qwen', maxTokens: 256 })
  assert.equal(prompt.purpose, 'session-title')
  assert.match(prompt.system, /about 5 words/)
  assert.match(prompt.system, /10 CJK characters/)
  assert.deepEqual(JSON.parse(prompt.messages[0].content[0].text.split('\n').slice(1).join('\n')), [{ seq: 3, text: '帮我写一段周报' }])
})

test('re-arms when a second turn starts before the quiet interval ends', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const h = harness({ open: false })
  const done = h.provider.generate(request(h.session))

  t.mock.timers.tick(1000)
  h.state.open = true
  h.emit('turn/start')
  t.mock.timers.tick(10000)
  assert.equal(h.calls.length, 0)
  assert.equal(await isPending(done), true)

  h.state.open = false
  h.emit('turn/end')
  t.mock.timers.tick(DEBOUNCE_MS)
  await done
  assert.equal(h.calls.length, 1)
})

test('ignores boundary events from other sessions', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const h = harness({ open: false })
  const done = h.provider.generate(request(h.session))

  t.mock.timers.tick(1000)
  // A foreign session's boundary must not restart this session's quiet interval.
  h.emit('turn/start', { id: 'session-2' })
  t.mock.timers.tick(DEBOUNCE_MS - 1000)
  await done
  assert.equal(h.calls.length, 1)
})

test('cancels without calling the model when superseded', async () => {
  const h = harness()
  const controller = new AbortController()
  const done = h.provider.generate(request(h.session, controller.signal))
  controller.abort(new Error('superseded'))
  await assert.rejects(done, /superseded/)
  assert.equal(h.calls.length, 0)
  assert.equal(h.listenerCount(), 0)
})

test('rejects when no eligible human message exists', async () => {
  const h = harness()
  await assert.rejects(h.provider.generate(request(h.session, undefined, [])), /requires one human message/)
  assert.equal(h.calls.length, 0)
})

test('requires a route when the session logged none', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const h = harness({ open: false })
  const done = h.provider.generate({ ...request(h.session), route: undefined })
  t.mock.timers.tick(DEBOUNCE_MS)
  await assert.rejects(done, /no logged request route is available/)
  assert.equal(h.calls.length, 0)
})

/** Run one generation that is idle from the start. */
async function generateIdle(t, h) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const done = h.provider.generate(request(h.session))
  t.mock.timers.tick(DEBOUNCE_MS)
  return done
}

test('accepts the first line of model output', async (t) => {
  const h = harness({
    open: false,
    chunks: [
      { type: 'text-delta', index: 0, text: '**周报模板**\nI named it after the task.' },
      { type: 'finish', reason: { kind: 'stop' } },
    ],
  })
  const result = await generateIdle(t, h)
  assert.equal(result.title, '周报模板')
})

test('rejects a max-token outcome', async (t) => {
  const h = harness({
    open: false,
    chunks: [
      { type: 'text-delta', index: 0, text: 'Hello' },
      { type: 'finish', reason: { kind: 'max-tokens' } },
    ],
  })
  await assert.rejects(generateIdle(t, h), /ended with max-tokens/)
})

test('rejects tool calls in the title output', async (t) => {
  const h = harness({
    open: false,
    chunks: [
      { type: 'text-delta', index: 0, text: 'Hello' },
      { type: 'tool-call-delta', index: 1, id: 'call-1', name: 'x', argumentsDelta: '{}' },
      { type: 'finish', reason: { kind: 'stop' } },
    ],
  })
  await assert.rejects(generateIdle(t, h), /text only/)
})

test('rejects empty title text', async (t) => {
  const h = harness({
    open: false,
    chunks: [
      { type: 'text-delta', index: 0, text: ' \n ' },
      { type: 'finish', reason: { kind: 'stop' } },
    ],
  })
  await assert.rejects(generateIdle(t, h), /produced no text/)
})

test('config falls back to defaults and rejects bad values', () => {
  assert.deepEqual(resolvePluginConfig({}), {
    idleDebounceMs: 1500,
    targetWords: 5,
    targetCjkCharacters: 10,
    maxInputBytes: 4096,
    maxOutputTokens: 256,
    timeoutMs: 60000,
  })
  assert.equal(resolvePluginConfig({ idleDebounceMs: 0 }).idleDebounceMs, 0)
  assert.deepEqual(
    resolvePluginConfig({ provider: 'local', model: 'qwen' }),
    { ...resolvePluginConfig({}), provider: 'local', model: 'qwen' },
  )
  assert.throws(() => resolvePluginConfig({ idleDebounceMs: -1 }), /integer >= 0/)
  assert.throws(() => resolvePluginConfig({ targetWords: 0 }), /integer >= 1/)
  assert.throws(() => resolvePluginConfig({ provider: 'local' }), /must be supplied together/)
  assert.throws(() => resolvePluginConfig(null), /configuration must be an object/)
})
