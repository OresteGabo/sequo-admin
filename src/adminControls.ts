import { AdminDisplayError } from './adminErrors.ts'
import { t } from './adminLocale.ts'
import { translateAdminControlCopy } from './adminControlCopy.ts'
import { hasAdminRole } from './adminPermissions.ts'
import { hasAdminReference } from './adminReferences.ts'
import { merchantStoreControl } from './merchantStore.ts'

/** Supported operator contracts only. Authentication and server role/state guards stay authoritative. */
export type AdminControlGroup = 'users' | 'merchants' | 'catalog' | 'riders' | 'orders' | 'deliveries' | 'relay' | 'returns' | 'payments' | 'commissions' | 'negotiations' | 'cooperatives' | 'benefits' | 'notifications' | 'audit' | 'settings'
export type AdminControlMethod = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
export type AdminControlRequest = <T>(path: string, retryAfterRefresh?: boolean, method?: AdminControlMethod, body?: unknown) => Promise<T>
export type AdminControlValues = Record<string, unknown>
export const adminControlPendingKey = (actorId: string, controlId: string) => `sequo_admin_control_pending:${actorId}:${controlId}`
export const hiddenAdminActionFields = ['idempotencyKey', 'eventId', 'expectedUpdatedAt', 'expectedRevision', 'expectedRelayPointId', 'expectedStatus']
export type AdminControlField = {
  name: string; label: string; type: 'string' | 'number' | 'boolean' | 'enum' | 'datetime'
  location: 'path' | 'query' | 'body'; required?: boolean; options?: readonly string[]
  requireTrue?: boolean
  description?: string; placeholder?: string; defaultValue?: string | number | boolean
  valueFrom?: string; integer?: boolean; min?: number; max?: number; maxLength?: number
}
export type AdminControlColumn = { key: string; label: string; format?: 'text' | 'money' | 'date' | 'boolean' | 'count' }
export type AdminControlRead = {
  path: string; fields?: readonly AdminControlField[]; resultPath?: string; shape: 'list' | 'record'
  rowId: string; columns: readonly AdminControlColumn[]
}
export type AdminControlAction = {
  id: string; label: string; description?: string; supported: boolean; reason?: string
  method: Exclude<AdminControlMethod, 'GET'>; path: string; fields: readonly AdminControlField[]
  allowedRoles?: readonly string[]
  confirmation: string; readback?: { controlId: string; values?: Record<string, string> }
}
export type AdminControlDescriptor = {
  id: string; group: AdminControlGroup; label: string; description: string; supported: boolean; reason?: string; allowedRoles?: readonly string[]
  read?: AdminControlRead; actions: readonly AdminControlAction[]
}
export type AdminControlReadResult = { controlId: string; data: unknown; rows: Record<string, unknown>[] }
export type AdminControlActionResult = {
  acknowledged: true; response: unknown; readback: AdminControlReadResult | null; readbackError: string | null
}
export type BuiltAdminControlRequest = { path: string; method: AdminControlMethod; body?: Record<string, unknown> }

const idField = (name: string, label: string, location: AdminControlField['location'] = 'path', valueFrom = 'id'): AdminControlField => ({ name, label: label.replace(/\bID\b/g, "reference"), location, valueFrom, type: 'string', required: true, maxLength: 128 })
const merchantQuery: AdminControlField = { ...idField('merchantId', 'Merchant ID', 'query', 'merchantId'), required: true }
const bodyText = (name: string, label: string, required = true): AdminControlField => ({ name, label, type: 'string', location: 'body', required, maxLength: 2000 })
const numeric = (name: string, label: string, location: AdminControlField['location'] = 'body', min = 0, max = 2147483647): AdminControlField => ({ name, label, type: 'number', location, integer: true, min, max, required: true })
const choice = (name: string, label: string, options: readonly string[], location: AdminControlField['location'] = 'body'): AdminControlField => ({ name, label, options, location, type: 'enum', required: true })
const cols = (...keys: string[]): AdminControlColumn[] => keys.map(key => ({ key, label: (key.split('.').at(-1)! === 'subOrderCode' ? 'Merchant order reference' : key.split('.').at(-1)! === 'id' ? 'Reference' : hasAdminReference(key.split('.').at(-1)!) ? key.split('.').at(-1)!.replace(/Id$/, 'Reference') : key.split('.').at(-1)!).replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase()), ...(key.endsWith('Cfa') ? { format: 'money' as const } : key.endsWith('At') ? { format: 'date' as const } : {}) }))
const pageLimit: AdminControlField = { ...numeric('limit', 'Maximum records', 'query', 1, 100), defaultValue: 50 }
const unavailable = (id: string, group: AdminControlGroup, label: string, reason: string): AdminControlDescriptor => ({ id, group, label, description: reason, supported: false, reason, actions: [] })
const adminRead = (id: string, group: AdminControlGroup, label: string, path: string, columns: readonly AdminControlColumn[], resultPath?: string, description = 'Authenticated server records. Refresh to read the current persisted state.', rowId = 'id'): AdminControlDescriptor => ({ id, group, label, description, supported: true, read: { path, shape: 'list', rowId, columns, fields: [pageLimit], ...(resultPath ? { resultPath } : {}) }, actions: [] })
const merchantOrderStatuses = ['MERCHANT_PENDING', 'ACCEPTED', 'PREPARING', 'PACKED_READY', 'HANDED_TO_COURIER', 'REJECTED', 'CANCELLED']
const missionStatuses = ['CREATED', 'OFFERED_TO_COURIER', 'ACCEPTED_BY_COURIER', 'PICKED_UP_FROM_SELLER', 'DEPOSITED_AT_RELAY', 'HANDED_TO_SEQUO', 'DELIVERED_TO_CUSTOMER', 'RELEASED_BY_RELAY', 'PROBLEM_REPORTED', 'CANCELLED']
const missionId = idField('missionId', 'Mission ID')
const parcelId = idField('parcelId', 'Parcel ID')
const returnId = idField('returnId', 'Return ID')
const cooperativeId = idField('cooperativeId', 'Cooperative ID')
const subOrderId = idField('subOrderId', 'Merchant order ID')
const keyField: AdminControlField = { ...bodyText('idempotencyKey', 'Stable retry key'), maxLength: 128, description: 'Keep the same key and identical fields if the response is lost.' }
const directoryPage: AdminControlField = { ...numeric('page', 'Page', 'query', 0), defaultValue: 0 }
const directoryQuery: AdminControlField = { name: 'q', label: 'Search directory', type: 'string', location: 'query', maxLength: 160 }
const accountRoles = ['CUSTOMER', 'MERCHANT_OWNER', 'MERCHANT_STAFF', 'COURIER', 'RELAY_PARTNER', 'ADMIN', 'STAFF_MANAGER', 'SUPER_ADMIN']
const deletionReviewTransitions: Readonly<Record<string, readonly string[]>> = {
  REQUESTED: ['UNDER_REVIEW', 'APPROVED', 'REJECTED', 'CANCELLED'],
  UNDER_REVIEW: ['APPROVED', 'REJECTED', 'CANCELLED'],
  APPROVED: ['COMPLETED', 'CANCELLED'],
}
const deletionReviewStatuses = [...new Set(Object.values(deletionReviewTransitions).flat())]
const cancellationDecisions = ['CONTINUE_FULFILLMENT', 'CANCEL_ORDER']
export const availableDeletionReviewStatuses = (status: unknown): readonly string[] =>
  typeof status === 'string' && Object.hasOwn(deletionReviewTransitions, status) ? deletionReviewTransitions[status]! : []
export function availableMerchantCancellationDecisions(record: Record<string, unknown> | null): readonly string[] {
  const decisions = record?.availableReviewDecisions
  return record?.reviewStatus === 'OPEN' && Array.isArray(decisions)
    ? cancellationDecisions.filter(decision => decisions.includes(decision)) : []
}
const cancellationOperationId = idField('operationId', 'Cancellation case ID')
const deletionRequestId = idField('deletionRequestId', 'Deletion request ID')
const deliveryMissionActions: readonly AdminControlAction[] = [
  ...[['assign', 'Assign courier'], ['reassign', 'Reassign courier']].map(([id, label]): AdminControlAction => ({ id: id!, label: label!, supported: true, method: 'POST', path: `/api/delivery/missions/{missionId}/${id}`, fields: [missionId, idField('courierId', 'Courier ID', 'body', 'courierId'), { ...bodyText('reason', 'Assignment reason'), maxLength: 1000 }, keyField], confirmation: `${label} on this mission? Confirm the current assignment and availability.`, readback: { controlId: 'delivery-mission-detail' } })),
  { id: 'assign-policy', label: 'Assign using dispatch policy', supported: true, method: 'POST', path: '/api/delivery/missions/{missionId}/assign-policy', fields: [missionId, { ...bodyText('reason', 'Assignment reason'), maxLength: 1000 }, keyField], confirmation: 'Choose an eligible available courier using the server dispatch policy and record your reason? No client workforce, pay estimate or priority override is accepted.', readback: { controlId: 'delivery-mission-detail' } },
  { id: 'offer', label: 'Offer assigned mission', supported: true, method: 'POST', path: '/api/delivery/missions/{missionId}/offer', fields: [missionId, { ...bodyText('reason', 'Offer reason'), maxLength: 1000 }, keyField], confirmation: 'Offer this assigned mission to its recorded courier?', readback: { controlId: 'delivery-mission-detail' } },
  ...[['cancel', 'Cancel mission'], ['force-problem', 'Report operational problem']].map(([id, label]): AdminControlAction => ({ id: id!, label: label!, supported: true, method: 'POST', path: `/api/delivery/missions/{missionId}/${id}`, fields: [missionId, bodyText('reason', 'Reason')], confirmation: `${label}? The recorded server state will be changed.`, readback: { controlId: 'delivery-mission-detail' } })),
  {
    id: 'relay-reroute', label: 'Reroute to an approved relay', supported: true,
    allowedRoles: ['ADMIN', 'STAFF_MANAGER', 'SUPER_ADMIN'],
    method: 'POST', path: '/api/delivery/missions/{missionId}/relay-reroute',
    description: 'Choose an available relay after the customer approves the change. The rider keeps the parcel until the new relay confirms receipt.',
    reason: 'Select a reported delivery problem with the parcel still in rider custody.',
    fields: [
      missionId,
      { ...idField('relayPointId', 'New relay reference', 'body'), valueFrom: undefined },
      { name: 'customerApproved', label: 'Customer approved the new relay', type: 'boolean', location: 'body', required: true, requireTrue: true },
      { ...bodyText('reason', 'Reason for the relay change'), maxLength: 1000 },
      { ...idField('expectedRelayPointId', 'Current relay record', 'body', 'relayPointId'), required: false },
      { ...bodyText('expectedUpdatedAt', 'Current mission revision'), valueFrom: 'updatedAt', maxLength: 64 },
      keyField,
    ],
    confirmation: 'Record the customer-approved relay change for this mission?',
    readback: { controlId: 'delivery-mission-detail' },
  },
  { id: 'resolve-problem', label: 'Resolve reported problem', supported: true, reason: 'Select a reported problem with the parcel confirmed at pickup.', method: 'POST', path: '/api/delivery/missions/{missionId}/resolve-problem', fields: [missionId, choice('action', 'Resolution', ['REQUEUE_FOR_DISPATCH', 'CANCEL_MISSION']), { ...bodyText('reason', 'Reason'), maxLength: 1000 }, { ...idField('replacementCourierId', 'Replacement courier ID', 'body'), valueFrom: undefined, required: false }], confirmation: 'Apply this recorded resolution? Requeue remains subject to dispatch and custody checks.', readback: { controlId: 'delivery-mission-detail' } },
]

