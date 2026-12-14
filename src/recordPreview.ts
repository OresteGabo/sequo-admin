import { nextTick } from 'vue'

/** In a stacked list, bring the selected record into view on explicit selection. */
export async function revealStackedRecord(event: Event) {
  const view = (event.currentTarget as HTMLElement | null)?.closest('.record-split-view')
  if (!view) return
  await nextTick()
  const preview = view.querySelector<HTMLElement>(':scope > .record-preview')
  if (!preview) return
  const style = getComputedStyle(preview)
  if (style.position === 'sticky') return
  const bounds = preview.getBoundingClientRect()
  if (bounds.top >= (parseFloat(style.scrollMarginTop) || 0) && bounds.bottom <= window.innerHeight) return
  preview.focus({ preventScroll: true })
  preview.scrollIntoView({ block: 'start' })
}
