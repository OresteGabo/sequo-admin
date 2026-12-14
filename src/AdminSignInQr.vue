<script setup lang="ts">
import { ref, watchPostEffect } from 'vue'
import { workspaceText as w } from './workspaceFrench'

const props = defineProps<{ matrix: readonly string[] }>()
const emit = defineEmits<{ unavailable: [] }>()
const canvas = ref<HTMLCanvasElement>()

watchPostEffect(() => {
  const target = canvas.value
  if (!target) return
  const matrix = props.matrix
  const size = matrix.length
  const scale = Math.max(1, Math.floor(200 / size))
  target.width = size * scale
  target.height = size * scale
  const context = target.getContext('2d')
  if (!context) {
    emit('unavailable')
    return
  }

  context.fillStyle = '#fff'
  context.fillRect(0, 0, target.width, target.height)
  context.fillStyle = '#000'
  matrix.forEach((row, y) => {
    for (let x = 0; x < size; x++) {
      if (row[x] === '1') context.fillRect(x * scale, y * scale, scale, scale)
    }
  })
})
</script>

<template>
  <div class="approval-qr-card">
    <canvas ref="canvas" class="approval-qr" role="img" :aria-label="w('Sequo Admin sign-in QR code')" />
    <div>
      <h3>{{ w('Scan with the Sequo app') }}</h3>
      <p>{{ w('In the Sequo app, open Settings → Admin login requests → Scan sign-in QR.') }}</p>
    </div>
  </div>
</template>

<style scoped>
.approval-qr-card {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  padding: 14px;
  color: var(--green-dark);
  background: #f7fbf8;
  border: 1px solid #d3e6da;
  border-radius: 9px;
}

.approval-qr {
  display: block;
  max-width: 100%;
  height: auto;
  image-rendering: pixelated;
}

.approval-qr-card > div {
  flex: 1 1 9rem;
}

.approval-qr-card h3 {
  margin: 0 0 6px;
  font-size: 15px;
}

.approval-qr-card p {
  margin: 0;
  color: var(--muted);
  font-size: 13px;
}
</style>