const directoryControl = (kind: 'users' | 'merchants', label: string, columns: readonly AdminControlColumn[]): AdminControlDescriptor => ({
  id: kind, group: kind, label, supported: true, description: 'Search the complete directory and move through results by page.',
  read: { path: `/api/admin/web/${kind}/search`, shape: 'list', rowId: 'id', columns, resultPath: 'items',
    fields: [directoryQuery, directoryPage, pageLimit, ...(kind === 'users' ? [{ ...choice('role', 'Account role', [...accountRoles, 'SUPPORT_AGENT'], 'query'), required: false }] : [])] },
  actions: [],
})

function relayOperatorActions(sitePath = ''): AdminControlAction[] {
  const siteField = idField('relayPointId', 'Relay site ID', 'path', `${sitePath}id`)
  const revision = { ...bodyText('expectedUpdatedAt', 'Current server revision'), valueFrom: `${sitePath}updatedAt`, maxLength: 64 }
  return [
    { id: 'assign-operator', label: 'Assign or replace relay operator', supported: true, allowedRoles: ['STAFF_MANAGER', 'SUPER_ADMIN'], method: 'PUT',
      path: '/api/admin/web/relay-sites/{relayPointId}/operator',
      fields: [siteField, idField('operatorUserId', 'Existing operator user ID', 'body', `${sitePath}operatorUserId`), revision, { ...bodyText('reason', 'Assignment reason'), maxLength: 1000 }, keyField],
      confirmation: 'Assign this authorized operator to the selected relay site? For an inactive hub, this prepares the assignment for an Owner to restore the site.',
      readback: { controlId: 'relay-site-detail' } },
    { id: 'remove-operator', label: 'Remove relay operator assignment', supported: true, allowedRoles: ['STAFF_MANAGER', 'SUPER_ADMIN'], method: 'DELETE',
      path: '/api/admin/web/relay-sites/{relayPointId}/operator', fields: [siteField, revision, { ...bodyText('reason', 'Removal reason'), maxLength: 1000 }, keyField],
      confirmation: 'Remove the operator assignment from this relay site? Existing parcel and actor history is retained.', readback: { controlId: 'relay-site-detail' } },
  ]
}
const custodyFields = [parcelId, { ...bodyText('eventId', 'Unique event ID'), maxLength: 128 }, keyField, bodyText('metadata', 'Operator note')]
const productFields: readonly AdminControlField[] = [
  { name: 'merchantId', label: 'Merchant reference', location: 'body', type: 'string', required: true, maxLength: 128 },
  { name: 'name', label: 'Product name', location: 'body', type: 'string', required: true, maxLength: 180 },
  { name: 'kind', label: 'Product policy', location: 'body', type: 'enum', options: ['SellerSpecific', 'GenericSealedItem'], defaultValue: 'SellerSpecific' },
  { name: 'status', label: 'Initial state', location: 'body', type: 'enum', options: ['INACTIVE', 'ACTIVE'], defaultValue: 'INACTIVE', description: 'Publication remains subject to the server photo policy.' },
  { name: 'category', label: 'Category', location: 'body', type: 'string', maxLength: 128 },
  { name: 'subcategory', label: 'Subcategory', location: 'body', type: 'string', maxLength: 128 },
  { name: 'detail', label: 'Description', location: 'body', type: 'string', maxLength: 500 },
  { name: 'basePriceCfa', label: 'Price (CFA)', location: 'body', type: 'number', integer: true, min: 0 },
  { name: 'bargainingEnabled', label: 'Bargaining enabled', location: 'body', type: 'boolean' },
]
const productPatchFields: readonly AdminControlField[] = [idField('productId', 'Product ID'), ...productFields
  .filter(field => field.name !== 'merchantId' && field.name !== 'kind')
  .map(field => ({ ...field, required: false, defaultValue: undefined, valueFrom: field.name === 'basePriceCfa' ? 'priceCfa' : field.name }))]

const courierWorkforceAction: AdminControlAction = {
  id: 'workforce', label: 'Change recorded workforce', supported: true, allowedRoles: ['STAFF_MANAGER', 'SUPER_ADMIN'],
  method: 'PUT', path: '/api/admin/web/couriers/{courierId}/workforce',
  fields: [idField('courierId', 'Courier ID', 'path', 'courier.id'),
    { ...choice('workforceType', 'Workforce', ['SequoSalaried', 'Freelancer']), valueFrom: 'courier.workforceType' },
    { ...bodyText('expectedUpdatedAt', 'Current server revision'), valueFrom: 'courier.updatedAt', maxLength: 64 },
    { ...bodyText('reason', 'Change reason'), maxLength: 1000 }, keyField],
  confirmation: 'Change this existing rider’s workforce classification? Confirm authorization and current assignments. Existing missions and recorded earnings retain their historical workforce.',
  readback: { controlId: 'courier-detail' },
}

const directoryGuard = [
  { ...bodyText('expectedUpdatedAt', 'Current record revision'), valueFrom: 'record.updatedAt', maxLength: 64 },
  { ...bodyText('reason', 'Reason for this change'), maxLength: 1000 }, keyField,
]
const ownerProfile = (kind: 'accounts' | 'merchants' | 'couriers' | 'hubs', group: AdminControlGroup, label: string, field: string): AdminControlDescriptor => {
  const reference = idField(field, `${label} reference`, 'path', 'record.id')
  const path = `/api/admin/web/directory/${kind}/{${field}}`
  const edits: AdminControlField[] = kind === 'couriers'
    ? [{ ...choice('vehicleType', 'Vehicle', ['Moto', 'Bicycle', 'Car', 'Van']), valueFrom: 'record.vehicleType' }]
    : kind === 'hubs' ? [] : [{ ...bodyText('name', kind === 'accounts' ? 'Display name' : 'Vendor name'), maxLength: 160, valueFrom: 'record.name' }]
  const actions: AdminControlAction[] = edits.length ? [{ id: 'edit', label: 'Save profile changes', supported: true, allowedRoles: ['SUPER_ADMIN'], method: 'PATCH', path,
    fields: [reference, ...edits, ...directoryGuard], confirmation: 'Save the reviewed profile details? Login email, phone, financial records and past orders are preserved.', readback: { controlId: `owner-${kind}` } }] : []
  if (kind !== 'accounts') {
    actions.push({ id: 'archive', label: `Remove ${label.toLowerCase()} from service`, supported: true, allowedRoles: ['SUPER_ADMIN'], method: 'DELETE', path,
      fields: [reference, ...directoryGuard], confirmation: 'Remove this profile from service? Active work must be resolved first. Its history remains available and it can be restored later.', readback: { controlId: `owner-${kind}` } },
    { id: 'restore', label: `Restore ${label.toLowerCase()} to service`, supported: true, allowedRoles: ['SUPER_ADMIN'], method: 'PATCH', path,
      fields: [reference, { ...choice('status', 'Restored profile state', ['ACTIVE']), defaultValue: 'ACTIVE' }, ...directoryGuard], confirmation: 'Restore this profile for future service? An active account with the required personnel role must already be assigned.', readback: { controlId: `owner-${kind}` } })
  }
  return { id: `owner-${kind}`, group, label: `${label} profile and removal`, supported: true, allowedRoles: ['SUPER_ADMIN'],
    description: kind === 'accounts' ? 'Edit a personnel display name here. Use Account access and roles to suspend or restore access, remove roles, or appoint administrators. Email and phone changes require identity verification.'
      : `Edit and remove ${label.toLowerCase()} profiles from service while keeping their orders, earnings and actor history. Resolve active work before removal. ${kind === 'hubs' ? 'Assign an eligible operator before you restore an inactive hub. Use hub setup for its location and storage slots.' : kind === 'couriers' ? 'Use Riders and workforce for contract classification; edit the linked account in Users to change the name.' : 'Use Store settings for availability and opening hours.'}`,
    read: { path, fields: [reference], shape: 'record', rowId: 'record.id', columns: kind === 'accounts' ? cols('record.id', 'record.name', 'record.email', 'record.phoneNumber', 'record.status', 'record.roles', 'record.updatedAt', 'history') : kind === 'couriers' ? cols('record.id', 'record.vehicleType', 'record.status', 'record.updatedAt', 'history') : cols('record.id', 'record.name', 'record.status', 'record.updatedAt', 'history') }, actions }
}

