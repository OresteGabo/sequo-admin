import { onBeforeUnmount, onMounted, watch } from 'vue'

const MaxTimeoutMs = 2_147_483_647

/** Project a server deadline onto this tab's clock, allowing for response travel time. */
export function localDeadline(deadline: unknown, evaluatedAt: unknown, receivedAt = Date.now()): string | undefined {
  if (typeof deadline !== 'string' || typeof evaluatedAt !== 'string') return
  const earliest = Date.parse(deadline)
  const evaluated = Date.parse(evaluatedAt)
  if (!Number.isFinite(earliest) || !Number.isFinite(evaluated)) return
  const deadlineAt = new Date(receivedAt + Math.max(0, earliest - evaluated))
  return Number.isFinite(deadlineAt.getTime()) ? deadlineAt.toISOString() : undefined
}

/** Re-read a visible record when a server-provided deadline passes. */
export function useVisibleDeadline(
  deadlines: () => readonly unknown[],
  refresh: () => void,
  isActive: () => boolean = () => true,
) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let firedThrough = Date.now() - 1_000

  function schedule() {
    clearTimeout(timer)
    if (!isActive() || document.visibilityState !== 'visible') return
    const next = Math.min(...deadlines().map(value => typeof value === 'string' ? Date.parse(value) : NaN)
      .filter(time => time > firedThrough))
    if (!Number.isFinite(next)) return
    // Allow time for the server to cross the same boundary.
    timer = setTimeout(() => {
      if (!isActive() || document.visibilityState !== 'visible') return
      if (Date.now() >= next) {
        firedThrough = next
        refresh()
      }
      schedule()
    }, Math.min(MaxTimeoutMs, Math.max(0, next - Date.now() + 250)))
  }

  watch([deadlines, isActive], schedule, { flush: 'post' })
  onMounted(() => {
    document.addEventListener('visibilitychange', schedule)
    schedule()
  })
  onBeforeUnmount(() => {
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', schedule)
  })
}
