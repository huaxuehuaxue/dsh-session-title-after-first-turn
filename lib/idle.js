/**
 * Wait until no agent turn is open for a quiet interval.
 *
 * Pure by design: the caller injects `isIdle()` and `subscribe(listener)`, so
 * this module has no DSH imports and is unit-testable with fakes.
 *
 * @param {object} options
 * @param {() => boolean} options.isIdle - whether the session currently has no open turn.
 * @param {(listener: () => void) => (() => void)} options.subscribe - registers a change listener and returns its disposer.
 * @param {AbortSignal} options.signal - cancellation; an already aborted signal rejects at once.
 * @param {number} options.debounceMs - quiet interval after the last boundary change before resolving.
 * @returns {Promise<void>} resolves once idle for `debounceMs`; rejects with the abort reason on cancellation.
 */
export function waitForIdleTurn({ isIdle, subscribe, signal, debounceMs }) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(abortReason(signal))
      return
    }
    let timer
    let unsubscribe = () => {}
    const finish = (error) => {
      clearTimeout(timer)
      unsubscribe()
      signal.removeEventListener('abort', onAbort)
      if (error === undefined) resolve()
      else reject(error)
    }
    function onAbort() {
      finish(abortReason(signal))
    }
    const recheck = () => {
      clearTimeout(timer)
      if (!isIdle()) return
      timer = setTimeout(() => {
        // A new turn may have opened inside the quiet interval: keep waiting.
        if (isIdle()) finish()
      }, debounceMs)
    }
    unsubscribe = subscribe(recheck)
    signal.addEventListener('abort', onAbort, { once: true })
    recheck()
  })
}

/** The signal's reason, or a plain error for runtimes that abort without one. */
function abortReason(signal) {
  return signal.reason ?? new Error('session-title-after-first-turn: cancelled')
}