export const adminControlCatalog: readonly AdminControlDescriptor[] = [

  {
    id: 'catalog-products', group: 'catalog', label: 'Products', supported: true,
    description: 'Live catalog including inactive records for authorized administrators. Server policy controls publishing and product photos.',
    read: { path: '/api/catalog/products', shape: 'list', rowId: 'id', fields: [{ ...merchantQuery, required: false }, { ...idField('productId', 'Product reference', 'query'), required: false },
      { name: 'includeArchived', label: 'Include inactive / archived', location: 'query', type: 'boolean', defaultValue: true }],
      columns: [{ key: 'name', label: 'Product' }, { key: 'merchantId', label: 'Merchant' }, { key: 'status', label: 'State' }, { key: 'priceCfa', label: 'Price', format: 'money' }, { key: 'bargainingEnabled', label: 'Negotiable', format: 'boolean' }] },
    actions: [
      { id: 'edit', label: 'Save product changes', supported: true, method: 'PATCH', path: '/api/catalog/products/{productId}', fields: productPatchFields,
        confirmation: 'Apply these product changes? Existing orders keep their recorded prices.', readback: { controlId: 'catalog-products' } },
      { id: 'archive', label: 'Archive product', supported: true, method: 'POST', path: '/api/catalog/products/{productId}/archive', fields: [idField('productId', 'Product ID')],
        confirmation: 'Archive this catalog product? Existing order history is retained.', readback: { controlId: 'catalog-products' } },
    ],
  },
  {
    id: 'merchant-support-offer', group: 'catalog', label: 'Shop support', supported: true, allowedRoles: ['ADMIN'],
    description: 'Help the selected shop create an offer.',
    actions: [{
      id: 'create', label: 'Create an offer', supported: true, method: 'POST', path: '/api/catalog/products', fields: productFields,
      description: 'Use this form when a seller asks for help creating an offer. For a Product Library item, guide the seller through SequoVendor.',
      confirmation: 'Create the offer for this shop? Check the catalog before retrying if you do not see a confirmation.',
      readback: { controlId: 'catalog-products', values: { productId: 'response.id' } },
    }],
  },
  { id: 'order-detail', group: 'orders', label: 'Order lines, destination and history', supported: true, description: 'Actual recorded product quantities, options, destination and actor events. Unavailable legacy snapshots stay explicitly unavailable.', read: { path: '/api/admin/web/orders/{orderId}', fields: [idField('orderId', 'Order ID')], shape: 'record', rowId: 'order.id', columns: cols('order.id', 'order.orderStatus', 'order.paymentStatus', 'snapshotState', 'lines', 'history') }, actions: [] },
  {
    id: 'couriers', group: 'riders', label: 'Riders and workforce', supported: true, description: 'Existing rider accounts, recorded workforce and availability. Workforce changes require an exact revision, reason and stable retry key; historical mission snapshots are preserved.',
    read: { path: '/api/admin/web/couriers', shape: 'list', rowId: 'id', columns: cols('displayName', 'status', 'workforceType', 'activeMissionCount', 'updatedAt') },
    actions: [{ ...courierWorkforceAction, fields: courierWorkforceAction.fields.map(field => ({
      ...field, valueFrom: field.valueFrom?.replace(/^courier\./, ''),
    })) }],
  },
  ownerProfile('couriers', 'riders', 'Rider', 'courierId'),
  { id: 'courier-detail', group: 'riders', label: 'Rider detail and workforce history', supported: true, description: 'Recorded rider profile and workforce changes.',
    read: { path: '/api/admin/web/couriers/{courierId}', fields: [idField('courierId', 'Courier ID')], shape: 'record', rowId: 'courier.id', columns: cols('courier.displayName', 'courier.status', 'courier.workforceType', 'courier.vehicleType', 'courier.activeMissionCount', 'history') },
    actions: [courierWorkforceAction] },
  { id: 'courier-pay-overview', group: 'riders', label: 'Recorded rider pay', supported: true, description: 'Accruals, holds and adjustments recorded for this rider. Provider transfers remain unavailable until integrated.',
    read: { path: '/api/admin/web/couriers/{courierId}', fields: [idField('courierId', 'Courier ID')], shape: 'record', rowId: 'courier.id',
      columns: cols('payOverview.earnedTotalCfa', 'payOverview.availableBalanceCfa', 'payOverview.onHoldCfa', 'payOverview.reviewRequiredCfa', 'payOverview.unverifiedTransferCfa', 'payOverview.settledMissionCount', 'payOverview.transferStatus') }, actions: [] },
  {
    id: 'rider-delivery-history', group: 'riders', label: 'Completed delivery history', supported: true,
    description: 'Recorded customer deliveries and relay releases for the selected rider.',
    read: {
      path: '/api/delivery/missions', shape: 'list', rowId: 'id',
      fields: [
        idField('courierId', 'Courier ID', 'query', 'courierId'),
        { ...choice('status', 'Completion status', ['DELIVERED_TO_CUSTOMER', 'RELEASED_BY_RELAY'], 'query'), defaultValue: 'DELIVERED_TO_CUSTOMER' },
      ],
      columns: cols('deliveryCode', 'orderId', 'status', 'destinationType', 'updatedAt'),
    },
    actions: [],
  },
  {
    id: 'relay-site-management', group: 'relay', label: 'Relay sites and assigned operators', supported: true, description: 'Existing relay sites and current operator assignments. Reassign only an authorized existing operator; an assignment does not grant a role or create an account.',
    read: { path: '/api/admin/web/relay-sites', shape: 'list', rowId: 'id', columns: cols('name', 'status', 'operatorDisplayName', 'city', 'neighborhood', 'updatedAt') },
    actions: relayOperatorActions(),
  },
  ownerProfile('hubs', 'relay', 'Hub', 'relayPointId'),
  { id: 'relay-logical-slots', group: 'relay', label: 'Logical storage slots', supported: true, description: 'Recorded storage slot availability and reason at an existing site. This read does not control locks or physical hardware.', read: { path: '/api/admin/web/relay-sites/{relayPointId}/slots', fields: [idField('relayPointId', 'Relay site ID')], shape: 'list', rowId: 'id', columns: cols('lockerCode', 'status', 'availabilityReason', 'expectedAvailableAt', 'updatedAt') }, actions: [] },
  { id: 'relay-site-detail', group: 'relay', label: 'Relay assignment and history', supported: true, description: 'Assign or remove an operator on the selected relay site and review the recorded history.', read: { path: '/api/admin/web/relay-sites/{relayPointId}', fields: [idField('relayPointId', 'Relay site ID')], shape: 'record', rowId: 'site.id', columns: cols('site.name', 'site.status', 'site.operatorDisplayName', 'history') }, actions: relayOperatorActions('site.') },

  directoryControl('users', 'Accounts', cols('id', 'displayName', 'email', 'phoneNumber', 'status', 'active', 'roles', 'createdAt')),
  { id: 'owner-create-personnel', group: 'users', label: 'Add personnel account', supported: true, allowedRoles: ['SUPER_ADMIN'],
    description: 'Create a new account with an approved email or phone number and role. Administrators need an email for website sign-in. The person must complete normal sign-in with their own contact details. For a complete partner registration, use Add a vendor, Add a rider or Add a hub on its own page; those flows handle the account and profile together. Existing accounts must be managed through Account access and roles.',
    actions: [{ id: 'create', label: 'Add approved personnel', supported: true, allowedRoles: ['SUPER_ADMIN'], method: 'POST', path: '/api/admin/web/directory/accounts',
      fields: [{ ...bodyText('email', 'Approved email address', false), maxLength: 254 }, { ...bodyText('phoneNumber', 'Phone with country code', false), maxLength: 32, placeholder: '+228…' }, { ...bodyText('displayName', 'Display name'), maxLength: 160 },
        choice('roleCode', 'Personnel role', ['MERCHANT_OWNER', 'MERCHANT_STAFF', 'COURIER', 'RELAY_PARTNER', 'ADMIN', 'STAFF_MANAGER', 'SUPER_ADMIN']),
        { ...bodyText('reason', 'Reason and authorization'), maxLength: 1000 }, keyField],
      confirmation: 'Create this account with the selected role? Owner access can appoint or suspend other administrators. Confirm the exact email and approved tier. No invitation email is sent automatically.' }] },
  ownerProfile('accounts', 'users', 'Personnel', 'userId'),
  {
    id: 'user-access-management', group: 'users', label: 'Account access and roles', supported: true,
    description: 'Inspect an existing account and audited access history. Staff managers approve or suspend operational personnel. Only owners manage administrator access or roles. Self changes, pending/deleted identity promotion and removal of the last active SUPER_ADMIN are denied. Changes invalidate old sessions.',
    read: { path: '/api/admin/web/users/{userId}/access', fields: [idField('userId', 'User ID')], shape: 'record', rowId: 'user.id', columns: cols('user.displayName', 'user.status', 'user.active', 'user.roles', 'user.createdAt', 'user.updatedAt', 'memberships', 'history') },
    actions: [
      ...[['suspend', 'Suspend sign-in', false, 'SUSPENDED'], ['restore', 'Restore sign-in', true, 'ACTIVE']].map(([id, label, active, status]): AdminControlAction => ({
        id: id as string, label: label as string, supported: true, allowedRoles: ['STAFF_MANAGER', 'SUPER_ADMIN'], method: 'PUT', path: '/api/admin/web/users/{userId}/access',
        fields: [idField('userId', 'User ID', 'path', 'user.id'), { name: 'active', label: 'Account active', type: 'boolean', location: 'body', required: true, defaultValue: active as boolean },
          { ...choice('status', 'Account status', [status as string]), defaultValue: status as string }, { ...bodyText('expectedUpdatedAt', 'Current server revision'), valueFrom: 'user.updatedAt', maxLength: 64 },
          { ...bodyText('reason', active ? 'Reason for restoring sign-in' : 'Reason for suspension'), maxLength: 1000 }, keyField],
        confirmation: active ? 'Restore this person’s account access? They must sign in again. Existing assignments and role restrictions still apply.' : 'Suspend this person’s access and invalidate their current sessions? Their account and operational history are retained. Assigned hubs and sole vendor ownership must be reassigned first.',
        readback: { controlId: 'user-access-management' } })),
      { id: 'access', label: 'Change account access', supported: true, allowedRoles: ['STAFF_MANAGER', 'SUPER_ADMIN'], method: 'PUT', path: '/api/admin/web/users/{userId}/access', fields: [idField('userId', 'User ID', 'path', 'user.id'), { name: 'active', label: 'Account active', type: 'boolean', location: 'body', required: true, valueFrom: 'user.active' }, { ...choice('status', 'Account status', ['ACTIVE', 'LOCKED', 'SUSPENDED']), valueFrom: 'user.status' }, { ...bodyText('expectedUpdatedAt', 'Current server revision'), valueFrom: 'user.updatedAt', maxLength: 64 }, { ...bodyText('reason', 'Access change reason'), maxLength: 1000 }, keyField], confirmation: 'Change this existing account’s access and revoke its prior sessions? Assigned relay operators must be unbound first; a sole merchant owner needs an authorized replacement.', readback: { controlId: 'user-access-management' } },
      ...[['grant-role', 'Grant account role', 'PUT'], ['revoke-role', 'Revoke account role', 'DELETE']].map(([action, label, method]): AdminControlAction => ({ id: action!, label: label!, supported: true, allowedRoles: ['STAFF_MANAGER', 'SUPER_ADMIN'], method: method as 'PUT' | 'DELETE', path: '/api/admin/web/users/{userId}/roles/{roleCode}', fields: [idField('userId', 'User ID', 'path', 'user.id'), choice('roleCode', 'Account role', action === 'revoke-role' ? [...accountRoles, 'SUPPORT_AGENT'] : accountRoles, 'path'), { ...bodyText('expectedUpdatedAt', 'Current server revision'), valueFrom: 'user.updatedAt', maxLength: 64 }, { ...bodyText('reason', 'Role change reason'), maxLength: 1000 }, keyField], confirmation: `${label} for this existing account? Existing merchant memberships and relay assignments must be reviewed separately; prior sessions are invalidated.`, readback: { controlId: 'user-access-management' } })),
    ],
  },
  {
    id: 'merchant-memberships', group: 'users', label: 'Merchant membership and scope', supported: true,
    description: 'Manage recorded merchant scope for active existing accounts. The matching personnel role must be granted separately by a staff manager or owner; membership never promotes a user or rewrites merchant ownership identity. A sole active owner needs a replacement first.',
    read: { path: '/api/admin/web/merchant-memberships', fields: [merchantQuery], shape: 'record', rowId: 'merchantId', columns: cols('merchantId', 'updatedAt', 'memberships', 'history') },
    actions: [{ id: 'set-membership', label: 'Set merchant membership', supported: true, allowedRoles: ['STAFF_MANAGER', 'SUPER_ADMIN'], method: 'PUT', path: '/api/admin/web/merchant-memberships/{merchantId}/{userId}/{roleCode}', fields: [idField('merchantId', 'Merchant ID', 'path', 'merchantId'), idField('userId', 'Existing user ID'), choice('roleCode', 'Membership role', ['MERCHANT_OWNER', 'MERCHANT_STAFF'], 'path'), { name: 'active', label: 'Membership active', type: 'boolean', location: 'body', required: true, defaultValue: true }, { ...bodyText('expectedUpdatedAt', 'Current merchant access revision'), valueFrom: 'updatedAt', maxLength: 64 }, { ...bodyText('reason', 'Membership change reason'), maxLength: 1000 }, keyField], confirmation: 'Apply this explicit merchant membership and invalidate this account’s previous sessions? This does not grant a global role or transfer legal ownership.', readback: { controlId: 'merchant-memberships' } }],
  },
  directoryControl('merchants', 'Merchants', cols('id', 'name', 'status', 'commissionRateBps', 'createdAt')),
  ownerProfile('merchants', 'merchants', 'Vendor', 'merchantId'),
  merchantStoreControl,
  {
    id: 'catalog-customizations', group: 'catalog', label: 'Food options and supplements', supported: true,
    description: 'Read and edit complete product choice groups with the structured editor below. Existing group and option identities, availability and price supplements are preserved.',
    read: { path: '/api/catalog/products/{productId}/customizations', fields: [idField('productId', 'Product ID'), { name: 'includeInactive', label: 'Include unavailable groups', type: 'boolean', location: 'query', defaultValue: true }], shape: 'list', rowId: 'id', columns: cols('name', 'minChoices', 'maxChoices', 'active', 'options') },
    actions: [{ id: 'edit', label: 'Replace option groups', supported: false, reason: 'Use the structured group/option editor below to review and save the full menu. Generic primitive-field forms do not replace nested choices.', method: 'PUT', path: '/api/catalog/products/{productId}/customizations', fields: [], confirmation: '' }],
  },
  { id: 'catalog-media', group: 'catalog', label: 'Camera photos and approved images', supported: true, description: 'Use the product photo and publication editor above for actual camera capture, approved standard images and audited publication. Uploads preserve merchant identity and server photo policy.', read: { path: '/api/admin/web/catalog/products/{productId}/media', fields: [idField('productId', 'Product ID')], shape: 'record', rowId: 'product.id', columns: cols('product.name', 'product.status', 'product.photoRequired', 'product.cameraVerified', 'history') }, actions: [] },
  adminRead('orders', 'orders', 'Customer orders', '/api/admin/web/orders', cols('id', 'customerFacingStatus', 'paymentStatus', 'orderStatus', 'totalCfa', 'createdAt'), undefined, 'Recorded orders and payment states. Customer checkout and pickup proof remain customer-owned; administrators cannot mark a payment paid.'),
  {
    id: 'merchant-orders', group: 'orders', label: 'Merchant preparation', supported: true,
    description: 'Read each merchant part, frozen prices, commission and preparation state. All actions retain server paid-order and state checks.',
    read: { path: '/api/merchant/sub-orders', fields: [merchantQuery, { name: 'history', label: 'Include completed and rejected orders', type: 'boolean', location: 'query', defaultValue: true }, { ...choice('status', 'State', merchantOrderStatuses, 'query'), required: false }], shape: 'list', rowId: 'id', columns: cols('subOrderCode', 'orderId', 'status', 'packageCount', 'itemSubtotalCfa', 'merchantNetCfa', 'updatedAt') },
    actions: [
      ...[['accept', 'Accept order'], ['start-preparation', 'Start preparation']].map(([id, label]): AdminControlAction => ({ id: id!, label: label!, supported: true, method: 'POST', path: `/api/merchant/sub-orders/{subOrderId}/${id}`, fields: [subOrderId, idField('merchantId', 'Merchant ID', 'body', 'merchantId')], confirmation: `${label}? Confirm the physical order and merchant before recording this transition.`, readback: { controlId: 'merchant-order-detail' } })),
      { id: 'mark-packed', label: 'Mark ready for pickup', supported: true, method: 'POST', path: '/api/merchant/sub-orders/{subOrderId}/mark-packed', fields: [subOrderId, idField('merchantId', 'Merchant ID', 'body', 'merchantId'), numeric('packageCount', 'Package count', 'body', 1, 1000)], confirmation: 'Record these packages as packed and ready for pickup?', readback: { controlId: 'merchant-order-detail' } },
      { id: 'reject', label: 'Reject merchant order', supported: true, method: 'POST', path: '/api/merchant/sub-orders/{subOrderId}/reject', fields: [subOrderId, idField('merchantId', 'Merchant ID', 'body', 'merchantId'), bodyText('reason', 'Reason')], confirmation: 'Reject this merchant part? This can block dispatch of the whole order.', readback: { controlId: 'merchant-order-detail' } },
    ],
  },
  { id: 'merchant-order-detail', group: 'orders', label: 'Merchant order detail', supported: true, description: 'Frozen merchant lines, quantities, commission and server preparation deadlines.', read: { path: '/api/merchant/sub-orders/{subOrderId}', fields: [subOrderId], shape: 'record', rowId: 'id', columns: cols('subOrderCode', 'status', 'packageCount', 'sellerResponseDueAt', 'packingDueAt', 'lines') }, actions: [] },
  {
    id: 'merchant-handoff-status', group: 'orders', label: 'Merchant handoff status', supported: true,
    description: 'Read the route, package count and recorded handoff for a merchant part. Use the existing courier, consolidation or customer confirmation flow to record custody.',
    allowedRoles: ['ADMIN', 'STAFF_MANAGER', 'SUPER_ADMIN'],
    read: { path: '/api/merchant/sub-orders/{subOrderId}/handoff', fields: [subOrderId, merchantQuery], shape: 'record', rowId: 'subOrderId', columns: cols('reference', 'mode', 'state', 'reasonCode', 'packageCount', 'deliveryReference', 'relayName', 'collectedAt') },
    actions: [],
  },
  {
    id: 'merchant-cancellation-operations', group: 'orders', label: 'Merchant cancellations and reviews', supported: true,
    description: 'Find merchant cancellation cases and open a case to review the request and its current status.',
    allowedRoles: ['ADMIN', 'STAFF_MANAGER', 'SUPER_ADMIN', 'SUPPORT_AGENT'],
    read: {
      path: '/api/merchant/sub-orders/cancellation-operations',
      fields: [{ ...numeric('page', 'Page (starts at 0)', 'query', 0, 1000), defaultValue: 0 }, { ...numeric('limit', 'Results per page', 'query', 1, 100), defaultValue: 50 }],
      shape: 'list', rowId: 'id', columns: cols('outcome', 'reviewStatus', 'subOrderId', 'orderId', 'merchantId', 'createdAt'),
    },
    actions: [],
  },
  {
    id: 'merchant-cancellation-case', group: 'orders', label: 'Merchant cancellation case', supported: true,
    description: 'Review the merchant’s reason and current order details. The server verifies which decisions are available. Any refund must be confirmed separately.',
    read: { path: '/api/merchant/sub-orders/cancellation-operations/{operationId}', fields: [cancellationOperationId], shape: 'record', rowId: 'id',
      columns: cols('subOrderId', 'orderId', 'merchantId', 'requestedReason', 'reviewStatus', 'reviewResolution') },
    actions: [{ id: 'resolve-cancellation', label: 'Resolve cancellation review', supported: true, allowedRoles: ['ADMIN', 'STAFF_MANAGER', 'SUPER_ADMIN'],
      method: 'POST', path: '/api/merchant/sub-orders/cancellation-operations/{operationId}/resolution',
      fields: [cancellationOperationId, choice('decision', 'Decision', cancellationDecisions), { ...bodyText('reason', 'Reason for this decision'), maxLength: 1000 }, keyField],
      confirmation: 'Record this decision? Continue fulfillment releases this cancellation hold. Cancel order updates the order without issuing a provider refund.',
      readback: { controlId: 'merchant-cancellation-case' } }],
  },
  {
    id: 'merchant-escalations', group: 'orders', label: 'Preparation escalations', supported: true, description: 'Recorded operator escalations for a merchant order; publishing overdue warnings does not change the paid-order prerequisites.',
    read: { path: '/api/merchant/sub-orders/{subOrderId}/escalations', fields: [subOrderId], shape: 'list', rowId: 'id', columns: cols('reason', 'note', 'actorUserId', 'createdAt') },
    actions: [{ id: 'escalate', label: 'Record escalation', supported: true, method: 'POST', path: '/api/merchant/sub-orders/{subOrderId}/escalations', fields: [subOrderId, choice('reason', 'Reason', ['SELLER_RESPONSE_SLA_EXCEEDED', 'PACKING_SLA_EXCEEDED', 'MANUAL_SUPPORT_REVIEW']), bodyText('note', 'Operator note')], confirmation: 'Record this escalation with your authenticated actor identity?', readback: { controlId: 'merchant-escalations' } }],
  },
  adminRead('delivery-overview', 'deliveries', 'Delivery overview', '/api/admin/web/deliveries', cols('deliveryCode', 'orderId', 'courierId', 'status', 'assignmentWorkforceType', 'updatedAt'), 'missions'),
  {
    id: 'delivery-missions', group: 'deliveries', label: 'Dispatch missions', supported: true, description: 'Active operational missions by default. Select a recorded state to inspect final missions. Assignment and resolution stay server-controlled.',
    read: { path: '/api/delivery/missions', fields: [{ ...idField('courierId', 'Courier ID', 'query', 'courierId'), required: false }, { ...choice('status', 'State', missionStatuses, 'query'), required: false }], shape: 'list', rowId: 'id', columns: cols('deliveryCode', 'orderId', 'courierId', 'status', 'destinationType', 'relayDestination.name', 'updatedAt') },
    actions: [
      { id: 'dispatch-ready', label: 'Dispatch ready merchant orders', supported: true, method: 'POST', path: '/api/delivery/missions/dispatch-ready', fields: [{ ...numeric('limit', 'Maximum orders', 'query', 1, 100), defaultValue: 50 }], confirmation: 'Evaluate ready paid orders and create eligible dispatch missions using the existing policy?', readback: { controlId: 'delivery-missions' } },
      ...deliveryMissionActions,
    ],
  },
  { id: 'delivery-mission-detail', group: 'deliveries', label: 'Mission detail', supported: true, description: 'Persisted mission and assignment. Rider pickup, handoff and delivery proof must use the authorized custody flow.', read: { path: '/api/delivery/missions/{missionId}', fields: [missionId], shape: 'record', rowId: 'id', columns: cols('deliveryCode', 'orderId', 'courierId', 'status', 'destinationType', 'relayDestination.name', 'updatedAt') }, actions: deliveryMissionActions },
  { id: 'activity-journal', group: 'audit', label: 'Activity history', supported: true,
    description: 'Review recorded operations and Admin sign-ins. Open the related account, delivery, or payment history for the reason and details of a change.',
    read: { path: '/api/admin/web/activity', shape: 'list', rowId: 'id',
      fields: [
        { name: 'actorUserId', label: 'Actor user ID', location: 'query', type: 'string' },
        { name: 'operationId', label: 'Operation ID', location: 'query', type: 'string' },
        { name: 'since', label: 'From', location: 'query', type: 'datetime' },
        { name: 'until', label: 'Until', location: 'query', type: 'datetime' },
        { name: 'page', label: 'Page (starts at 0)', location: 'query', type: 'number', integer: true, min: 0, max: 100000, defaultValue: 0 },
        { name: 'limit', label: 'Rows per page', location: 'query', type: 'number', integer: true, min: 1, max: 100, defaultValue: 50 },
        { name: 'operationalOnly', label: 'Operational activity', location: 'query', type: 'boolean', defaultValue: true },
        { name: 'accountOnly', label: 'Account activity', location: 'query', type: 'boolean' },
      ], columns: [
        { key: 'createdAt', label: 'When', format: 'date' },
        { key: 'action', label: 'Activity' },
        { key: 'actorUserId', label: 'Performed by' },
        { key: 'phase', label: 'Result' },
      ] }, actions: [] },
  { id: 'delivery-admin-history', group: 'audit', label: 'Dispatch decision history', supported: true, description: 'Recorded assignment, reassignment, policy and offer decisions with authenticated actor, reason and retry identity. Existing history is preserved; missing legacy reasons are not reconstructed.', read: { path: '/api/delivery/missions/{missionId}/admin-actions', fields: [missionId], shape: 'list', rowId: 'id', columns: cols('action', 'actorUserId', 'reason', 'beforeValue', 'afterValue', 'createdAt') }, actions: [] },
  { id: 'courier-admin-history', group: 'audit', label: 'Courier dispatch decision history', supported: true, description: 'Recorded administrator courier actions. Pausing and resuming dispatch use a frozen retry key. Existing pause records retain their actor, reason and time.', read: { path: '/api/delivery/missions/couriers/{courierId}/admin-actions', fields: [idField('courierId', 'Courier ID', 'path', 'courierId')], shape: 'list', rowId: 'id', columns: cols('action', 'actorUserId', 'reason', 'beforeValue', 'afterValue', 'createdAt') }, actions: [] },
  { id: 'delivery-resolutions', group: 'audit', label: 'Delivery resolution history', supported: true, description: 'Recorded operator resolution actors and reasons.', read: { path: '/api/delivery/missions/{missionId}/problem-resolutions', fields: [missionId], shape: 'list', rowId: 'id', columns: cols('action', 'reason', 'actorUserId', 'createdAt') }, actions: [] },
  {
    id: 'courier-availability', group: 'riders', label: 'Courier availability', supported: true, description: 'Inspect and pause dispatch availability for a known courier. This does not create an account or edit a workforce contract.',
    read: { path: '/api/delivery/missions/couriers/{courierId}/availability', fields: [idField('courierId', 'Courier ID', 'path', 'courierId')], shape: 'record', rowId: 'courierId', columns: cols('courierId', 'paused', 'pausedReason', 'pausedUntil', 'updatedAt') },
    actions: [
      { id: 'pause', label: 'Pause courier dispatch', supported: true, method: 'POST', path: '/api/delivery/missions/couriers/pause', fields: [idField('courierId', 'Courier ID', 'body', 'courierId'), { ...bodyText('reason', 'Reason'), maxLength: 1000 }, { name: 'pausedUntil', label: 'Pause until (optional)', location: 'body', type: 'datetime' }, keyField], confirmation: 'Pause new dispatch for this courier? Existing mission custody is retained.', readback: { controlId: 'courier-availability' } },
      { id: 'unpause', label: 'Resume courier dispatch', supported: true, method: 'POST', path: '/api/delivery/missions/couriers/unpause', fields: [idField('courierId', 'Courier ID', 'body', 'courierId'), { ...bodyText('reason', 'Resume reason'), maxLength: 1000 }, keyField], confirmation: 'Resume this courier’s dispatch availability?', readback: { controlId: 'courier-availability' } },
    ],
  },
  { id: 'courier-enrollment', group: 'riders', label: 'Rider enrollment history', supported: true, description: 'Use Add a rider above for one-step account and profile registration. This reader shows the existing account, recorded rider profile and enrollment history.', read: { path: '/api/admin/web/enrollment/users/{userId}', fields: [idField('userId', 'Existing user ID')], shape: 'record', rowId: 'user.id', columns: cols('user.displayName', 'user.roles', 'courier', 'history') }, actions: [] },
  { id: 'relay-sites', group: 'relay', label: 'Relay sites', supported: true, description: 'Authorized active relay sites. Site membership remains server-scoped.', read: { path: '/api/relay/parcels/sites', shape: 'list', rowId: 'id', columns: cols('name', 'canReturnToSeller') }, actions: [] },
  {
    id: 'relay-parcels', group: 'relay', label: 'Relay parcel custody', supported: true, description: 'Actual persisted parcels at an authorized site. Review and seller return are explicit operator decisions.',
    read: { path: '/api/relay/parcels', fields: [idField('relayPointId', 'Relay site ID', 'query', 'relayPointId')], shape: 'list', rowId: 'id', columns: cols('id', 'orderId', 'status', 'depositedAt', 'pickedUpAt', 'collectedAt', 'riderPickup.missionReference') },
    actions: [
      {
        id: 'rider-pickup-mission', label: 'Create relay pickup mission', supported: true,
        allowedRoles: ['ADMIN', 'STAFF_MANAGER', 'SUPER_ADMIN'],
        method: 'POST', path: '/api/relay/parcels/{parcelId}/rider-pickup-mission',
        description: 'Schedule a customer-approved delivery to the verified home destination on the order. The parcel stays at the relay until its operator hands it to the assigned rider.',
        fields: [parcelId, { name: 'customerApproved', label: 'Customer approved rider delivery', type: 'boolean', location: 'body', required: true, requireTrue: true }, { ...bodyText('reason', 'Reason for rider delivery'), maxLength: 1000 }],
        confirmation: 'Reserve this parcel for delivery with the customer’s approval? Use Dispatch to assign and offer the created mission.',
        readback: { controlId: 'relay-parcels' },
      },
      ...[['review', 'Record overdue review'], ['problem', 'Report parcel problem'], ['return-to-seller', 'Record return to seller']].map(([id, label]): AdminControlAction => ({ id: id!, label: label!, supported: true, method: 'POST', path: `/api/relay/parcels/{parcelId}/${id}`, fields: custodyFields, confirmation: `${label}? Confirm actual custody and keep the same event and retry IDs if the response is lost.`, readback: { controlId: 'relay-parcel-detail' } })),
    ],
  },
  { id: 'relay-parcel-detail', group: 'relay', label: 'Parcel history and deadlines', supported: true, description: 'Deposit, withdrawal, delays and actor history from the real repository.', read: { path: '/api/relay/parcels/{parcelId}', fields: [parcelId], shape: 'record', rowId: 'id', columns: cols('id', 'relayPointId', 'status', 'depositedAt', 'pickedUpAt', 'riderPickup.missionReference', 'riderPickup.missionStatus', 'riderPickup.courierReference', 'history') }, actions: [] },
  { id: 'relay-overdue', group: 'relay', label: 'Overdue queue', supported: true, description: 'Fees are eligible strictly after eight days; operator review is due at thirty days from deposit. No automated disposition is implied.', read: { path: '/api/relay/parcels/overdue?includeNextDeadline=true', fields: [idField('relayPointId', 'Relay site ID', 'query', 'relayPointId')], resultPath: 'parcels', shape: 'list', rowId: 'id', columns: [...cols('id', 'status', 'depositedAt'), { key: 'custody.reviewDueAt', label: 'Review due', format: 'date' }] }, actions: [{ id: 'evaluate', label: 'Evaluate site deadlines', supported: true, method: 'POST', path: '/api/relay/parcels/deadlines/evaluate', fields: [idField('relayPointId', 'Relay site ID', 'body', 'relayPointId')], confirmation: 'Evaluate overdue records using server time? This records delay events; it does not approve a new tariff or dispose of parcels.', readback: { controlId: 'relay-overdue' } }] },
  { id: 'relay-fees', group: 'relay', label: 'Recorded storage fee history', supported: true, description: 'Existing fee assessments remain visible. A tariff and active-parcel applicability need approved policy before charging.', read: { path: '/api/relay/parcels/storage-fees', fields: [idField('relayPointId', 'Relay site ID', 'query', 'relayPointId')], shape: 'list', rowId: 'id', columns: cols('relayParcelId', 'measuredUntil', 'totalFeeCfa', 'dailyFeeCfa', 'chargeableDays') }, actions: [{ id: 'assess', label: 'Assess storage fees', supported: false, reason: 'An approved tariff and policy for active parcels are required. This interface does not invent a daily fee or authorize retroactive charges.', method: 'POST', path: '/api/relay/parcels/storage-fees/assess', fields: [], confirmation: '' }] },
  { id: 'relay-pickup-proof', group: 'relay', label: 'Pickup code / QR validation', supported: true, description: 'Open the relay point, then choose Pickups and returns to check a pickup code or QR and confirm the recipient’s identity.', read: { path: '/api/relay/parcels/sites', shape: 'list', rowId: 'id', columns: cols('name', 'status') }, actions: [] },
  { id: 'returns', group: 'returns', label: 'Return requests', supported: true, description: 'Persisted return requests and custody history. Use the dedicated return workflow below for collection, receipt, inspection and refund instructions.', read: { path: '/api/returns', shape: 'list', rowId: 'id', columns: [...cols('id', 'orderId', 'status', 'requestedAt', 'requestedRefundCfa'), { key: 'refundInstructionState', label: 'Refund request' }] }, actions: [] },
  { id: 'return-detail', group: 'returns', label: 'Return custody detail', supported: true, description: 'Actor history, inspection and instruction status. REQUESTED / NOT_SUBMITTED is not a completed refund.', read: { path: '/api/returns/{returnId}', fields: [returnId], shape: 'record', rowId: 'id', columns: cols('id', 'orderId', 'status', 'inspectionDecision', 'refundDeadlineState', 'refundInstruction') }, actions: [] },
  adminRead('payment-checkouts', 'payments', 'Pending and completed checkouts', '/api/admin/web/payments', [
    { key: 'checkoutId', label: 'Payment session reference' },
    { key: 'paymentMode', label: 'Payment environment' },
    { key: 'status', label: 'Payment session status' },
    ...cols('paymentProvider', 'amountCfa', 'orderStatus', 'createdAt'),
  ], 'checkouts', 'View payment sessions, provider confirmation and any linked order.', 'checkoutId'),
  adminRead('payment-events', 'payments', 'Verified callback investigation', '/api/admin/web/payments', [
    { key: 'checkoutId', label: 'Payment session reference' },
    ...cols('provider'),
    { key: 'paymentMode', label: 'Payment environment' },
    { key: 'status', label: 'Provider status' },
    ...cols('amountCfa', 'reconciliationStatus', 'receivedAt'),
  ], 'webhookEvents', 'Review the provider’s report and how Sequo matched it to the payment session.'),
  adminRead('merchant-payout-queue', 'payments', 'Merchant payout queue', '/api/admin/web/payments', cols('id', 'merchantId', 'merchantNetCfa', 'status', 'transferStatus', 'activeReturnHold', 'activeDisputeHold', 'payoutDueBy'), 'merchantPayouts'),
  { id: 'merchant-payouts', group: 'payments', label: 'Merchant settlement history', supported: true, description: 'Accrued/held/approved are pending. SentToProvider and Paid are recorded workflow states; provider confirmation must be inspected separately. This screen initiates no transfer.', read: { path: '/api/settlements/merchant-payouts', fields: [merchantQuery], shape: 'list', rowId: 'id', columns: cols('id', 'orderId', 'merchantNetCfa', 'commissionCfa', 'status', 'transferStatus', 'activeReturnHold', 'payoutDueBy') }, actions: [] },
  { id: 'payout-eligibility', group: 'payments', label: 'Payout eligibility evaluation', supported: true, description: 'Evaluate due and held payout candidates using server time. This operation does not contact a payment provider.', read: { path: '/api/admin/web/payments', fields: [pageLimit], resultPath: 'merchantPayouts', shape: 'list', rowId: 'id', columns: cols('id', 'merchantId', 'status', 'payoutEligibleAt') }, actions: [{ id: 'evaluate', label: 'Evaluate payout eligibility', supported: true, method: 'POST', path: '/api/settlements/merchant-payouts/evaluate-eligible', fields: [], confirmation: 'Evaluate payout eligibility and existing holds at server time? No funds will be sent.', readback: { controlId: 'payout-eligibility' } }] },
  { id: 'payment-providers', group: 'payments', label: 'Provider connection readiness', supported: true, description: 'Safe configuration and connection diagnostics only. Keys and raw callback content are never requested here.', read: { path: '/api/payments/providers', shape: 'list', rowId: 'providerId', columns: [
    ...cols('displayName'),
    { key: 'configuredReadiness', label: 'Configured mode' },
    { key: 'readiness', label: 'Provider availability' },
    ...cols('integrationStatus', 'checkoutConnected'),
  ] }, actions: [] },
  unavailable('provider-money-actions', 'payments', 'Refund execution and money transfers', 'Provider refund and payout adapters are not integrated. A persisted refund instruction or payable is not proof of funds sent. Approved provider specifications, account binding, credentials and sandbox verification are required.'),
  adminRead('commission-policy', 'commissions', 'Commission policy and overrides', '/api/admin/web/commissions', cols('merchantId', 'commissionRateBps', 'reason', 'updatedByUserId', 'updatedAt'), 'overrides', 'Use the dedicated commission panel for guarded writes with revision, reason, stable retry key and audit readback. Existing order snapshots retain their commission.'),
  {
    id: 'negotiation-oversight', group: 'negotiations', label: 'Recent negotiations', supported: true,
    description: 'Each row is a price negotiation for one product listing. An agreed price can be used at checkout until it expires. See Catalog for listings that allow offers and Orders for purchases.',
    read: {
      path: '/api/admin/web/bargaining-threads', fields: [pageLimit, { ...merchantQuery, required: false }], shape: 'list', rowId: 'id',
      columns: [
        { key: 'productName', label: 'Product' },
        { key: 'merchantId', label: 'Merchant reference' },
        { key: 'status', label: 'Status' },
        { key: 'lastOfferCfa', label: 'Latest offer', format: 'money' },
        { key: 'acceptedPriceCfa', label: 'Agreed price', format: 'money' },
        { key: 'expiresAt', label: 'Agreed price valid until', format: 'date' },
        { key: 'openedAt', label: 'Started', format: 'date' },
      ],
    },
    actions: [],
  },
  { id: 'negotiation-detail', group: 'negotiations', label: 'Offer details', supported: true,
    description: 'Review the offers, who responded, and when they responded.',
    read: { path: '/api/admin/web/bargaining-threads/{threadId}', fields: [idField('threadId', 'Negotiation ID')], shape: 'record', rowId: 'id', columns: cols('productName', 'status', 'acceptedPriceCfa', 'acceptedAt', 'expiresAt', 'customerAttemptsUsed', 'merchantAttemptsUsed', 'nextActor', 'history') }, actions: [] },
  { id: 'cooperative-directory', group: 'cooperatives', label: 'Cooperatives and approval', supported: true, description: 'Operator-assisted grouping uses persisted approved cooperatives. Approval and membership changes retain authenticated actor history.', read: { path: '/api/admin/cooperatives', shape: 'list', rowId: 'id', columns: [...cols('name', 'city', 'status'), { key: 'members', label: 'Members', format: 'count' }, ...cols('code')] }, actions: [] },
  {
    id: 'cooperatives', group: 'cooperatives', label: 'Cooperatives and approval', supported: true, description: 'Operator-assisted grouping uses persisted approved cooperatives. Approval and membership changes retain authenticated actor history.',
    read: { path: '/api/admin/cooperatives', shape: 'list', rowId: 'id', columns: cols('code', 'name', 'city', 'status', 'members', 'reviewedAt', 'reviewReason', 'history') },
    actions: [
      { id: 'review', label: 'Record cooperative decision', supported: true, method: 'POST', path: '/api/admin/cooperatives/{cooperativeId}/review', fields: [cooperativeId, choice('status', 'Decision', ['APPROVED', 'REJECTED', 'SUSPENDED']), bodyText('reason', 'Decision reason')], confirmation: 'Record this cooperative decision and reason under your operator identity?', readback: { controlId: 'cooperatives' } },
    ],
  },
  { id: 'consolidations', group: 'cooperatives', label: 'Grouped order manifests', supported: true, description: 'Persisted merchant packages, collection prerequisites and final dispatch. Use the dedicated grouped-order workflow below to perform transitions.', read: { path: '/api/consolidations', shape: 'list', rowId: 'manifestId', columns: cols('manifestId', 'orderId', 'status', 'cooperativeId', 'sellerPackages') }, actions: [] },
  { id: 'subscription-plans', group: 'benefits', label: 'Approved subscription plans', supported: true, description: 'Public approved active plans. Unapproved configuration does not grant a discount; customer activation requires verified paid evidence.', read: { path: '/api/subscriptions/plans', shape: 'list', rowId: 'id', columns: cols('name', 'monthlyPriceCfa', 'deliveryDiscountPercent', 'monthlyDiscountCapCfa') }, actions: [] },
  unavailable('benefit-activation', 'benefits', 'Subscription, loyalty and referral activation', 'There is no admin activation or benefit-award API. SEQUO must approve the policy and payment/tenure evidence; authorized operations applies the documented server process. A customer cannot grant benefits or cash out referral credit.'),
  {
    id: 'notification-inbox', group: 'notifications', label: 'Your operator inbox', supported: true, description: 'Only the signed-in operator’s messages. This does not reveal other users’ inboxes or send broadcasts.',
    read: { path: '/api/notifications/inbox?appFamily=SEQUO_ADMIN', fields: [pageLimit, { name: 'includeArchived', label: 'Include archived', type: 'boolean', location: 'query', defaultValue: false }], shape: 'list', rowId: 'id', columns: cols('title', 'eventType', 'severity', 'createdAt', 'readAt', 'archivedAt') },
    actions: [
      { id: 'read', label: 'Mark message read', supported: true, method: 'PATCH', path: '/api/notifications/inbox/{messageId}/read', fields: [idField('messageId', 'Selected message')], confirmation: 'Mark your message as read?', readback: { controlId: 'notification-inbox' } },
      { id: 'archive', label: 'Archive message', supported: true, method: 'POST', path: '/api/notifications/inbox/{messageId}/archive', fields: [idField('messageId', 'Selected message')], confirmation: 'Archive your message?', readback: { controlId: 'notification-inbox' } },
      { id: 'unarchive', label: 'Restore archived message', supported: true, method: 'DELETE', path: '/api/notifications/inbox/{messageId}/archive', fields: [idField('messageId', 'Selected message')], confirmation: 'Restore your archived message?', readback: { controlId: 'notification-inbox' } },
    ],
  },
  adminRead('notification-outbox', 'notifications', 'Notification processing queue', '/api/admin/web/notification-outbox', cols('eventType', 'aggregateType', 'aggregateId', 'status', 'attemptCount', 'nextAttemptAt', 'updatedAt'), undefined, 'Recorded notification queue processing only. PROCESSED does not prove provider delivery; no resend operation or raw payload is exposed.'),
  {
    id: 'account-deletion-requests', group: 'users', label: 'Account deletion requests', supported: true,
    description: 'Open a request to check its status and recorded decisions. Owners can record a decision and verified completion evidence.',
    read: { path: '/api/admin/web/account-deletion-requests', shape: 'list', rowId: 'id',
      fields: [{ ...choice('status', 'Request status', ['REQUESTED', ...deletionReviewStatuses], 'query'), required: false }, { ...directoryPage, max: 100000 }, pageLimit],
      columns: cols('userId', 'status', 'accessRevocationDeferred', 'requestedAt', 'reviewedAt') }, actions: [],
  },
  {
    id: 'account-deletion-case', group: 'users', label: 'Account deletion case', supported: true,
    description: 'Owners can record a review decision. Completion requires verified processing evidence. A rejected or cancelled request can be followed by a separate account-access restoration when appropriate.',
    read: { path: '/api/admin/web/account-deletion-requests/{deletionRequestId}', fields: [deletionRequestId], shape: 'record', rowId: 'id',
      columns: cols('userId', 'status', 'accessRevocationDeferred', 'requestedAt', 'reviewedAt', 'reviewHistory') },
    actions: [{ id: 'review-deletion', label: 'Record deletion decision', supported: true, allowedRoles: ['SUPER_ADMIN'],
      method: 'POST', path: '/api/admin/web/account-deletion-requests/{deletionRequestId}/review',
      fields: [deletionRequestId, choice('status', 'Decision', deletionReviewStatuses), { ...bodyText('expectedStatus', 'Current request status'), valueFrom: 'status' },
        { ...bodyText('reason', 'Reason for this decision'), maxLength: 1000 }, { ...bodyText('completionEvidence', 'Verified completion reference', false), maxLength: 255 }, keyField],
      confirmation: 'Record this decision and reason for the selected request? Choose Completed only after verifying that the required processing took place.',
      readback: { controlId: 'account-deletion-case' } }],
  },
  { id: 'operations-monitoring', group: 'audit', label: 'Operational monitoring', supported: true, description: 'Live delivery capacity, preparation backlog, relay delays, notification outbox, payout candidates and return bottlenecks. This is operational monitoring, not a complete security audit log.', read: { path: '/api/admin/monitoring/operations', shape: 'record', rowId: 'generatedAt', columns: cols('generatedAt', 'deliveryCapacity', 'merchantFulfillment', 'relayOperations', 'notificationOutbox', 'payoutQueue', 'returnBottlenecks') }, actions: [] },
  { id: 'delivery-price-management', group: 'settings', label: 'Delivery price management', supported: true,
    description: 'Record a SEQUO-approved tariff for new quotes. Each save keeps historical profiles and orders, requires the current revision and an approval reference, and records actor history. Existing scheduled profiles remain in force on their own dates.',
    read: { path: '/api/admin/web/delivery-pricing/manage', shape: 'record', rowId: 'revision', columns: cols('effective.minimumDeliveryFeeCfa', 'effective.extraKmFeeCfa', 'effective.includedKm', 'profiles', 'history') },
    actions: [{ id: 'set-prices', label: 'Set approved delivery prices', supported: true, allowedRoles: ['ADMIN', 'SUPER_ADMIN'], method: 'PUT', path: '/api/admin/web/delivery-pricing/manage',
      fields: [{ ...numeric('minimumDeliveryFeeCfa', 'Minimum delivery price (CFA)', 'body', 0, 1000000), valueFrom: 'effective.minimumDeliveryFeeCfa' },
        { ...numeric('extraKmFeeCfa', 'Additional kilometer price (CFA)', 'body', 0, 1000000), valueFrom: 'effective.extraKmFeeCfa' },
        { ...numeric('includedKm', 'Included kilometers', 'body', 0, 1000), valueFrom: 'effective.includedKm' },
        { ...bodyText('approvalReference', 'SEQUO approval reference'), maxLength: 300 }, { ...bodyText('reason', 'Reason for this tariff'), maxLength: 600 },
        { ...bodyText('expectedRevision', 'Current settings revision'), valueFrom: 'revision', maxLength: 64 }, keyField],
      confirmation: 'Apply this approved delivery tariff to new quotes immediately? Existing orders retain their recorded totals. Review the approval reference and all amounts.', readback: { controlId: 'delivery-price-management' } }],
  },
  { id: 'delivery-pricing', group: 'settings', label: 'Effective delivery prices', supported: true, description: 'The active server price profile. Changes require the documented approved configuration process; quotes remain server authoritative.', read: { path: '/api/admin/web/delivery-pricing', resultPath: 'active', shape: 'record', rowId: 'profile', columns: cols('profile', 'minimumDeliveryFeeCfa', 'includedKm', 'extraKmFeeCfa', 'effectiveFrom') }, actions: [] },
  { id: 'business-parameters', group: 'settings', label: 'Business policy and pending decisions', supported: true, description: 'Named non-secret effective policy values, approval status, change authority and verification steps. This is not an environment dump.', read: { path: '/api/admin/web/business-parameters', resultPath: 'parameters', shape: 'list', rowId: 'key', columns: cols('label', 'state') }, actions: [] },

]

