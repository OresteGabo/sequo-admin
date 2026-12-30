<script lang="ts">
export type FleetMapMarker = {
  id: string
  label: string
  kind: 'rider' | 'pickup' | 'dropoff' | 'hub' | 'incident'
  latitude: number
  longitude: number
}
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useId, watch } from 'vue'
import AdminIcon from './AdminIcon.vue'
import { t } from './adminLocale'
import basemapUrl from './assets/lome-fleet-basemap.json?url'

type Position = { x: number; y: number }
type Size = { width: number; height: number }
type Camera = Position & { scale: number }
type Bounds = { left: number; top: number; right: number; bottom: number }
type Feature = [kind: number, points: [longitude: number, latitude: number][]]
type Basemap = {
  roadClasses: string[]
  roads: Feature[]
  areas: Feature[]
}
type Geometry = { roads: Map<string, Path2D>; areas: Map<string, Path2D> }

const props = defineProps<{ markers: readonly FleetMapMarker[]; selectedId?: string }>()
const emit = defineEmits<{ select: [id: string] }>()

// Match the existing SequoRider Lomé basemap. Its features and the fleet pins share this projection.
const centerLongitude = 1.223
const centerLatitude = 6.145
const longitudeScale = Math.cos(centerLatitude * Math.PI / 180)
const markerClearance = 56
const practicalZoomLimit = 200_000
const instructionsId = useId()
const viewport = ref<HTMLElement>()
const canvas = ref<HTMLCanvasElement>()
const size = shallowRef<Size>({ width: 0, height: 0 })
const camera = shallowRef<Camera>()
const geometry = shallowRef<Geometry>()
const basemapUnavailable = ref(false)
const dragging = ref(false)
let hasPlacedInitialPins = false
let move: { pointerId: number; start: Position; camera: Camera } | undefined
let observer: ResizeObserver | undefined
let renderFrame = 0

const loading = new AbortController()

function project(longitude: number, latitude: number): Position {
  return { x: (longitude - centerLongitude) * longitudeScale, y: centerLatitude - latitude }
}

const northwest = project(1.168, 6.205)
const southeast = project(1.278, 6.105)
const coverage: Bounds = { left: northwest.x, top: northwest.y, right: southeast.x, bottom: southeast.y }

function isInBounds(point: Position, bounds: Bounds) {
  return point.x >= bounds.left && point.x <= bounds.right &&
    point.y >= bounds.top && point.y <= bounds.bottom
}

const mappedMarkers = computed(() => props.markers
  .filter(marker => Number.isFinite(marker.latitude) && Math.abs(marker.latitude) <= 90 &&
    Number.isFinite(marker.longitude) && Math.abs(marker.longitude) <= 180)
  .map(marker => {
    const position = project(marker.longitude, marker.latitude)
    return { ...marker, position, covered: isInBounds(position, coverage) }
  }))
const outsideCoverage = computed(() => mappedMarkers.value.filter(marker => !marker.covered).length)

function centeredBounds(bounds: Bounds, minSpan: number, available: Size): Camera {
  const horizontal = Math.max(bounds.right - bounds.left, minSpan)
  const vertical = Math.max(bounds.bottom - bounds.top, minSpan)
  const scale = Math.min(available.width / horizontal, available.height / vertical, practicalZoomLimit)
  return { x: (bounds.left + bounds.right) / 2, y: (bounds.top + bounds.bottom) / 2, scale }
}

function fleetBounds(): Bounds {
  const [first, ...others] = mappedMarkers.value
  if (!first) return coverage
  const { x, y } = first.position
  return others.reduce<Bounds>((bounds, marker) => ({
    left: Math.min(bounds.left, marker.position.x),
    right: Math.max(bounds.right, marker.position.x),
    top: Math.min(bounds.top, marker.position.y),
    bottom: Math.max(bounds.bottom, marker.position.y),
  }), { left: x, right: x, top: y, bottom: y })
}

function fitMap() {
  const { width, height } = size.value
  if (!width || !height) return
  camera.value = centeredBounds(fleetBounds(), 0.035, {
    width: Math.max(width - markerClearance * 2, width / 2),
    height: Math.max(height - markerClearance * 2, height / 2),
  })
}

function showLome() {
  const { width, height } = size.value
  if (!width || !height) return
  camera.value = {
    x: 0,
    y: 0,
    scale: Math.max(width / (coverage.right - coverage.left), height / (coverage.bottom - coverage.top)),
  }
}

