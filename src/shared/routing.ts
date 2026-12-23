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
