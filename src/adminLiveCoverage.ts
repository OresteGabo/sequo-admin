import { adminControlCatalog, type AdminControlGroup } from './adminControls.ts'
import type { AdminOperationsArea } from './adminOperationsRealtime.ts'

const areasByControlGroup: Record<AdminControlGroup, readonly AdminOperationsArea[]> = {
  users: ['USERS'],
  merchants: ['MERCHANTS'],
  catalog: ['CATALOG'],
  riders: ['DELIVERIES'],
  orders: ['ORDERS'],
  deliveries: ['DELIVERIES'],
  relay: ['LOCKERS'],
  returns: ['RETURNS'],
  payments: ['PAYMENTS'],
  commissions: ['COMMISSIONS'],
  negotiations: ['NEGOTIATIONS'],
  cooperatives: ['COOPERATIVES'],
  benefits: ['BENEFITS'],
  notifications: ['NOTIFICATION_OUTBOX'],
  audit: ['AUDIT'],
  settings: ['SETTINGS'],
}

const areasByControl: Readonly<Record<string, readonly AdminOperationsArea[]>> = {
  'business-parameters': ['SETTINGS', 'BENEFITS', 'COMMISSIONS', 'PAYMENTS'],
  'consolidations': ['DELIVERIES', 'COOPERATIVES'],
  'courier-admin-history': ['DELIVERIES', 'AUDIT'],
  'courier-enrollment': ['USERS', 'DELIVERIES'],
  'courier-pay-overview': ['DELIVERIES', 'PAYMENTS'],
  'delivery-admin-history': ['DELIVERIES', 'AUDIT'],
  'delivery-resolutions': ['DELIVERIES', 'AUDIT'],
  'merchant-handoff-status': ['ORDERS', 'DELIVERIES'],
  'merchant-memberships': ['USERS', 'MERCHANTS'],
  'merchant-payout-queue': ['PAYMENTS', 'RETURNS'],
  'merchant-payouts': ['PAYMENTS', 'RETURNS'],
  'merchant-store-settings': ['MERCHANTS', 'USERS'],
  'notification-inbox': [],
  'operations-monitoring': ['DASHBOARD', 'ORDERS', 'DELIVERIES', 'LOCKERS', 'PAYMENTS', 'RETURNS', 'NOTIFICATION_OUTBOX'],
  'order-detail': ['ORDERS', 'DELIVERIES', 'RETURNS'],
  'owner-couriers': ['DELIVERIES', 'USERS'],
  'payment-providers': ['PAYMENTS', 'SETTINGS'],
  'payout-eligibility': ['PAYMENTS', 'RETURNS'],
  'return-detail': ['RETURNS', 'LOCKERS', 'PAYMENTS'],
}

export function controlRefreshAreas(controlId: string): readonly AdminOperationsArea[] {
  const control = adminControlCatalog.find(item => item.id === controlId)
  if (!control?.supported || !control.read) return []
  return Object.hasOwn(areasByControl, controlId) ? areasByControl[controlId]! : areasByControlGroup[control.group]
}