function toScreen(point: Position, current: Camera): Position {
  return {
    x: size.value.width / 2 + (point.x - current.x) * current.scale,
    y: size.value.height / 2 + (point.y - current.y) * current.scale,
  }
}

const visibleMarkers = computed(() => {
  const current = camera.value
  if (!current) return []
  const { width, height } = size.value
  return mappedMarkers.value.map(marker => ({ ...marker, screen: toScreen(marker.position, current) }))
    .filter(marker => isInBounds(marker.screen, { left: 16, top: 16, right: width - 16, bottom: height - 16 }))
})

watch([size, mappedMarkers], () => {
  if (camera.value && (hasPlacedInitialPins || !mappedMarkers.value.length)) return
  if (mappedMarkers.value.length) {
    fitMap()
    hasPlacedInitialPins = Boolean(camera.value)
  } else showLome()
}, { immediate: true })

watch(() => props.selectedId, id => {
  if (!camera.value || !id || visibleMarkers.value.some(marker => marker.id === id)) return
  const target = mappedMarkers.value.find(marker => marker.id === id)
  if (target) camera.value = { ...camera.value, ...target.position }
})

function zoom(factor: number) {
  if (!camera.value) return
  camera.value = { ...camera.value, scale: Math.max(0.25, Math.min(practicalZoomLimit, camera.value.scale * factor)) }
}

function pan(offset: Position, start = camera.value) {
  if (!start) return
  camera.value = { ...start, x: start.x - offset.x / start.scale, y: start.y - offset.y / start.scale }
}

function startPan(event: PointerEvent) {
  if (!event.isPrimary || event.button !== 0 || !camera.value ||
      (event.target instanceof Element && event.target.closest('button, a'))) return
  move = { pointerId: event.pointerId, start: { x: event.clientX, y: event.clientY }, camera: camera.value }
  viewport.value?.setPointerCapture(event.pointerId)
  dragging.value = true
}

function movePan(event: PointerEvent) {
  if (move?.pointerId !== event.pointerId) return
  pan({ x: event.clientX - move.start.x, y: event.clientY - move.start.y }, move.camera)
}

function endPan(event: PointerEvent) {
  if (move?.pointerId !== event.pointerId) return
  move = undefined
  dragging.value = false
}

function onMapKey(event: KeyboardEvent) {
  if (event.currentTarget !== event.target) return
  const offsets: Record<string, Position> = {
    ArrowLeft: { x: 45, y: 0 },
    ArrowRight: { x: -45, y: 0 },
    ArrowUp: { x: 0, y: 45 },
    ArrowDown: { x: 0, y: -45 },
  }
  if (event.key === '+' || event.key === '=') zoom(1.5)
  else if (event.key === '-') zoom(1 / 1.5)
  else if (event.key === 'Home') fitMap()
  else if (Object.hasOwn(offsets, event.key)) pan(offsets[event.key]!)
  else return
  event.preventDefault()
}

function pathsByClass(features: Feature[], classes: string[], close: boolean) {
  const paths = new Map<string, Path2D>()
  for (const [kind, points] of features) {
    const category = classes[kind]
    const first = points[0]
    if (!category || !first) continue
    let path = paths.get(category)
    if (!path) {
      path = new Path2D()
      paths.set(category, path)
    }
    const start = project(...first)
    path.moveTo(start.x, start.y)
    for (let index = 1; index < points.length; index += 1) {
      const point = project(...points[index]!)
      path.lineTo(point.x, point.y)
    }
    if (close) path.closePath()
  }
  return paths
}

const roadPaint = [
  { kind: 'path', color: '#e8e4da', width: 0.55 },
  { kind: 'local', color: '#e0dccf', width: 0.68 },
  { kind: 'water', color: '#bad1db', width: 1.15 },
  { kind: 'secondary', color: '#dad5c8', width: 1.25 },
  { kind: 'arterial', color: '#cdc6b7', width: 2.15 },
  { kind: 'major', color: '#beb5a4', width: 2.8 },
]

