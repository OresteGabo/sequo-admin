import { onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue'
import type { AdminControlRequest } from './adminControls.ts'
import { AdminRequestError } from './adminErrors.ts'

const workspaceFeatures = [
  'rider-monitor', 'live-map', 'incidents', 'kyc-verification', 'settlements', 'rider-payout-accounts',
] as const
export type WorkspaceFeature = typeof workspaceFeatures[number]

const knownFeatures = new Set<string>(workspaceFeatures)

export function parseWorkspaceCapabilities(response: unknown): ReadonlySet<WorkspaceFeature> {
  const features = (response as { features?: unknown } | null)?.features
  if (!Array.isArray(features) || features.some(feature => typeof feature !== 'string')) {
    throw new Error('Invalid workspace capabilities.')
  }
  return new Set(features.filter((feature): feature is WorkspaceFeature => knownFeatures.has(feature)))
}

export function useWorkspaceCapabilities(
  account: Readonly<Ref<string>>,
  online: Readonly<Ref<boolean>>,
  request: AdminControlRequest,
) {
  const features = shallowRef<ReadonlySet<WorkspaceFeature>>(new Set())
  const loading = ref(false)
  let requestVersion = 0

  async function refresh() {
    if (!account.value || !online.value || loading.value) return
    const version = ++requestVersion
    loading.value = true
    try {
      const current = parseWorkspaceCapabilities(await request<unknown>('/api/admin/web/workspace-capabilities'))
      if (version === requestVersion) features.value = current
    } catch (failure) {
      // A server without the discovery route cannot safely advertise the newer tools.
      if (
        version === requestVersion && failure instanceof AdminRequestError &&
        [403, 404, 410].includes(failure.status ?? 0)
      ) features.value = new Set()
    } finally {
      if (version === requestVersion) loading.value = false
    }
  }

  watch([account, online], ([id, connected], [previousId]) => {
    if (id !== previousId || !connected) {
      requestVersion++
      loading.value = false
    }
    if (id !== previousId) features.value = new Set()
    if (connected) void refresh()
  }, { immediate: true, flush: 'sync' })
  onScopeDispose(() => { requestVersion++ })

  return { loading, refresh, supports: (feature: WorkspaceFeature) => features.value.has(feature) }
}
