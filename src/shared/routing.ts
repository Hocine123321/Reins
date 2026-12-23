/**
 * The routing: one model per tier, never one model per conversation.
 */

/** The model each tier runs on. */
export interface Models {
  worker: string
  verifier: string
  decider: string
}

/** One tier of the routing: the worker acts, the verifier judges, the decider answers one bounded question. */
export type Tier = keyof Models

/**
 * The routing a fresh install starts with: one model per tier, the verifier
 * on a different vendor from the worker.
 */
export const DEFAULT_MODELS = {
  worker: 'anthropic/claude-sonnet-5.5',
  verifier: 'google/gemini-4-carbon',
  decider: 'deepseek/deepseek-flash'
} as const

/** A routing with no model chosen yet — what the local endpoint starts with. */
export const NO_MODELS: Models = { worker: '', verifier: '', decider: '' }

/**
 * Ollama's OpenAI-compatible endpoint. vLLM serves the same two routes at
 * `http://localhost:8000/v1`, LM Studio at `http://localhost:1234/v1`.
 */
export const DEFAULT_LOCAL_URL = 'http://localhost:11434/v1'

/** The base URL without trailing slashes, ready for `/chat/completions` and `/models`. */
export function normalizeLocalUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '')
}

/** True when the host is this machine — `localhost`, `::1`, or a `127.x.x.x` address. */
export function isLoopback(hostname: string): boolean {
  const host = hostname.trim().toLowerCase()
  if (host === 'localhost' || host === '::1' || host === '[::1]') return true
  return /^127(\.\d{1,3}){3}$/.test(host)
}

/**
 * Why a local endpoint URL cannot be used, or null when it can.
 *
 * The screen — and the key, if one is set — travels to this address, so a
 * remote host must be https: plain http to another machine would carry both
 * in clear text. Loopback is the machine itself and may use http. A URL that
 * carries a username or password is refused, because the URL is shown on
 * screen and in the report.
 */
export function localUrlProblem(raw: string): string | null {
  const text = raw.trim()
  if (text === '') {
    return `No local endpoint set — add one, e.g. ${DEFAULT_LOCAL_URL} (Ollama) or http://localhost:8000/v1 (vLLM).`
  }
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return `"${text}" is not a valid URL — it should look like ${DEFAULT_LOCAL_URL}.`
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return `The local endpoint must be http or https, not ${url.protocol.replace(':', '')}.`
  }
  if (url.username !== '' || url.password !== '') {
    return 'The local endpoint URL must not carry a username or password — it is shown on screen and in the report.'
  }
  if (url.protocol === 'http:' && !isLoopback(url.hostname)) {
    return `http:// to ${url.hostname} is not this machine — a remote endpoint must be https, because the screen and any key travel to it.`
  }
  return null
}

/**
 * The vendor a model belongs to, read from its id.
 *
 * An OpenRouter id is `vendor/model` — `anthropic/claude-sonnet-5.5` is
 * anthropic. An id typed without a vendor prefix has no vendor that can be
 * read, and is treated as unknown rather than guessed at.
 */
export function vendorOf(model: string): string {
  const at = model.indexOf('/')
  if (at <= 0) return ''
  return model.slice(0, at).trim().toLowerCase()
}

/**
 * True when both models come from the same, known vendor — the thing the
 * verifier's independence rests on.
 */
export function sameVendor(a: string, b: string): boolean {
  const vendor = vendorOf(a)
  return vendor !== '' && vendor === vendorOf(b)
}
