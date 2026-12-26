/**
 * One auxiliary title request built on `ctx.llm`, plus the minimal chunk
 * assembly it needs.
 *
 * A local copy of the execution policy in `@deepseek-ai/dsh-session-title-llm`
 * (MIT, © DeepSeek), narrowed to a text-only title: no replay logging, no tools.
 */

/**
 * Assemble raw stream chunks into text and a finish reason.
 *
 * Follows the shipped `BlockAssembler` for the parts a text-only title uses:
 * `block-end` is authoritative, a closed index ignores late deltas, and a
 * stream without a `finish` chunk counts as `stop`.
 *
 * @returns {{ push: (chunk: any) => void, text: () => string, hasToolCall: () => boolean, finish: () => { kind: string } }}
 */
export function createTitleAssembler() {
  const closed = new Map()
  const order = []
  const texts = new Map()
  const toolCalls = new Set()
  let finish
  const ensure = (index, type) => {
    if (!closed.has(index)) {
      closed.set(index, undefined)
      order.push(index)
      if (type === 'text') texts.set(index, '')
      if (type === 'tool-call') toolCalls.add(index)
    }
    return closed.get(index) === undefined
  }
  return {
    push(chunk) {
      switch (chunk.type) {
        case 'block-start':
          ensure(chunk.index, chunk.blockType)
          return
        case 'text-delta':
          if (!ensure(chunk.index, 'text')) return
          texts.set(chunk.index, (texts.get(chunk.index) ?? '') + chunk.text)
          return
        case 'reasoning-delta':
          return
        case 'tool-call-delta':
          if (!ensure(chunk.index, 'tool-call')) return
          toolCalls.add(chunk.index)
          return
        case 'block-end':
          if (!ensure(chunk.index, chunk.block.type)) return
          if (chunk.block.type === 'text') {
            texts.set(chunk.index, chunk.block.text)
          } else if (chunk.block.type === 'tool-call') {
            toolCalls.add(chunk.index)
          }
          closed.set(chunk.index, chunk.block)
          return
        case 'finish':
          finish = chunk.reason
          return
        default:
          return
      }
    },
    text() {
      return order.map(index => texts.get(index) ?? '').join(' ')
    },
    hasToolCall() {
      return toolCalls.size > 0
    },
    finish() {
      return finish ?? { kind: 'stop' }
    },
  }
}

/**
 * Run one title request and return its assembled text.
 *
 * @param {{ llm: any }} ctx - context exposing the LLM service.
 * @param {object} options
 * @param {string} options.provider - route provider.
 * @param {string} options.model - route model.
 * @param {number} options.maxTokens - output-token cap.
 * @param {number} options.timeoutMs - end-to-end deadline.
 * @param {number} options.maxInputBytes - input byte budget.
 * @param {string} options.system - system prompt.
 * @param {string} options.input - user input.
 * @param {AbortSignal} options.signal - caller cancellation.
 * @returns {Promise<{ text: string, hasToolCall: boolean, finish: { kind: string }, route: { provider: string, model: string } }>}
 */
export async function requestTitle(ctx, options) {
  const { provider, model, maxTokens, timeoutMs, maxInputBytes, system, input, signal } = options
  signal.throwIfAborted()
  const inputBytes = Buffer.byteLength(input, 'utf8')
  if (inputBytes > maxInputBytes) {
    throw new Error(`title input is ${inputBytes} bytes, exceeding maxInputBytes ${maxInputBytes}`)
  }
  const deadline = composeDeadline(signal, timeoutMs)
  try {
    const call = await ctx.llm.prepareCall({ provider, model, maxTokens }, deadline.signal, (controls, modelInfo) => {
      const effort = modelInfo.reasoning?.efforts?.[0]?.id
      return effort === undefined ? controls : { ...controls, reasoningEffort: effort }
    })
    deadline.signal.throwIfAborted()
    const assembler = createTitleAssembler()
    for await (const chunk of call.stream({
      ...call.config,
      messages: [{
        id: `title-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        role: 'user',
        content: [{ type: 'text', text: input }],
        source: { kind: 'user' },
      }],
      system,
      ...options.sessionId === undefined ? {} : { sessionId: options.sessionId },
      purpose: 'session-title',
      signal: deadline.signal,
    })) {
      deadline.signal.throwIfAborted()
      assembler.push(chunk)
    }
    deadline.signal.throwIfAborted()
    return {
      text: assembler.text(),
      hasToolCall: assembler.hasToolCall(),
      finish: assembler.finish(),
      route: { provider, model },
    }
  } finally {
    deadline.dispose()
  }
}

/**
 * Compose the caller's signal with a timeout, without Node-only globals beyond
 * `AbortController`/`setTimeout`.
 * @param {AbortSignal} signal - caller cancellation.
 * @param {number} timeoutMs - positive deadline.
 * @returns {{ signal: AbortSignal, dispose: () => void }}
 */
export function composeDeadline(signal, timeoutMs) {
  const controller = new AbortController()
  const onAbort = () => {
    controller.abort(signal.reason ?? new Error('title request cancelled'))
  }
  if (signal.aborted) onAbort()
  else signal.addEventListener('abort', onAbort, { once: true })
  const timer = setTimeout(() => {
    controller.abort(new Error(`title request exceeded ${timeoutMs} ms`))
  }, timeoutMs)
  return {
    signal: controller.signal,
    dispose() {
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
    },
  }
}
