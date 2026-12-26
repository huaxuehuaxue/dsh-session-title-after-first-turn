import { waitForIdleTurn } from './idle.js'
import { requestTitle } from './call.js'
import { normalizeSessionTitle } from './normalize.js'
import { frameTitleInput, titleSystemPrompt, titleTextFromModelOutput } from './title.js'

/** Stable id recorded with every title this provider commits. */
export const PROVIDER_ID = 'session-title-after-first-turn'

/**
 * Build the deferred first-prompt title provider.
 *
 * The DSH title service schedules a first-prompt provider when the first
 * eligible human message arrives and normally starts it alongside the first
 * main request. This provider holds the call until the session has no open
 * turn, so the auxiliary request never competes with the turn it names.
 *
 * DSH services are injected so this module stays unit-testable.
 *
 * @param {object} deps
 * @param {any} deps.ctx - Cordis context exposing `agents`, `on`, and `llm`.
 * @param {object} options
 * @param {number} options.idleDebounceMs - quiet interval after the last turn boundary.
 * @param {number} options.targetWords - target words for non-CJK titles.
 * @param {number} options.targetCjkCharacters - target characters for CJK titles.
 * @param {number} options.maxInputBytes - input byte budget for the title request.
 * @param {number} options.maxOutputTokens - output-token cap for the title request.
 * @param {number} options.timeoutMs - end-to-end deadline for the title request.
 * @param {string} [options.provider] - optional explicit route provider.
 * @param {string} [options.model] - optional explicit route model.
 * @returns {{ id: string, automatic: 'first-prompt', generate: (request: any) => Promise<any> }} the provider to register.
 */
export function createDeferredTitleProvider(deps, options) {
  const { ctx } = deps
  const { idleDebounceMs, targetWords, targetCjkCharacters } = options
  return {
    id: PROVIDER_ID,
    automatic: 'first-prompt',
    async generate(request) {
      const first = request.messages[0]
      if (first === undefined) {
        throw new Error(`${PROVIDER_ID}: requires one human message`)
      }
      await waitForIdleTurn({
        isIdle: () => ctx.agents.turnBoundaryOf(request.session).openTurnStartSeq === null,
        subscribe: (listener) => ctx.on('session/event', (session, event) => {
          if (session !== request.session) return
          if (event.type === 'turn/end' || event.type === 'turn/start') listener()
        }),
        signal: request.signal,
        debounceMs: idleDebounceMs,
      })
      request.signal.throwIfAborted()
      const route = resolveRoute(request, options)
      const response = await requestTitle(ctx, {
        ...route,
        maxTokens: options.maxOutputTokens,
        timeoutMs: options.timeoutMs,
        maxInputBytes: options.maxInputBytes,
        system: titleSystemPrompt({ targetWords, targetCjkCharacters }),
        input: frameTitleInput([first]),
        sessionId: request.session.id,
        signal: request.signal,
      })
      return {
        title: titleFromResponse(response),
        messageSeqs: [first.seq],
        model: response.route,
      }
    },
  }
}

/**
 * Use the configured route, else the session's logged main-request route.
 * @param {{ route?: { provider: string, model: string } }} request
 * @param {{ provider?: string, model?: string }} options
 * @returns {{ provider: string, model: string }}
 */
function resolveRoute(request, options) {
  if (options.provider !== undefined && options.model !== undefined) {
    return { provider: options.provider, model: options.model }
  }
  if (request.route === undefined) {
    throw new Error(`${PROVIDER_ID}: no logged request route is available; configure provider and model together`)
  }
  return request.route
}

/**
 * Reject tool-call or max-token outcomes and derive one non-empty title.
 * @param {{ text: string, hasToolCall: boolean, finish: { kind: string } }} response
 * @returns {string} the normalized title.
 */
function titleFromResponse(response) {
  if (response.finish.kind !== 'stop') {
    throw new Error(`${PROVIDER_ID}: title output ended with ${response.finish.kind}`)
  }
  if (response.hasToolCall) {
    throw new Error(`${PROVIDER_ID}: title output must contain text only`)
  }
  const title = normalizeSessionTitle(titleTextFromModelOutput(response.text), Number.MAX_SAFE_INTEGER)
  if (title.length === 0) {
    throw new Error(`${PROVIDER_ID}: title model produced no text`)
  }
  return title
}