export function getAdminControl(id: string): AdminControlDescriptor {
  const control = adminControlCatalog.find(item => item.id === id)
  if (!control) throw new AdminDisplayError('This tool is unavailable.', 'Cet outil est indisponible.')
  return control
}

function valueAt(value: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((current, key) => {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') return undefined
    return current !== null && typeof current === 'object' ? (current as Record<string, unknown>)[key] : undefined
  }, value)
}

function fieldValue(field: AdminControlField, values: AdminControlValues): string | number | boolean | undefined {
  const supplied = values[field.name] ?? field.defaultValue
  function invalid(english: string, french: string): never {
    if (hiddenAdminActionFields.includes(field.name))
      throw new AdminDisplayError('Could not prepare this action. Refresh and try again.', 'Impossible de préparer cette action. Actualisez puis réessayez.')
    throw new AdminDisplayError(
      `${translateAdminControlCopy(field.label, "en")}: ${english}`,
      `${translateAdminControlCopy(field.label, "fr")} : ${french}`,
    )
  }
  if (supplied === undefined || supplied === null || (typeof supplied === 'string' && !supplied.trim())) {
    if (field.required) invalid('required.', 'champ obligatoire.')
    return undefined
  }
  if (field.type === 'boolean') {
    if (supplied === true || supplied === 'true') return true
    if (field.requireTrue) invalid('confirm before continuing.', 'confirmez avant de continuer.')
    if (supplied === false || supplied === 'false') return false
    invalid('choose Yes or No.', 'choisissez Oui ou Non.')
  }
  if (field.type === 'number') {
    if (typeof supplied !== 'number' && typeof supplied !== 'string') invalid('enter a number.', 'saisissez un nombre.')
    const number = Number(supplied)
    if (!Number.isFinite(number) || (field.integer && !Number.isSafeInteger(number)) || (field.min !== undefined && number < field.min) || (field.max !== undefined && number > field.max)) {
      invalid('enter a number in the allowed range.', 'saisissez un nombre dans la plage autorisée.')
    }
    return number
  }
  if (typeof supplied !== 'string') invalid('enter text.', 'saisissez du texte.')
  const text = supplied.trim()
  if ((field.maxLength !== undefined && text.length > field.maxLength) || (field.location === 'body' ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/ : /[\u0000-\u001f\u007f]/).test(text)) invalid('invalid or too long.', 'valeur incorrecte ou trop longue.')
  if (field.type === 'enum' && !field.options?.includes(text)) invalid('choose an available option.', 'sélectionnez une option disponible.')
  if (field.type === 'datetime') {
    const date = new Date(text)
    if (Number.isNaN(date.getTime())) invalid('enter a valid date and time.', 'saisissez une date et une heure valides.')
    return date.toISOString()
  }
  return text
}

