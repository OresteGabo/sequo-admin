export function pollDelay(baseMs: number, maxMs: number, failures: number, retryAfterMs = 0): number {
  return Math.max(Math.min(baseMs * 2 ** failures, maxMs), retryAfterMs)
}
