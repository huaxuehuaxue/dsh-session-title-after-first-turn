import test from 'node:test'
import assert from 'node:assert/strict'
import { waitForIdleTurn } from '../lib/idle.js'

/** Minimal fake: a busy flag plus a listener set that `emit()` notifies. */
function fake() {
  const listeners = new Set()
  const state = { idle: false, subscribed: 0, unsubscribed: 0 }
  return {
    state,
    isIdle: () => state.idle,
    subscribe: (listener) => {
      state.subscribed += 1
      listeners.add(listener)
      return () => {
        state.unsubscribed += 1
        listeners.delete(listener)
      }
    },
    emit: () => {
      for (const listener of [...listeners]) listener()
    },
    listenerCount: () => listeners.size,
  }
}

const wait = (f, signal = new AbortController().signal, debounceMs = 1500) =>
  waitForIdleTurn({ isIdle: f.isIdle, subscribe: f.subscribe, signal, debounceMs })

const PENDING = Symbol('pending')

/** Whether `done` is still pending, without consuming its settlement. */
async function isPending(done) {
  const raced = await Promise.race([done.then(() => 'settled'), Promise.resolve(PENDING)])
  return raced === PENDING
}

test('stays pending while a turn is open, then resolves after the quiet interval', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const f = fake()
  const done = wait(f)
  f.emit()
  t.mock.timers.tick(10000)
  assert.equal(await isPending(done), true)

  f.state.idle = true
  f.emit()
  t.mock.timers.tick(1499)
  assert.equal(await isPending(done), true)
  t.mock.timers.tick(1)

  await done
  assert.equal(f.listenerCount(), 0)
  assert.equal(f.state.unsubscribed, 1)
})

test('resolves after the quiet interval when no turn is open', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const f = fake()
  f.state.idle = true
  const done = wait(f)
  t.mock.timers.tick(1500)
  await done
  assert.equal(f.listenerCount(), 0)
})

test('re-arms when a new turn opens inside the quiet interval', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const f = fake()
  f.state.idle = true
  const done = wait(f)
  t.mock.timers.tick(1000)
  f.state.idle = false
  f.emit()
  t.mock.timers.tick(10000)
  assert.equal(await isPending(done), true)

  f.state.idle = true
  f.emit()
  t.mock.timers.tick(1500)
  await done
})

test('rejects and unsubscribes on cancellation', async () => {
  const f = fake()
  const controller = new AbortController()
  const done = wait(f, controller.signal)
  controller.abort(new Error('superseded'))
  await assert.rejects(done, /superseded/)
  assert.equal(f.listenerCount(), 0)
})

test('rejects an already aborted signal without subscribing', async () => {
  const f = fake()
  const controller = new AbortController()
  controller.abort(new Error('gone'))
  await assert.rejects(wait(f, controller.signal), /gone/)
  assert.equal(f.state.subscribed, 0)
})