function build(pathTemplate: string, method: AdminControlMethod, fields: readonly AdminControlField[], values: AdminControlValues): BuiltAdminControlRequest {
  if (!pathTemplate.startsWith('/api/') || pathTemplate.includes('://')) throw new AdminDisplayError('This action is unavailable.', 'Cette action est indisponible.')
  let path = pathTemplate
  const query = new URLSearchParams()
  const body: Record<string, unknown> = {}
  for (const field of fields) {
    const value = fieldValue(field, values)
    if (value === undefined) continue
    if (field.location === 'path') {
      if (value === '.' || value === '..') throw new AdminDisplayError('Check the record reference.', 'Vérifiez la référence du dossier.')
      path = path.replaceAll(`{${field.name}}`, encodeURIComponent(String(value)))
    }
    else if (field.location === 'query') query.set(field.name, String(value))
    else body[field.name] = value
  }
  if (/[{}]/.test(path)) throw new AdminDisplayError('Select a record to continue.', 'Sélectionnez un dossier pour continuer.')
  if (query.size) path += `${path.includes('?') ? '&' : '?'}${query}`
  return { path, method, ...(Object.keys(body).length ? { body } : {}) }
}

export function buildAdminControlRequest(controlId: string, actionId: string | null, values: AdminControlValues = {}): BuiltAdminControlRequest {
  const control = getAdminControl(controlId)
  if (!control.supported) throw new AdminDisplayError(
    control.reason ? translateAdminControlCopy(control.reason, 'en') : 'This tool is unavailable.',
    control.reason ? translateAdminControlCopy(control.reason, 'fr') : 'Cet outil est indisponible.',
  )
  if (actionId === null) {
    if (!control.read) throw new AdminDisplayError('Records are unavailable here.', 'Les dossiers sont indisponibles ici.')
    return build(control.read.path, 'GET', control.read.fields ?? [], values)
  }
  const action = control.actions.find(item => item.id === actionId)
  if (!action || !action.supported) throw new AdminDisplayError(
    action?.reason ? translateAdminControlCopy(action.reason, 'en') : 'This action is not supported.',
    action?.reason ? translateAdminControlCopy(action.reason, 'fr') : 'Cette action est indisponible.',
  )
  if (actionId === 'review-deletion') {
    if (typeof values.status !== 'string' || !availableDeletionReviewStatuses(values.expectedStatus).includes(values.status)) {
      throw new AdminDisplayError('Choose an available decision for the current deletion request status.', 'Choisissez une décision disponible pour l’état actuel de la demande de suppression.')
    }
    if (values.status === 'COMPLETED' && (typeof values.completionEvidence !== 'string' || !values.completionEvidence.trim())) {
      throw new AdminDisplayError('A reference confirming deletion is required.', 'Une référence confirmant la suppression est nécessaire.')
    }
    if (values.status !== 'COMPLETED') return build(action.path, action.method, action.fields, { ...values, completionEvidence: undefined })
  }
  return build(action.path, action.method, action.fields, values)
}

