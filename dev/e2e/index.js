/**
 * Throwaway end-to-end harness (not part of the published bundle).
 *
 * Boots a real host, creates one Agent, sends one prompt, then watches the
 * session log for the title this plugin's sibling bundle commits.
 */
import { randomUUID } from 'node:crypto'

export const name = 'tt-e2e'
export const inject = ['agents', 'agentDefaultModel', 'sessions', 'sessionTitle']

const TASK = process.env.TT_E2E_TASK ?? '只回答四个字：本地测试通过'
/** Extra time to wait for the deferred title after the turn ends. */
const SETTLE_MS = Number(process.env.TT_E2E_SETTLE_MS ?? 25000)

/**
 * Print one line per interesting session event, then the final title.
 * @param {import('@deepseek-ai/cordis').Context} ctx
 */
async function main(ctx) {
  await ctx.get('loader')?.await()
  const agents = ctx.get('agents')
  const defaultModel = ctx.get('agentDefaultModel')
  const sessions = ctx.get('sessions')
  const created = await agents.create({
    sessionId: `session-${randomUUID()}`,
    meta: { cwd: process.cwd() },
    agentOptions: { ...defaultModel.currentSelection() },
  })
  const agent = created.agent
  await agent.whenIdle()
  const session = agent.session
  const timeline = []
  const types = new Set(['user/message', 'request/header', 'session/title', 'turn/start', 'turn/end'])
  const stop = ctx.on('session/event', (subject, event) => {
    if (subject !== session || !types.has(event.type)) return
    const at = event.time
    if (event.type === 'session/title') {
      timeline.push({ seq: event.seq, at, type: event.type, title: event.data.title, source: event.data.source, messageSeqs: event.data.messageSeqs })
    } else if (event.type === 'request/header') {
      timeline.push({ seq: event.seq, at, type: event.type, route: `${event.data.header.config.provider}/${event.data.header.config.model}`, maxTokens: event.data.header.config.maxTokens })
    } else {
      timeline.push({ seq: event.seq, at, type: event.type })
    }
  })
  const startedAt = Date.now()
  agent.followup({
    id: `msg-${randomUUID()}`,
    role: 'user',
    content: [{ type: 'text', text: TASK }],
    source: { kind: 'user' },
  })
  await agent.whenIdle()
  const turnEnd = timeline.findLast(entry => entry.type === 'turn/end')
  process.stdout.write(`[e2e] turn ended after ${Date.now() - startedAt} ms at seq ${turnEnd?.seq}\n`)
  await new Promise(resolve => setTimeout(resolve, SETTLE_MS))
  const snapshot = ctx.sessionTitle.get(session)
  process.stdout.write(`[e2e] timeline ${JSON.stringify(timeline)}\n`)
  process.stdout.write(`[e2e] final title ${JSON.stringify(snapshot)}\n`)
  stop()
  await sessions.flush(session)
  process.stdout.write(`[e2e] session ${session.id}\n`)
  process.stdout.write('[e2e] done\n')
  process.exit(0)
}

export function apply(ctx) {
  void main(ctx).catch((error) => {
    process.stderr.write(`[e2e] failed: ${error?.stack ?? String(error)}\n`)
    process.exit(2)
  })
}