function drawMap() {
  renderFrame = 0
  const layer = canvas.value
  const current = camera.value
  const ctx = layer?.getContext('2d')
  const { width, height } = size.value
  if (!layer || !current || !ctx || !width || !height) return
  const density = Math.min(window.devicePixelRatio || 1, 2)
  const pixelWidth = Math.round(width * density)
  const pixelHeight = Math.round(height * density)
  if (layer.width !== pixelWidth) layer.width = pixelWidth
  if (layer.height !== pixelHeight) layer.height = pixelHeight
  ctx.setTransform(density, 0, 0, density, 0, 0)
  ctx.clearRect(0, 0, width, height)
  if (!geometry.value) return

  ctx.translate(width / 2, height / 2)
  ctx.scale(current.scale, current.scale)
  ctx.translate(-current.x, -current.y)
  ctx.fillStyle = '#f7f5ef'
  const coverageWidth = coverage.right - coverage.left
  const coverageHeight = coverage.bottom - coverage.top
  ctx.fillRect(coverage.left, coverage.top, coverageWidth, coverageHeight)
  ctx.save()
  ctx.beginPath()
  ctx.rect(coverage.left, coverage.top, coverageWidth, coverageHeight)
  ctx.clip()
  for (const [kind, path] of geometry.value.areas) {
    ctx.fillStyle = kind === 'water' ? '#c1d9e2' : '#e1e9d8'
    ctx.fill(path)
  }
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  for (const paint of roadPaint) {
    const path = geometry.value.roads.get(paint.kind)
    if (!path) continue
    ctx.strokeStyle = paint.color
    ctx.lineWidth = paint.width / current.scale
    ctx.stroke(path)
  }
  ctx.restore()
}

function queueDraw() {
  if (!renderFrame) renderFrame = requestAnimationFrame(drawMap)
}

async function loadBasemap() {
  try {
    const response = await fetch(basemapUrl, { signal: loading.signal })
    if (!response.ok) throw new Error('Basemap unavailable')
    const data: Basemap = await response.json()
    if (!loading.signal.aborted) {
      geometry.value = {
        roads: pathsByClass(data.roads, data.roadClasses, false),
        areas: pathsByClass(data.areas, data.roadClasses, true),
      }
    }
  } catch {
    if (!loading.signal.aborted) basemapUnavailable.value = true
  }
}

function measure() {
  if (!viewport.value) return
  size.value = { width: viewport.value.clientWidth, height: viewport.value.clientHeight }
}

onMounted(() => {
  measure()
  observer = new ResizeObserver(measure)
  if (viewport.value) observer.observe(viewport.value)
  void loadBasemap()
})
watch([size, camera, geometry], queueDraw)
onBeforeUnmount(() => {
  observer?.disconnect()
  if (renderFrame) cancelAnimationFrame(renderFrame)
  loading.abort()
})

const markerIcons: Record<FleetMapMarker['kind'], string> = {
  rider: 'riders',
  pickup: 'inventory_2',
  dropoff: 'location_on',
  hub: 'storefront',
  incident: 'warning',
}

</script>

<template>
  <div ref="viewport" class="fleet-map" :class="{ 'is-dragging': dragging }" role="region" tabindex="0"
    :aria-label="t('Fleet map of Lomé', 'Carte de la flotte à Lomé')" :aria-describedby="instructionsId"
    @pointerdown="startPan" @pointermove="movePan" @pointerup="endPan" @pointercancel="endPan"
    @lostpointercapture="endPan" @keydown="onMapKey">
    <span :id="instructionsId" class="sr-only">
      {{ t('Use arrow keys to pan, plus and minus to zoom, and Home to fit visible fleet markers.', 'Utilisez les flèches pour déplacer la carte, les touches plus et moins pour zoomer et Début pour cadrer les repères affichés.') }}
    </span>
    <canvas ref="canvas" class="fleet-map-canvas" aria-hidden="true" />

    <div v-if="basemapUnavailable || outsideCoverage" class="fleet-map-coverage">
      <span v-if="basemapUnavailable">{{ t('Street map unavailable', 'Plan des rues indisponible') }}</span>
      <span v-else>{{ t(outsideCoverage + ' outside street map coverage', outsideCoverage + ' hors de la zone cartographiée') }}</span>
    </div>

    <button v-for="marker in visibleMarkers" :key="marker.id" type="button" class="fleet-map-marker"
      :class="{ 'marker-label-left': marker.screen.x > size.width - 156 }" :data-kind="marker.kind"
      :data-marker-id="marker.id" :aria-pressed="selectedId === marker.id" :aria-label="marker.label" :title="marker.label"
      :style="{ left: marker.screen.x + 'px', top: marker.screen.y + 'px' }" @click="emit('select', marker.id)">
      <AdminIcon :name="markerIcons[marker.kind]" :size="17" />
      <span v-if="selectedId === marker.id" class="fleet-map-marker-label" aria-hidden="true">{{ marker.label }}</span>
    </button>

    <div class="fleet-map-controls" role="group" :aria-label="t('Map controls', 'Commandes de la carte')">
      <button type="button" class="secondary" :aria-label="t('Zoom in', 'Zoom avant')" @click="zoom(1.5)">+</button>
      <button type="button" class="secondary" :aria-label="t('Zoom out', 'Zoom arrière')" @click="zoom(1 / 1.5)">−</button>
      <button type="button" class="secondary" :aria-label="t('Fit fleet markers', 'Cadrer les repères')" @click="fitMap">
        <span aria-hidden="true">◎</span>
      </button>
    </div>

    <a v-if="geometry" class="fleet-map-attribution" href="https://www.openstreetmap.org/copyright"
      target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>
  </div>