export async function readAdminControl(controlId: string, values: AdminControlValues, request: AdminControlRequest): Promise<AdminControlReadResult> {
  const control = getAdminControl(controlId)
  const call = buildAdminControlRequest(controlId, null, values)
  const data = await request<unknown>(call.path)
  const plainOverdueList = controlId === 'relay-overdue' && Array.isArray(data)
  const selected = control.read?.resultPath && !plainOverdueList ? valueAt(data, control.read.resultPath) : data
  const rows = control.read?.shape === 'list' ? selected : [selected]
  if (!Array.isArray(rows) || rows.some(row => row === null || typeof row !== 'object' || Array.isArray(row))) throw new AdminDisplayError('Could not read the record. Refresh before continuing.', 'Impossible de lire le dossier. Actualisez avant de continuer.')
  if (rows.some(row => { const id = valueAt(row, control.read!.rowId); return (typeof id !== 'string' && typeof id !== 'number') || id === '' })) throw new AdminDisplayError('Could not identify the record. Refresh before continuing.', 'Impossible d’identifier le dossier. Actualisez avant de continuer.')
  const identityFields = control.read!.fields?.filter(field => field.location === 'path' || field.name === control.read!.rowId) ?? []
  if (control.read!.shape === 'record' && identityFields.length === 1 && rows.length === 1) {
    const requested = fieldValue(identityFields[0]!, values)
    if (requested !== undefined && String(valueAt(rows[0], control.read!.rowId)) !== String(requested)) throw new AdminDisplayError('A different record was returned. Refresh before continuing.', 'Un autre dossier a été chargé. Actualisez avant de continuer.')
  }
  return { controlId, data, rows: rows as Record<string, unknown>[] }
}

