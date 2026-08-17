let counter = 0

/**
 * crypto.randomUUID is only available in secure contexts, and the dev server is
 * plain http over the LAN when testing on a phone. Keep it simple and local.
 */
export function uid(prefix = 'id'): string {
  counter += 1
  return `${prefix}_${Date.now().toString(36)}_${counter.toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 8)}`
}