</template>

<style scoped>
.fleet-map {
  position: relative;
  flex: 1 0 auto;
  min-inline-size: 0;
  min-block-size: clamp(300px, 50vh, 460px);
  overflow: hidden;
  isolation: isolate;
  background-color: #edeae2;
  background-image: repeating-linear-gradient(45deg, transparent 0 7px, #dcd7ca55 7px 8px);
  cursor: grab;
  touch-action: none;
}
.fleet-map:focus-visible { outline: 2px solid var(--dispatch-focus); outline-offset: -2px; }
.fleet-map.is-dragging { cursor: grabbing; }
.fleet-map-canvas { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.fleet-map-coverage {
  position: absolute;
  z-index: 4;
  inset-block-start: 10px;
  inset-inline-start: 10px;
  padding: 3px 6px;
  border: 1px solid var(--line);
  border-radius: 3px;
  color: var(--muted);
  background: var(--surface);
  font-size: 11px;
  pointer-events: none;
}
.fleet-map-marker {
  --marker-fill: var(--green);
  position: absolute;
  z-index: 1;
  width: 31px;
  height: 31px;
  min-height: 31px;
  display: grid;
  place-items: center;
  padding: 0;
  border: 2px solid var(--surface);
  border-radius: 50%;
  color: #fff;
  background: var(--marker-fill);
  box-shadow: 0 1px 4px #2923132b;
  transform: translate(-50%, -50%);
}
.fleet-map-marker[data-kind='hub'] { --marker-fill: #275b45; }
.fleet-map-marker[data-kind='pickup'], .fleet-map-marker[data-kind='dropoff'] { --marker-fill: #946325; }
.fleet-map-marker[data-kind='incident'] { --marker-fill: #a63e30; }
.fleet-map-marker:hover, .fleet-map-marker[aria-pressed='true'] {
  z-index: 3;
  background: var(--marker-fill);
  outline: 2px solid var(--dispatch-focus);
  outline-offset: 1px;
}
.fleet-map-marker-label {
  position: absolute;
  inset-block-start: 50%;
  inset-inline-start: calc(100% + 6px);
  max-inline-size: 136px;
  width: max-content;
  padding: 4px 7px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--surface);
  color: var(--ink);
  box-shadow: 0 2px 6px #2923131a;
  transform: translateY(-50%);
  pointer-events: none;
  text-align: start;
  font-size: 11px;
  overflow-wrap: anywhere;
}
.marker-label-left .fleet-map-marker-label { inset-inline: auto calc(100% + 6px); }
.fleet-map-controls {
  position: absolute;
  z-index: 5;
  inset-block-start: 10px;
  inset-inline-end: 10px;
  display: grid;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--surface);
  box-shadow: 0 1px 5px #2923131a;
}
.fleet-map-controls .secondary { width: 32px; height: 32px; min-height: 32px; padding: 0; border: 0; border-radius: 0; font-size: 18px; }
.fleet-map-controls .secondary + .secondary { border-block-start: 1px solid var(--line); }
.fleet-map-controls .secondary:first-child { border-start-start-radius: 5px; border-start-end-radius: 5px; }
.fleet-map-controls .secondary:last-child { border-end-start-radius: 5px; border-end-end-radius: 5px; }
.fleet-map-controls button:focus-visible { z-index: 1; outline-offset: -2px; }
.fleet-map-attribution {
  position: absolute;
  z-index: 4;
  inset-inline-end: 0;
  inset-block-end: 0;
  padding: 2px 5px;
  color: var(--muted);
  background: var(--surface);
  font-size: 10px;
}
</style>