export async function runAdminControlAction(controlId: string, actionId: string, values: AdminControlValues, request: AdminControlRequest): Promise<AdminControlActionResult> {
  const control = getAdminControl(controlId)
  const call = buildAdminControlRequest(controlId, actionId, values)
  const action = control.actions.find(item => item.id === actionId)!
  // No blind replay of mutations; the transport still enforces authenticated sessions and server errors.
  const response = await request<unknown>(call.path, false, call.method, call.body)
  let readbackFailed = false
  const result: AdminControlActionResult = {
    acknowledged: true,
    response,
    readback: null,
    get readbackError() {
      return readbackFailed ? t(
        'Action received. Refresh and check the record before retrying.',
        'Action reçue. Actualisez et vérifiez le dossier avant de réessayer.',
      ) : null
    },
  }
  if (action.readback) {
    const readValues: AdminControlValues = { ...values }
    for (const [target, source] of Object.entries(action.readback.values ?? {})) readValues[target] = source.startsWith('response.') ? valueAt(response, source.slice(9)) : values[source]
    try {
      const isCatalogListing = action.readback.controlId === 'catalog-products'
      if (isCatalogListing && (typeof readValues.productId !== 'string' || !readValues.productId)) {
        throw new AdminDisplayError('The product reference is unavailable.', 'La référence du produit est indisponible.')
      }
      const readback = await readAdminControl(action.readback.controlId, readValues, request)
      if (isCatalogListing && (readback.rows.length !== 1 || readback.rows[0]?.id !== readValues.productId)) {
        throw new AdminDisplayError('Could not verify the saved listing.', 'Impossible de vérifier le produit enregistré.')
      }
      if ((actionId === 'resolve-cancellation' && readback.rows[0]?.reviewStatus !== call.body?.decision) ||
          (actionId === 'review-deletion' && readback.rows[0]?.status !== call.body?.status)) {
        throw new AdminDisplayError('Could not verify the decision in the current record.', 'Impossible de vérifier la décision dans le dossier.')
      }
      result.readback = readback
    }
    catch {
      readbackFailed = true
    }
  }
  return result
}

export const permitsControlRole = (item: Pick<AdminControlAction, 'allowedRoles'>, roles: readonly string[]) =>
  !item.allowedRoles?.length || item.allowedRoles.some(role => hasAdminRole(roles, role))

export const adminControlsFor = (group: string, roles: readonly string[]) =>
  adminControlCatalog.filter(item => item.group === group && permitsControlRole(item, roles))
