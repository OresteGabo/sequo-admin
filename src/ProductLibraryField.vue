<script setup lang="ts">
import { computed, inject, onBeforeUnmount, ref, useId, type CSSProperties } from 'vue'
import AdminIcon from './AdminIcon.vue'
import { t } from './adminLocale'
import { packFieldHelp, packFieldHelpOpener, type PackHelpField } from './productLibraryFieldHelp'

const props = defineProps<{ field: PackHelpField; label: string; disabled?: boolean }>()
const openGuide = inject(packFieldHelpOpener)
const details = computed(() => packFieldHelp(props.field))
const inputId = useId()
const popoverId = useId()
const tipId = useId()
const controls = ref<HTMLElement>()
const trigger = ref<HTMLButtonElement>()
const visible = ref(false)
const placement = ref<CSSProperties>({})
let pinned = false
let pointerInside = false
let ignoreNextFocus = false
let closeTimer: ReturnType<typeof setTimeout> | undefined

function position() {
  const box = trigger.value?.getBoundingClientRect()
  if (!box) return
  const gap = 6
  const margin = 12
  const width = Math.min(300, window.innerWidth - 2 * margin)
  const below = window.innerHeight - Math.max(box.bottom, margin) - gap - margin
  const above = Math.min(box.top, window.innerHeight - margin) - gap - margin
  const useAbove = below < 160 && above > below
  placement.value = {
    left: `${Math.min(window.innerWidth - width - margin, Math.max(margin, box.left - 10))}px`,
    top: useAbove ? 'auto' : `${Math.max(margin, box.bottom + gap)}px`,
    bottom: useAbove ? `${Math.max(margin, window.innerHeight - box.top + gap)}px` : 'auto',
    width: `${width}px`,
    maxHeight: `${Math.max(0, useAbove ? above : below)}px`,
  }
}

function cancelClose() {
  if (closeTimer !== undefined) clearTimeout(closeTimer)
  closeTimer = undefined
}

function show() {
  cancelClose()
  position()
  if (visible.value) return
  visible.value = true
  document.addEventListener('pointerdown', closeOnOutsideClick, true)
  window.addEventListener('resize', position)
  window.addEventListener('keydown', dismiss, true)
  window.addEventListener('scroll', position, true)
}

function hide() {
  cancelClose()
  visible.value = false
  pinned = false
  pointerInside = false
  document.removeEventListener('pointerdown', closeOnOutsideClick, true)
  window.removeEventListener('resize', position)
  window.removeEventListener('keydown', dismiss, true)
  window.removeEventListener('scroll', position, true)
}

function closeOnOutsideClick(event: PointerEvent) {
  if (event.target instanceof Node && !controls.value?.contains(event.target)) hide()
}

function enter(event: PointerEvent) {
  if (event.pointerType === 'touch') return
  pointerInside = true
  show()
}

function leave(event: PointerEvent) {
  if (event.pointerType === 'touch') return
  pointerInside = false
  if (pinned || controls.value?.contains(document.activeElement)) return
  cancelClose()
  closeTimer = setTimeout(hide, 180)
}

function focusIn() {
  if (ignoreNextFocus) {
    ignoreNextFocus = false
    return
  }
  show()
}

function focusOut(event: FocusEvent) {
  if (event.relatedTarget instanceof Node && controls.value?.contains(event.relatedTarget)) return
  if (!pointerInside) hide()
}

function toggle() {
  if (pinned && visible.value) {
    hide()
    return
  }
  pinned = true
  show()
}

function dismiss(event: KeyboardEvent) {
  if (event.key !== 'Escape' || !visible.value) return
  event.preventDefault()
  event.stopPropagation()
  if (document.activeElement !== trigger.value && controls.value?.contains(document.activeElement)) {
    ignoreNextFocus = true
    trigger.value?.focus({ preventScroll: true })
  }
  hide()
}

function readMore() {
  if (!openGuide || !trigger.value) return
  const anchor = trigger.value
  ignoreNextFocus = true
  hide()
  openGuide(details.value.topic, anchor)
}

onBeforeUnmount(hide)
</script>

<template>
  <div class="pack-labeled-field">
    <div class="pack-field-label">
      <label :for="inputId">{{ label }}</label>
      <span ref="controls" class="pack-field-help-control" :data-help-field="field"
        @pointerenter="enter" @pointerleave="leave" @focusin="focusIn" @focusout="focusOut">
        <button ref="trigger" class="text-button pack-field-help-trigger" type="button" :aria-expanded="visible"
          :aria-label="t(`About ${details.label}`, `À propos de « ${details.label} »`)"
          :aria-controls="popoverId" :aria-describedby="tipId" @click="toggle">
          <AdminIcon name="info" :size="17" />
        </button>
        <span v-show="visible" :id="popoverId" class="pack-field-popover" :style="placement">
          <strong>{{ details.label }}</strong>
          <span :id="tipId">{{ details.tip }}</span>
          <a href="#packaged-item-help" @click.prevent="readMore">
            {{ t('Read more in Help', 'En savoir plus dans l’aide') }} <AdminIcon name="arrow_forward" :size="14" />
          </a>
        </span>
      </span>
    </div>
    <fieldset class="pack-field-control" :disabled="disabled">
      <slot :id="inputId" />
    </fieldset>
  </div>
</template>

<style scoped>
.pack-labeled-field, .pack-field-control {
  display: grid;
  align-content: start;
  gap: .25rem;
  min-inline-size: 0;
}
.pack-field-control { margin: 0; padding: 0; border: 0; }
.pack-field-label { display: flex; align-items: center; gap: .2rem; min-width: 0; }
.pack-field-label label { min-width: 0; font-weight: 650; }
.pack-field-help-control { flex: none; }
.pack-field-help-trigger {
  display: inline-grid;
  place-items: center;
  min-height: 25px;
  min-width: 25px;
  padding: 0;
  color: var(--green-ink);
}
.pack-field-help-trigger:hover, .pack-field-help-trigger[aria-expanded="true"] { background: var(--dispatch-attention); }
.pack-field-popover {
  position: fixed;
  z-index: 20;
  display: grid;
  gap: .45rem;
  overflow: auto;
  padding: .8rem .85rem;
  border: 1px solid var(--line-strong);
  border-radius: .45rem;
  background: var(--surface);
  color: var(--ink);
  box-shadow: 0 8px 26px rgb(25 24 20 / 16%);
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.pack-field-popover strong { font-size: .88rem; }
.pack-field-popover a {
  display: inline-flex;
  align-items: center;
  justify-self: start;
  gap: .35rem;
  color: var(--green-ink);
  font-weight: 650;
  text-decoration: underline;
  text-underline-offset: .15em;
}
@media (pointer: coarse) {
  .pack-field-help-trigger { min-height: 32px; min-width: 32px; }
}
</style>
