import { createDeferredTitleProvider, PROVIDER_ID } from './lib/provider.js'

export const name = PROVIDER_ID
export const inject = ['sessionTitle', 'llm', 'sessions', 'agents']

/** Accepted range and default for every config field. */
const FIELDS = {
  idleDebounceMs: { min: 0, value: 1500 },
  targetWords: { min: 1, value: 5 },
  targetCjkCharacters: { min: 1, value: 10 },
  maxInputBytes: { min: 1, value: 4096 },
  maxOutputTokens: { min: 1, value: 256 },
  timeoutMs: { min: 1, value: 60000 },
}

/**
 * Read one integer config field, falling back to its default.
 * @param {Record<string, unknown>} config - the row's raw config.
 * @param {keyof typeof FIELDS} key - field name.
 * @returns {number} the accepted value.
 */
function integerField(config, key) {
  const { min, value: fallback } = FIELDS[key]
  const value = config[key] ?? fallback
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min) {
    throw new Error(`${PROVIDER_ID}: ${key} must be an integer >= ${min}`)
  }
  return value
}

/**
 * Validate the row config and the optional explicit model route.
 * @param {unknown} config - the row's raw config.
 * @returns {{ idleDebounceMs: number, targetWords: number, targetCjkCharacters: number, maxInputBytes: number, maxOutputTokens: number, timeoutMs: number, provider?: string, model?: string }}
 */
export function resolvePluginConfig(config) {
  if (config === null || typeof config !== 'object') {
    throw new Error(`${PROVIDER_ID}: configuration must be an object`)
  }
  const route = { ...optionalString(config, 'provider'), ...optionalString(config, 'model') }
  if ((route.provider === undefined) !== (route.model === undefined)) {
    throw new Error(`${PROVIDER_ID}: provider and model must be supplied together`)
  }
  return {
    idleDebounceMs: integerField(config, 'idleDebounceMs'),
    targetWords: integerField(config, 'targetWords'),
    targetCjkCharacters: integerField(config, 'targetCjkCharacters'),
    maxInputBytes: integerField(config, 'maxInputBytes'),
    maxOutputTokens: integerField(config, 'maxOutputTokens'),
    timeoutMs: integerField(config, 'timeoutMs'),
    ...route,
  }
}

/**
 * Read one optional non-empty string field.
 * @param {Record<string, unknown>} config
 * @param {'provider' | 'model'} key
 * @returns {Record<string, string>} the field, or an empty object when absent.
 */
function optionalString(config, key) {
  const value = config[key]
  if (value === undefined) return {}
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`${PROVIDER_ID}: ${key} must be a non-empty string`)
  }
  return { [key]: value }
}

/**
 * Register the deferred title provider.
 *
 * The title service accepts a single provider, so a profile that enables this
 * bundle must keep the built-in `session-title-llm` row disabled.
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx - context exposing session-title, LLM, session, and agent services.
 * @param {unknown} config - the row's raw configuration.
 */
export function apply(ctx, config) {
  ctx.sessionTitle.register(createDeferredTitleProvider({ ctx }, resolvePluginConfig(config)))
}
