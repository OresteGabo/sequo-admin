<script setup lang="ts">
import { AdminDisplayError, displayAdminError } from './adminErrors'
import { computed, nextTick, onBeforeUnmount, reactive, ref, useId, watch } from "vue";
import { accountAccessShortcut, canChangeAccountAccess, canManageAccount, grantableRoles, hasAdminRole, isOwner } from "./adminPermissions";
import AdminActionReasonField from "./AdminActionReasonField.vue";
import { adminReasonSuggestions } from "./adminActionReasons";
import ActivityHistorySearch from "./ActivityHistorySearch.vue";
import { activityActionLabel, activityResultLabel, isOperationalActivity } from "./activityHistory";
import AdminIcon from "./AdminIcon.vue";
import { adminLanguage, formatAdminDateTime, t } from "./adminLocale";
import { translateAdminControlCopy } from "./adminControlCopy";
import AdminReferenceInput from "./AdminReferenceInput.vue";
import AdminOrderDetails from "./AdminOrderDetails.vue";
import { hasAdminReference, referenceText, referenceDisplayValue, referenceDisplayTree, referenceForId, referenceSearchQuery, humanRecordEntries } from "./adminReferences";
import CatalogOptionsEditor from "./CatalogOptionsEditor.vue";
import MerchantStoreEditor from "./MerchantStoreEditor.vue";
import {
  adminControlCatalog,
  adminControlsFor,
  availableDeletionReviewStatuses,
  availableMerchantCancellationDecisions,
  readAdminControl,
  runAdminControlAction,
  buildAdminControlRequest,
  type AdminControlColumn,
  type AdminControlDescriptor,
  type AdminControlField,
  type AdminControlAction,
  type AdminControlRequest,
  type AdminControlValues,
} from "./adminControls";

const props = defineProps<{
  category: string;
  request: AdminControlRequest;
  actorId: string;
  roles: readonly string[];
  refreshKey?: number;
  toolLayer?: boolean;
  initialControl?: string;
  initialAction?: string;
  initialValues?: AdminControlValues;
  deliveryMission?: string;
  controlIds?: readonly string[];
  actionIds?: readonly string[];
  recordId?: string;
  recordValues?: AdminControlValues;
  openRecords?: boolean;
}>();
const emit = defineEmits<{ changed: []; recordOpened: [row: Record<string, unknown>] }>();
const services = computed(() =>
  adminControlsFor(props.category, props.roles).filter((control) => !props.controlIds || props.controlIds.includes(control.id)),
);
const recordScope = computed(() => {
  const entries = Object.entries(props.recordValues ?? {}).sort(([first], [second]) => first.localeCompare(second));
  return entries.length || props.recordId ? `:record:${encodeURIComponent(JSON.stringify([props.recordId, entries]))}` : "";
});
const selectedId = ref(initialTool());
const selected = computed(() => {
  if (props.toolLayer && services.value.length > 1 && !selectedId.value) return undefined;
  return services.value.find((item) => item.id === selectedId.value) ?? services.value[0];
});
const scopedRecord = computed(() => Boolean(props.recordId || (recordScope.value && selected.value?.read?.shape === "record")));
const readValues = reactive<AdminControlValues>({});
const actionValues = reactive<AdminControlValues>({});
const records = ref<Record<string, unknown>[]>([]);
const selectedRecord = ref<Record<string, unknown> | null>(null);
const loading = ref(false);
const busy = ref(false);
const error = ref("");
const notice = ref("");
const search = ref("");
const isOrderDetail = computed(() => selected.value?.id === "order-detail");
const isActivityHistory = computed(() => selected.value?.id === "activity-journal");
const isNotificationInbox = computed(() => selected.value?.id === "notification-inbox");
const inboxFiltersOpen = ref(false);
const activityPage = computed(() => Number(readValues.page ?? 0));
const hasOlderActivity = computed(() => activityPage.value < 100000 && records.value.length === Number(readValues.limit ?? 50));
const actionId = ref("");
const actionForm = ref<HTMLFormElement | null>(null);
const confirmationOpen = ref(false);
const working = computed(() => busy.value || confirmationOpen.value);
const reviewedValues = ref<AdminControlValues | null>(null);
const confirmationDialog = ref<HTMLElement | null>(null);
let confirmationTrigger: HTMLElement | null = null;
const result = ref<unknown>(null);
const uncertain = ref(false);
const completed = ref(false);
type PendingIntent = {
  actorId: string;
  controlId: string;
  actionId: string;
  values: AdminControlValues;
  acknowledged: boolean;
};
const pending = ref<PendingIntent | null>(null);
const loadedProductId = ref("");
const loadedMerchantId = ref("");
const lastReadAt = ref<number>();
const lastReadTime = computed(() => lastReadAt.value === undefined ? "" : new Date(lastReadAt.value).toLocaleTimeString(
  adminLanguage.value === "fr" ? "fr-FR" : undefined, { hour: "2-digit", minute: "2-digit" },
));
let generation = 0;
const actions = computed(() =>
  selected.value?.actions.filter((item) => !props.actionIds || props.actionIds.includes(item.id) || pending.value?.actionId === item.id) ?? [],
);
const action = computed(() => actions.value.find((item) => item.id === actionId.value));
const quickAccessAction = computed(() => {
  if (selected.value?.id !== "user-access-management") return;
  const shortcut = accountAccessShortcut(props.roles, props.actorId, selectedRecord.value);
  return actions.value.find((item) => item.id === shortcut);
});
const pickerActions = computed(() => actions.value.filter((item) => !isQuickAccessAction(item.id)));
const reasonSuggestions = computed(() => adminReasonSuggestions(selected.value?.id, action.value?.id));
const needsActionReason = computed(() => reasonSuggestions.value.length > 0 && !String(actionValues.reason ?? '').trim());
const readFields = computed(() => props.recordId ? [] : selected.value?.read?.fields?.filter((field) => !boundField(field.name)) ?? []);
const catalogMerchantInputId = useId();
const orderInputId = useId();
const orderReferenceInput = ref<InstanceType<typeof AdminReferenceInput> | null>(null);
const orderLookup = computed(() => isOrderDetail.value ? readFields.value.find(field => field.name === "orderId") : undefined);
function submitOrderLookup() {
  if (orderReferenceInput.value?.referenceReady && readValues.orderId) void refresh();
}
const catalogFilters = computed(() => {
  if (selected.value?.id !== "catalog-products") return;
  const merchant = readFields.value.find((field) => field.name === "merchantId");
  const archived = readFields.value.find((field) => field.name === "includeArchived");
  if (merchant && archived) return { merchant, archived };
});
const relatedControls = computed(() => {
  if (!selectedRecord.value) return [];
  const row = selectedRecord.value;
  const links: Record<string, { id: string; key: string; label: string; valuePath?: string }[]> = {
    users: [
      { id: "owner-accounts", key: "userId", label: "Edit personnel profile" },
      {
        id: "user-access-management",
        key: "userId",
        label: "Account access and roles",
      },
    ],
    "account-deletion-requests": [
      { id: "account-deletion-case", key: "deletionRequestId", label: "Open deletion case" },
    ],
    "account-deletion-case": [
      { id: "user-access-management", key: "userId", label: "Open account access", valuePath: "userId" },
    ],
    merchants: [
      { id: "owner-merchants", key: "merchantId", label: "Edit / remove vendor" },
      {
        id: "merchant-store-settings",
        key: "merchantId",
        label: "Store settings",
      },
    ],
    "catalog-products": [
      {
        id: "catalog-customizations",
        key: "productId",
        label: "Food options and supplements",
      },
    ],
    couriers: [
      { id: "owner-couriers", key: "courierId", label: "Edit / remove rider" },
      { id: "courier-detail", key: "courierId", label: "Rider history" },
    ],
    "relay-site-management": [
      { id: "owner-hubs", key: "relayPointId", label: "Remove / restore hub" },
      {
        id: "relay-site-detail",
        key: "relayPointId",
        label: "Manage operator assignment",
      },
      {
        id: "relay-logical-slots",
        key: "relayPointId",
        label: "Storage slots",
      },
    ],
    "owner-hubs": [
      { id: "relay-site-detail", key: "relayPointId", label: "Manage operator assignment" },
    ],
    "relay-site-detail": [
      { id: "owner-hubs", key: "relayPointId", label: "Remove / restore hub" },
    ],
    "merchant-orders": [
      {
        id: "merchant-order-detail",
        key: "subOrderId",
        label: "Preparation detail",
      },
    ],
    "merchant-cancellation-operations": [
      { id: "merchant-cancellation-case", key: "operationId", label: "Open cancellation case" },
    ],
    "merchant-cancellation-case": [
      { id: "merchant-order-detail", key: "subOrderId", label: "Open merchant order", valuePath: "subOrderId" },
      { id: "merchant-escalations", key: "subOrderId", label: "Open preparation escalations", valuePath: "subOrderId" },
    ],
    "relay-parcels": [
      { id: "relay-parcel-detail", key: "parcelId", label: "Parcel history" },
    ],
    returns: [
      { id: "return-detail", key: "returnId", label: "Return custody history" },
    ],
  };
  return (links[selected.value?.id ?? ""] ?? [])
    .filter((link) =>
      services.value.some(
        (service) => service.id === link.id && service.supported,
      ),
    )
    .map((link) => ({
      ...link,
      values: { [link.key]: readAt(row, link.valuePath ?? selected.value!.read!.rowId) },
    }));
});
const visibleRecords = computed(() => {
  const query = referenceSearchQuery(search.value);
  if (isActivityHistory.value) {
    const activity = records.value.filter(isOperationalActivity);
    return query
      ? activity.filter((row) => selected.value?.read?.columns.some(
        (column) => activityCell(row, column).toLowerCase().includes(query),
      ))
      : activity;
  }
  return query
    ? records.value.filter((row) =>
        JSON.stringify(row).toLowerCase().includes(query),
      )
    : records.value;
});

function applyActivitySearch(filters: AdminControlValues, query: string) {
  if (!isActivityHistory.value || loading.value || busy.value) return;
  reset(readValues, selected.value?.read?.fields);
  Object.assign(readValues, filters, { page: 0 });
  search.value = query;
  void refresh();
}

function changeActivityPage(offset: -1 | 1) {
  if (!isActivityHistory.value || loading.value || busy.value) return;
  if (offset === -1 ? activityPage.value === 0 : !hasOlderActivity.value) return;
  readValues.page = activityPage.value + offset;
  void refresh();
}

function readAt(row: Record<string, unknown>, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>(
      (value, key) =>
        value &&
        typeof value === "object" &&
        !["__proto__", "prototype", "constructor"].includes(key)
          ? (value as Record<string, unknown>)[key]
          : undefined,
      row,
    );
}
function text(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (Array.isArray(value)) return value.map(text).join(", ");
  if (typeof value === "object")
    return humanRecordEntries(value)
      .map(([key, item]) => `${human(key)}: ${text(referenceDisplayValue(value as Record<string, unknown>, key))}`)
      .join(" · ");
  return String(value);
}
function controlCopy(value: string): string {
  return translateAdminControlCopy(value, adminLanguage.value);
}
function activityCell(row: Record<string, unknown>, column: AdminControlColumn): string {
  if (column.key === 'action') return activityActionLabel(row.action, adminLanguage.value);
  if (column.key === 'phase') return activityResultLabel(row.phase, adminLanguage.value);
  if (column.key === 'actorUserId') {
    const reference = referenceText(row, 'actorUserId', '');
    if (reference && reference !== '—') return reference;
    const roles = typeof row.actorRoles === 'string'
      ? row.actorRoles.split(',').map(role => role.trim().replace(/^ROLE_/, ''))
      : [];
    if (roles.includes('SUPER_ADMIN')) return t('Owner', 'Propriétaire');
    if (roles.includes('STAFF_MANAGER')) return t('Staff manager', 'Responsable du personnel');
    if (roles.includes('ADMIN')) return t('Operations', 'Opérations');
    if (roles.includes('SUPPORT_AGENT')) return t('Support', 'Assistance');
    return t('Actor unavailable', 'Intervenant indisponible');
  }
  return format(row[column.key], column.format);
}
function enumLabel(value: string): string {
  return controlCopy(human(value));
}
function human(value: string): string {
  const tiers: Record<string, string> = { ADMIN: "Operations (support included)", STAFF_MANAGER: "Staff manager", SUPER_ADMIN: "Owner", SUPPORT_AGENT: "Legacy support (read only)" };
  if (tiers[value]) return tiers[value]!;
  return value
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replaceAll("_", " ")
    .replace(/^./, (char) => char.toUpperCase());
}
function format(value: unknown, kind?: string): string {
  if (value === null || value === undefined) return "—";
  if (kind === "money" && typeof value === "number")
    return `${value.toLocaleString(adminLanguage.value === "fr" ? "fr-FR" : undefined)} CFA`;
  if (kind === "date" && typeof value === "string")
    return Number.isNaN(Date.parse(value))
      ? value
      : adminLanguage.value === "fr" ? formatAdminDateTime(value) : new Date(value).toLocaleString();
  if (kind === "boolean") return value ? t("Yes", "Oui") : t("No", "Non");
  if (Array.isArray(value)) {
    if (
      value.every((item) =>
        ["string", "number", "boolean"].includes(typeof item),
      ) &&
      value.join(", ").length <= 80
    )
      return value.join(", ") || t("None", "Aucun");
    return `${value.length} ${value.length === 1 ? t("entry", "entrée") : t("entries", "entrées")}`;
  }
  if (typeof value === "object") return `${Object.keys(value).length} ${t("fields", "champs")}`;
  return text(value);
}
function reset(
  values: AdminControlValues,
  fields: readonly AdminControlField[] = [],
  row?: Record<string, unknown> | null,
) {
  Object.keys(values).forEach((key) => delete values[key]);
  fields.forEach((field) => {
    const existing =
      row && field.valueFrom ? readAt(row, field.valueFrom) : undefined;
    if (existing !== undefined && existing !== null)
      values[field.name] = existing;
    else if (field.defaultValue !== undefined)
      values[field.name] = field.defaultValue;
    else if (["idempotencyKey", "eventId"].includes(field.name))
      values[field.name] = crypto.randomUUID();
  });
}
function fieldOptions(field: AdminControlField, currentAction?: AdminControlAction): readonly string[] {
  if (currentAction?.id === 'review-deletion' && field.name === 'status') {
    return availableDeletionReviewStatuses(selectedRecord.value?.status);
  }
  if (currentAction?.id === 'resolve-cancellation' && field.name === 'decision') {
    return availableMerchantCancellationDecisions(selectedRecord.value);
  }
  if (field.name !== 'roleCode') return field.options ?? [];
  const availableRoles = grantableRoles(props.roles);
  const targetRoles = selectedRecord.value && readAt(selectedRecord.value, 'user.roles');
  const canRevokeSupport = currentAction?.id === 'revoke-role' && isOwner(props.roles) && Array.isArray(targetRoles) && targetRoles.includes('SUPPORT_AGENT');
  return (field.options ?? []).filter(role => availableRoles.includes(role) || (role === 'SUPPORT_AGENT' && canRevokeSupport));
}
const incidentHolders: Record<string, string> = {
  MERCHANT: 'Merchant at pickup', RIDER: 'Assigned rider', SEQUO: 'SEQUO', RELAY: 'Relay', UNKNOWN: 'Unconfirmed',
};
const incidentReasons: Record<string, string> = {
  PACKAGE_MISSING: 'Package missing', PACKAGE_DAMAGED: 'Package damaged', PICKUP_UNAVAILABLE: 'Pickup unavailable',
  RECIPIENT_UNREACHABLE: 'Recipient unreachable', ADDRESS_UNCLEAR: 'Address unclear', RELAY_UNAVAILABLE: 'Relay unavailable',
  SEQUO_UNAVAILABLE: 'SEQUO unavailable', OTHER: 'Other field problem',
};
function hasIncidentRelayPath(mission: Record<string, unknown> | null): boolean {
  return mission?.status === 'PROBLEM_REPORTED' && !!mission.pickupAt && !mission.deliveredAt && !mission.relayDepositedAt &&
    (mission.destinationType === 'CUSTOMER_ADDRESS' || (mission.destinationType === 'RELAY_POINT' && !!mission.relayPointId));
}
const selectedIncident = computed(() => {
  const mission = selectedRecord.value;
  if ((selected.value?.id !== 'delivery-missions' && selected.value?.id !== 'delivery-mission-detail') || !mission ||
      (mission.status !== 'PROBLEM_REPORTED' && !readAt(mission, 'incident.holder'))) return null;
  const holder = String(readAt(mission, 'incident.holder') ?? 'UNKNOWN');
  const next = readAt(mission, 'incident.nextAction');
  const canResolveBeforePickup = readAt(mission, 'incident.canResolveBeforePickup') === true;
  const note = readAt(mission, 'incident.note') ?? mission.problemMetadata;
  const reasonCode = String(readAt(mission, 'incident.reasonCode') ?? '');
  return {
    holder,
    canResolveBeforePickup,
    holderLabel: incidentHolders[holder] ?? "Unconfirmed",
    reason: incidentReasons[reasonCode] ?? 'Field problem reported',
    note: typeof note === 'string' ? note.trim() : '',
    instruction: canResolveBeforePickup
      ? 'Confirm pickup readiness, then resolve or requeue this mission.'
      : next === 'KEEP_PARCEL_AND_CONTACT_OPERATIONS' && holder === 'RIDER'
        ? hasIncidentRelayPath(mission)
          ? 'The rider keeps the parcel. Coordinate next instructions with operations or approve an eligible relay reroute.'
          : 'The rider keeps the parcel while operations confirms where to hand it over.'
        : 'Confirm the parcel holder with operations before taking a recovery action.',
  };
});
function canAct(item: AdminControlAction): boolean {
  if (!item.supported || (item.allowedRoles?.length && !item.allowedRoles.some(role => hasAdminRole(props.roles, role)))) return false;
  if (scopedRecord.value && selected.value?.read && !selectedRecord.value) return false;
  if (props.deliveryMission && selectedRecord.value?.id !== props.deliveryMission) return false;
  if (selectedIncident.value && ['assign', 'reassign', 'assign-policy', 'offer'].includes(item.id)) return false;
  if (item.id === 'resolve-problem' || (item.id === 'cancel' && selectedIncident.value)) {
    return selectedRecord.value?.status === 'PROBLEM_REPORTED' && selectedIncident.value?.canResolveBeforePickup === true;
  }
  if (item.id === 'relay-reroute') return selectedIncident.value?.holder === 'RIDER' && hasIncidentRelayPath(selectedRecord.value);
  if (item.id === 'review-deletion') return selectedRecord.value?.userId !== props.actorId && availableDeletionReviewStatuses(selectedRecord.value?.status).length > 0;
  if (item.id === 'resolve-cancellation') return availableMerchantCancellationDecisions(selectedRecord.value).length > 0;
  if (selected.value?.id === 'relay-site-detail') return Boolean(selectedRecord.value);
  if (item.path.startsWith('/api/admin/web/users/')) {
    if (item.path.endsWith('/access')) return canChangeAccountAccess(props.roles, props.actorId, selectedRecord.value);
    const status = selectedRecord.value && readAt(selectedRecord.value, 'user.status');
    if (status === 'PENDING' || status === 'DELETED') return false;
    if (['grant-role', 'revoke-role'].includes(item.id) && (status !== 'ACTIVE' || selectedRecord.value && readAt(selectedRecord.value, 'user.active') !== true)) return false;
    return canManageAccount(props.roles, props.actorId, selectedRecord.value?.user);
  }
  return true;
}
const hiddenActionFields = ['idempotencyKey', 'eventId', 'expectedUpdatedAt', 'expectedRevision', 'expectedRelayPointId', 'expectedStatus'];
function boundField(name: string) {
  return Object.hasOwn(props.recordValues ?? {}, name);
}
function matchesScope(values: AdminControlValues) {
  return Object.entries(props.recordValues ?? {}).every(([field, value]) => values[field] === value);
}
function verifyActionTarget(values: AdminControlValues) {
  if (!matchesScope(values)) throw new AdminDisplayError(t("The reviewed action targets a different record.", "L’action examinée concerne un autre dossier."));
  if (selected.value?.id !== 'user-access-management' || !selectedRecord.value) return;
  const expectedUserId = readAt(selectedRecord.value, 'user.id');
  if (values.userId !== expectedUserId || readValues.userId !== expectedUserId) {
    throw new AdminDisplayError(t("Reload this account before continuing.", "Actualisez ce compte avant de poursuivre."));
  }
}
function verifiedUserLabel(record: Record<string, unknown>, id: unknown) {
  const user = readAt(record, 'user');
  const name = readAt(record, 'user.displayName') || readAt(record, 'user.email');
  const reference = referenceText(user, 'id', '');
  return [name, reference].filter(Boolean).join(' · ') || referenceForId('userId', id);
}
function isQuickAccessAction(id: string) {
  return selected.value?.id === 'user-access-management' && (id === 'suspend' || id === 'restore');
}
function scopedRows(rows: Record<string, unknown>[], rowId: string) {
  return props.recordId ? rows.filter((row) => text(readAt(row, rowId)) === props.recordId) : rows;
}
function showActionField(field: AdminControlField) {
  if (boundField(field.name) || hiddenActionFields.includes(field.name)) return false;
  if (selected.value?.id === 'user-access-management' && field.name === 'userId') return false;
  if (action.value && isQuickAccessAction(action.value.id) && ['active', 'status'].includes(field.name)) return false;
  if (props.deliveryMission && field.name === 'missionId') return false;
  if (['deletionRequestId', 'operationId'].includes(field.name) || (selected.value?.id === 'relay-site-detail' && field.name === 'relayPointId')) return false;
  return field.name !== 'completionEvidence' || actionValues.status === 'COMPLETED';
}
function chooseRecord(row: Record<string, unknown>) {
  selectedRecord.value = row;
  if (pending.value) return;
  result.value = null;
  if (action.value) reset(actionValues, action.value.fields, row);
}
const caseQueues = ['account-deletion-requests', 'merchant-cancellation-operations'];
function openRecord(row: Record<string, unknown>) {
  if (props.openRecords) {
    if (!pending.value && !working.value) emit("recordOpened", row);
    return;
  }
  chooseRecord(row);
  if (!pending.value && caseQueues.includes(selected.value?.id ?? '')) {
    const link = relatedControls.value[0];
    if (link) void openControl(link.id, link.values);
  }
}
function chooseAction(id: string) {
  if (pending.value) {
    error.value = t("Review the pending action before starting another one.", "Examinez l’action en attente avant d’en commencer une autre.");
    return;
  }
  actionId.value = id;
  confirmationOpen.value = false;
  result.value = null;
  notice.value = "";
  error.value = "";
  completed.value = false;
  reset(actionValues, action.value?.fields, selectedRecord.value);
}
async function openQuickAccessAction() {
  const shortcut = quickAccessAction.value;
  if (!shortcut || loading.value || working.value || pending.value || uncertain.value) return;
  if (actionId.value !== shortcut.id || completed.value) chooseAction(shortcut.id);
  await nextTick();
  actionForm.value?.querySelector<HTMLTextAreaElement>('textarea[name="reason"]')?.focus();
}
async function refresh() {
  const service = selected.value;
  if (!service?.supported || !service.read || loading.value || busy.value)
    return;
  const requestGeneration = generation;
  const parameters = structuredClone({ ...readValues });
  try {
    buildAdminControlRequest(service.id, null, readValues);
  } catch (failure) {
    error.value =
      displayAdminError(failure, t("Choose a record to continue.", "Sélectionnez un dossier pour continuer."));
    return;
  }
  loading.value = true;
  error.value = "";
  try {
    const response = await readAdminControl(
      service.id,
      parameters,
      props.request,
    );
    if (requestGeneration !== generation) return;
    if (JSON.stringify(parameters) !== JSON.stringify({ ...readValues }))
      return;
    records.value = scopedRows(response.rows, service.read.rowId);
    const oldId =
      selectedRecord.value &&
      text(readAt(selectedRecord.value, service.read.rowId));
    const sameRecord = records.value.find(
      (row) => text(readAt(row, service.read!.rowId)) === oldId,
    );
    const singleRecord = service.read.shape === "record" || !!props.recordId;
    selectedRecord.value = sameRecord ?? (singleRecord ? records.value[0] ?? null : null);
    if (!sameRecord && !pending.value && action.value && singleRecord) {
      reset(actionValues, action.value.fields, selectedRecord.value);
    }
    lastReadAt.value = Date.now();
    loadedProductId.value =
      typeof parameters.productId === "string" ? parameters.productId : "";
    loadedMerchantId.value =
      typeof parameters.merchantId === "string" ? parameters.merchantId : "";
    if (!pending.value) uncertain.value = false;
  } catch (failure) {
    if (requestGeneration !== generation) return;
    records.value = [];
    selectedRecord.value = null;
    loadedProductId.value = "";
    loadedMerchantId.value = "";
    error.value =
      displayAdminError(failure, t("Could not load these records. Try again.", "Impossible de charger ces dossiers. Réessayez."));
  } finally {
    if (requestGeneration === generation) loading.value = false;
  }
}
function prepareAction() {
  if (
    !selected.value ||
    !action.value ||
    !canAct(action.value) ||
    busy.value ||
    uncertain.value
  )
    return;
  try {
    const values = structuredClone({ ...readValues, ...actionValues, ...props.recordValues });
    verifyActionTarget(values);
    if (action.value.id === 'resolve-cancellation' && !availableMerchantCancellationDecisions(selectedRecord.value).includes(String(values.decision))) {
      throw new AdminDisplayError(t("Choose a decision offered by the current cancellation case.", "Choisissez une décision proposée dans ce dossier d’annulation."));
    }
    buildAdminControlRequest(selected.value.id, action.value.id, values);
    reviewedValues.value = values;
    error.value = "";
    confirmationOpen.value = true;
  } catch (failure) {
    error.value =
      action.value.fields.some((field) =>
        ["expectedUpdatedAt", "expectedRevision"].includes(field.name) && !actionValues[field.name],
      )
        ? t("Select the current record above before reviewing this action.", "Sélectionnez le dossier actuel ci-dessus avant d’examiner l’action.")
        : displayAdminError(failure, t("Check the highlighted details.", "Vérifiez les informations signalées."));
  }
}
function storageKey(controlId = selected.value?.id, record = recordScope.value) {
  const missionScope = props.deliveryMission ? `:${props.deliveryMission}` : "";
  return `sequo_admin_control_pending:${props.actorId}:${controlId}${missionScope}${record}`;
}
function initialTool(): string {
  if (props.initialControl) return props.initialControl;
  if (!props.toolLayer) return "";
  try {
    return services.value.find(service => sessionStorage.getItem(storageKey(service.id)))?.id ?? "";
  } catch {
    return "";
  }
}
function clearPending() {
  if (selected.value) sessionStorage.removeItem(storageKey());
  pending.value = null;
}
function resolveAfterReview() {
  if (!pending.value || busy.value) return;
  if (
    !window.confirm(
      t("Have you checked the current server records for this action? Resolving this review will not repeat the request.", "Avez-vous vérifié les données serveur actuelles pour cette action ? Clore cet examen laisse la demande au même état."),
    )
  )
    return;
  clearPending();
  uncertain.value = false;
  completed.value = false;
  chooseAction(actionId.value);
}
function reviewRetry() {
  if (
    !pending.value ||
    !action.value?.fields.some((field) => ["idempotencyKey", "eventId"].includes(field.name)) ||
    busy.value
  )
    return;
  reviewedValues.value = structuredClone({ ...pending.value.values });
  confirmationOpen.value = true;
}
async function confirmAction() {
  if (
    !selected.value ||
    !action.value ||
    busy.value ||
    !canAct(action.value) ||
    (!pending.value && !reviewedValues.value)
  )
    return;
  const requestGeneration = generation;
  busy.value = true;
  confirmationOpen.value = false;
  error.value = "";
  notice.value = "";
  const values = pending.value?.values ?? reviewedValues.value!;
  try {
    verifyActionTarget(values);
    if (!pending.value)
      pending.value = {
        actorId: props.actorId,
        controlId: selected.value.id,
        actionId: action.value.id,
        values,
        acknowledged: false,
      };
    sessionStorage.setItem(storageKey(), JSON.stringify(pending.value));
    const response = await runAdminControlAction(
      selected.value.id,
      action.value.id,
      values,
      props.request,
    );
    if (requestGeneration !== generation) return;
    result.value = response.response;
    if (response.readbackError) {
      pending.value.acknowledged = true;
      sessionStorage.setItem(storageKey(), JSON.stringify(pending.value));
      notice.value = response.readbackError;
      uncertain.value = true;
    } else {
      clearPending();
      uncertain.value = false;
      completed.value = true;
      notice.value = response.readback
        ? t("Action confirmed and current server records refreshed.", "Action confirmée et données serveur actualisées.")
        : t("The server acknowledged the action. Review the recorded result below.", "Le serveur a confirmé l’action. Vérifiez le résultat enregistré ci-dessous.");
      if (response.readback?.controlId === selected.value.id) {
        records.value = scopedRows(response.readback.rows, selected.value.read!.rowId);
        const id =
          selectedRecord.value &&
          selected.value.read &&
          text(readAt(selectedRecord.value, selected.value.read.rowId));
        if (id && selected.value.read)
          selectedRecord.value =
            records.value.find(
              (row) => text(readAt(row, selected.value!.read!.rowId)) === id,
            ) ?? null;
      }
      if (action.value.id === 'relay-reroute' || action.value.id === 'resolve-problem') {
        const updated = response.readback?.rows[0];
        if (updated && updated.id === selectedRecord.value?.id) {
          records.value = records.value.map(row => row.id === updated.id ? updated : row);
          selectedRecord.value = updated;
        }
      }
      emit("changed");
    }
  } catch (failure) {
    if (requestGeneration !== generation) return;
    uncertain.value = true;
    error.value = `${displayAdminError(failure, t("The request was not confirmed.", "La demande n’a pas été confirmée."))} ${t("Refresh and inspect the record before trying again.", "Actualisez et examinez le dossier avant de réessayer.")}`;
  } finally {
    if (requestGeneration === generation) busy.value = false;
  }
}
function activateService(service?: AdminControlDescriptor) {
  generation++;
  loading.value = false;
  busy.value = false;
  records.value = [];
  selectedRecord.value = null;
  search.value = "";
  error.value = "";
  notice.value = "";
  result.value = null;
  actionId.value = "";
  uncertain.value = false;
  confirmationOpen.value = false;
  completed.value = false;
  pending.value = null;
  loadedProductId.value = "";
  loadedMerchantId.value = "";
  lastReadAt.value = undefined;
  reset(readValues, service?.read?.fields);
  if (service?.id === props.initialControl) Object.assign(readValues, props.initialValues);
  Object.assign(readValues, props.recordValues);
  reset(actionValues);
  if (service) {
    try {
      const currentKey = storageKey(service.id);
      const current = sessionStorage.getItem(currentKey);
      const previousKey = storageKey(service.id, "");
      const previous = !current && previousKey !== currentKey ? sessionStorage.getItem(previousKey) : null;
      const stored = JSON.parse(current ?? previous ?? "null") as PendingIntent | null;
      if (
        stored &&
        stored.actorId === props.actorId &&
        stored.controlId === service.id &&
        service.actions.some((item) => item.id === stored.actionId) &&
        stored.values &&
        typeof stored.values === "object" &&
        !Array.isArray(stored.values) &&
        matchesScope(stored.values)
      ) {
        if (previous) {
          sessionStorage.setItem(currentKey, previous);
          sessionStorage.removeItem(previousKey);
        }
        pending.value = stored;
        actionId.value = stored.actionId;
        Object.assign(actionValues, stored.values);
        uncertain.value = true;
        for (const field of service.read?.fields ?? [])
          if (stored.values[field.name] !== undefined)
            readValues[field.name] = stored.values[field.name];
        notice.value =
          t("A previously submitted action needs review. Its original request has been preserved; inspect the server records before continuing.", "Une action déjà envoyée doit être examinée. Sa demande initiale est conservée. Consultez les données du serveur avant de continuer.");
      }
    } catch {
      error.value =
        t("Could not read the previous action review. Inspect the server records before repeating an action.", "Impossible de lire l’examen précédent. Consultez les données du serveur avant de répéter l’action.");
      uncertain.value = true;
    }
  }
  if (
    !pending.value && !uncertain.value && service?.id === props.initialControl && props.initialAction &&
    actions.value.some((item) => item.id === props.initialAction && canAct(item))
  ) chooseAction(props.initialAction);
  if (
    service?.supported &&
    service.read &&
    !(service.read.fields ?? []).some(
      (field) => field.required && readValues[field.name] === undefined,
    )
  )
    void refresh();
}
watch(confirmationOpen, async (open) => {
  if (open) {
    confirmationTrigger = document.activeElement as HTMLElement;
    await nextTick();
    confirmationDialog.value?.querySelector<HTMLElement>("button")?.focus();
  } else if (confirmationTrigger?.isConnected) confirmationTrigger.focus();
});
function trapConfirmationFocus(event: KeyboardEvent) {
  if (event.key !== "Tab" || !confirmationDialog.value) return;
  const items = [
    ...confirmationDialog.value.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]',
    ),
  ];
  const first = items[0],
    last = items.at(-1);
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last?.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first?.focus();
  }
}
async function openControl(controlId: string, values: AdminControlValues) {
  if (!services.value.some((service) => service.id === controlId) || busy.value)
    return;
  selectedId.value = controlId;
  await nextTick();
  Object.assign(readValues, values, props.recordValues);
  await refresh();
}
watch(
  () => [selected.value?.id, recordScope.value],
  () => activateService(selected.value),
  { immediate: true },
);
watch(
  () => props.category,
  () => {
    selectedId.value = services.value[0]?.id ?? "";
  },
);
watch(
  () => props.refreshKey,
  () => {
    if (!busy.value && !confirmationOpen.value) void refresh();
  },
);
onBeforeUnmount(() => {
  generation++;
});
defineExpose({ refresh, openControl, working });
</script>

<template>
  <section
    v-if="services.length"
    class="operations-controls"
    :aria-label="t('Service controls', 'Commandes opérationnelles')"
  >
    <div v-if="!toolLayer && !deliveryMission" class="section-caption">
      <div>
        <span class="eyebrow">{{ t('Manage this service', 'Gérer ce service') }}</span>
        <h2>{{ t('Operational controls', 'Gestion opérationnelle') }}</h2>
      </div>
      <span class="subtle"
        >{{ services.length }}
        {{ services.length === 1 ? t('workspace', 'espace de gestion') : t('workspaces', 'espaces de gestion') }}</span
      >
    </div>
    <label v-if="toolLayer && !deliveryMission && services.length > 1" class="workspace-tool-picker">
      {{ t('Choose a tool', 'Choisir un outil') }}
      <select :value="selected?.id ?? ''" :disabled="working"
        @change="selectedId = ($event.target as HTMLSelectElement).value">
        <option value="" disabled>{{ t('Select a tool…', 'Sélectionner un outil…') }}</option>
        <option v-for="service in services" :key="service.id" :value="service.id">
          {{ controlCopy(service.label) }}{{ service.supported ? '' : t(' · unavailable', ' · indisponible') }}
        </option>
      </select>
    </label>
    <div
      v-else-if="!toolLayer && !deliveryMission"
      class="control-services"
      role="tablist"
      :aria-label="t('Service workspaces', 'Espaces de gestion')"
    >
      <button
        v-for="service in services"
        :key="service.id"
        type="button"
        class="service-tab"
        :disabled="busy || confirmationOpen"
        role="tab"
        :aria-selected="selected?.id === service.id"
        :class="{ selected: selected?.id === service.id }"
        @click="selectedId = service.id"
      >
        <span class="service-tab-icon"
          ><AdminIcon
            :name="service.supported ? 'catalog' : 'lock'"
            :size="17" /></span
        ><strong>{{ controlCopy(service.label) }}</strong
        ><AdminIcon name="chevron_right" :size="16" />
      </button>
    </div>
    <article v-if="selected" class="panel control-workspace">
      <div class="panel-heading">
        <div>
          <h3>{{ deliveryMission && selectedRecord ? referenceText(selectedRecord) : controlCopy(selected.label) }}</h3>
          <p>{{ controlCopy(selected.description) }}</p>
        </div>
        <button v-if="deliveryMission || (isOrderDetail && !orderLookup)" class="icon-button secondary" type="button" :disabled="loading || busy"
          :aria-label="deliveryMission ? t('Refresh delivery details', 'Actualiser le détail de la livraison') : t('Refresh order details', 'Actualiser le détail de la commande')" @click="refresh">
          <AdminIcon name="refresh" :size="17" :class="{ spinning: loading }" />
        </button>
        <span v-else-if="lastReadTime" class="subtle">{{ t("Updated", "Mis à jour à") }} {{ lastReadTime }}</span>
      </div>
      <div v-if="!selected.supported" class="empty-state compact-empty">
        <AdminIcon name="lock" :size="28" />
        <h3>{{ t('Not available yet', 'Bientôt disponible') }}</h3>
        <p>
          {{
            selected.reason ? controlCopy(selected.reason) : t("This capability needs a supported server workflow before it can be controlled here.", "Cette fonctionnalité nécessite un parcours serveur compatible.")
          }}
        </p>
      </div>
      <template v-else>
        <form v-if="orderLookup" class="control-filter-grid order-lookup" @submit.prevent="submitOrderLookup">
          <label :for="orderInputId">{{ t('Order reference', 'Référence de la commande') }}</label>
          <AdminReferenceInput
            ref="orderReferenceInput"
            v-model="readValues[orderLookup.name]"
            class="order-lookup-reference"
            :input-id="orderInputId"
            :field="orderLookup"
            :request="request"
          />
          <button type="submit" class="secondary" :disabled="loading || !readValues.orderId || !orderReferenceInput?.referenceReady">
            <AdminIcon name="search" :size="16" />{{ t('Load order', 'Charger la commande') }}
          </button>
        </form>
        <form
          v-else-if="!deliveryMission && !isActivityHistory && readFields.length"
          v-show="!isNotificationInbox || inboxFiltersOpen"
          :id="isNotificationInbox ? 'notification-inbox-filters' : undefined"
          class="control-filter-grid"
          :class="{ 'catalog-filter-grid': catalogFilters }"
          @submit.prevent="refresh"
        >
          <template v-if="catalogFilters">
            <label class="catalog-filter-merchant-label" :for="catalogMerchantInputId">
              {{ controlCopy(catalogFilters.merchant.label) }}
            </label>
            <AdminReferenceInput
              v-model="readValues[catalogFilters.merchant.name]"
              class="catalog-filter-merchant"
              :input-id="catalogMerchantInputId"
              :field="catalogFilters.merchant"
              :request="request"
            />
            <label class="catalog-filter-archived">
              <input v-model="readValues[catalogFilters.archived.name]" type="checkbox" />
              {{ t(catalogFilters.archived.label, "Inclure les produits inactifs ou archivés") }}
            </label>
          </template>
          <label v-for="field in catalogFilters ? [] : readFields" :key="field.name"
            ><span
              >{{ controlCopy(field.label) }}<small v-if="field.required"> *</small></span
            ><select
              v-if="field.type === 'boolean'"
              v-model="readValues[field.name]"
            >
              <option
                v-if="!field.required && field.defaultValue === undefined"
                :value="undefined"
              >
                {{ t('Any', 'Tous') }}
              </option>
              <option :value="true">{{ t('Yes', 'Oui') }}</option>
              <option :value="false">{{ t('No', 'Non') }}</option></select
            ><select
              v-else-if="field.type === 'enum'"
              v-model="readValues[field.name]"
            >
              <option v-if="!field.required" value="">{{ t('Any', 'Tous') }}</option>
              <option
                v-for="option in fieldOptions(field)"
                :key="option"
                :value="option"
              >
                {{ enumLabel(option) }}
              </option></select
            ><AdminReferenceInput
              v-else-if="hasAdminReference(field.name)"
              v-model="readValues[field.name]"
              :field="field"
              :request="request"
            /><input
              v-else
              v-model="readValues[field.name]"
              :type="
                field.type === 'number'
                  ? 'number'
                  : field.type === 'datetime'
                    ? 'datetime-local'
                    : 'text'
              "
              :required="field.required"
              :placeholder="field.placeholder && controlCopy(field.placeholder)"
              :maxlength="field.maxLength"
              :min="field.min"
              :max="field.max"
              :step="field.integer ? 1 : 'any'"
            /><small v-if="field.description">{{ controlCopy(field.description) }}</small></label>
          <button type="submit" class="secondary" :disabled="loading || busy">
            <AdminIcon name="search" :size="16" />{{ t('Load records', 'Charger les dossiers') }}
          </button>
        </form>
        <p v-if="error" class="error-text" role="alert">{{ error }}</p>
        <p v-if="notice" class="notice-text" role="status">{{ notice }}</p>
        <p v-if="selected.id === 'account-deletion-case' && selectedRecord?.accessRevocationDeferred" class="notice-text" role="status">
          {{ t('Access remains active while protected responsibilities are reassigned. Check the linked account before approving this request.', 'L’accès reste actif pendant la réaffectation des responsabilités protégées. Vérifiez le compte associé avant d’approuver la demande.') }}
        </p>
        <div v-if="selected.read && !deliveryMission && !isOrderDetail" class="resource-toolbar">
          <div v-if="!scopedRecord">
            <strong>{{ visibleRecords.length }}</strong>
            <span class="subtle">{{
              visibleRecords.length === 1 ? t('record', 'dossier') : t('records', 'dossiers')
            }}</span>
          </div>
          <div class="resource-toolbar-actions">
            <ActivityHistorySearch
              v-if="isActivityHistory"
              :filters="readValues"
              :query="search"
              :actor-field="selected.read.fields?.find(field => field.name === 'actorUserId')"
              :request="request"
              :disabled="loading || busy"
              @apply="applyActivitySearch"
            />
            <label v-else-if="!scopedRecord" class="search-field"
              ><AdminIcon name="search" :size="16" /><input
                v-model="search"
                type="search"
                :aria-label="t('Search loaded service records', 'Rechercher dans les dossiers chargés')"
                :placeholder="t('Search records…', 'Rechercher des dossiers…')" /></label>
            <button
              v-if="isNotificationInbox"
              type="button"
              class="icon-button secondary"
              :aria-label="t('Inbox filters', 'Filtres de la boîte de réception')"
              :aria-expanded="inboxFiltersOpen"
              aria-controls="notification-inbox-filters"
              @click="inboxFiltersOpen = !inboxFiltersOpen"
            >
              <AdminIcon name="tune" :size="17" />
            </button>
            <button
              class="icon-button secondary"
              type="button"
              :disabled="loading || busy"
              :aria-label="t('Refresh service records', 'Actualiser les dossiers')"
              @click="refresh"
            >
              <AdminIcon
                name="refresh"
                :class="{ spinning: loading }"
                :size="17"
              />
            </button>
          </div>
        </div>
        <div v-if="loading" class="empty-state compact-empty" role="status">
          <span class="loader" />{{ t('Loading current records…', 'Chargement des dossiers actuels…') }}
        </div>
        <template v-else-if="isOrderDetail">
          <AdminOrderDetails v-if="selectedRecord" :record="selectedRecord" />
          <p v-else-if="!error" class="subtle">
            {{ t('Enter an order reference to see its details.', 'Saisissez une référence pour voir le détail de la commande.') }}
          </p>
        </template>
        <div
          v-else-if="selected.read && !visibleRecords.length && !error"
          class="empty-state compact-empty"
        >
          <AdminIcon name="inventory_2" :size="28" />
          <h3 v-if="isActivityHistory">{{ t('No matching activity on this page', 'Aucune activité correspondante sur cette page') }}</h3>
          <h3 v-else>{{ t('No records to show', 'Aucun dossier à afficher') }}</h3>
          <p v-if="!isActivityHistory">
            {{
              readFields.some((field) => field.required)
                ? t('Choose the required filters, then load records.', 'Choisissez les filtres requis puis chargez les dossiers.')
                : t('Records will appear here when this service has activity.', 'Les dossiers apparaîtront ici dès que le service aura de l’activité.')
            }}
          </p>
        </div>
        <dl v-else-if="(deliveryMission || scopedRecord) && selected.read && selectedRecord" class="delivery-record-summary">
          <div v-for="column in selected.read.columns.filter(item => !deliveryMission || item.key !== 'deliveryCode')" :key="column.key">
            <dt>{{ controlCopy(column.label) }}</dt>
            <dd>{{ format(referenceDisplayValue(selectedRecord, column.key), column.format) }}</dd>
          </div>
        </dl>
        <div
          v-else-if="selected.read && visibleRecords.length"
          class="resource-table-wrap"
        >
          <table class="resource-table">
            <thead>
              <tr>
                <th v-for="column in selected.read.columns" :key="column.key">
                  {{ controlCopy(column.label) }}
                </th>
                <th v-if="!isActivityHistory"><span class="sr-only">{{ t('Open record', 'Ouvrir le dossier') }}</span></th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(row, index) in visibleRecords"
                :key="text(readAt(row, selected.read.rowId)) || index"
                :class="{ 'row-selected': selectedRecord === row }"
                :aria-current="selectedRecord === row ? 'true' : undefined"
              >
                <td v-for="column in selected.read.columns" :key="column.key">
                  {{ isActivityHistory ? activityCell(row, column) : format(referenceDisplayValue(row, column.key), column.format) }}
                </td>
                <td v-if="!isActivityHistory">
                  <button
                    type="button"
                    class="text-button"
                    :disabled="openRecords && (!!pending || working)"
                    @click="openRecord(row)"
                  >
                    {{ caseQueues.includes(selected.id) ? t('Open case', 'Ouvrir le dossier') : t('Manage', 'Gérer') }}<AdminIcon name="chevron_right" :size="15" />
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <nav v-if="isActivityHistory && (activityPage > 0 || hasOlderActivity)"
          class="activity-pagination" :aria-label="t('Activity pages', 'Pages de l’historique')">
          <button type="button" class="secondary" :aria-disabled="loading || activityPage === 0"
            @click="changeActivityPage(-1)">
            {{ t('Previous', 'Précédent') }}
          </button>
          <span class="subtle" aria-live="polite">{{ t('Page', 'Page') }} {{ activityPage + 1 }}</span>
          <button type="button" class="secondary" :aria-disabled="loading || !hasOlderActivity"
            @click="changeActivityPage(1)">
            {{ t('Next', 'Suivant') }}
          </button>
        </nav>
        <div v-if="relatedControls.length" class="related-controls">
          <button
            v-for="link in relatedControls"
            :key="link.id"
            class="secondary"
            type="button"
            @click="openControl(link.id, link.values)"
          >
            {{ controlCopy(link.label) }}<AdminIcon name="arrow_forward" :size="15" />
          </button>
        </div>
        <MerchantStoreEditor
          v-if="
            selected.id === 'merchant-store-settings' &&
            loadedMerchantId &&
            loadedMerchantId === readValues.merchantId
          "
          :key="loadedMerchantId"
          :merchant-id="loadedMerchantId"
          :actor-id="actorId"
          :request="request"
          @changed="
            refresh();
            emit('changed');
          "
        />
        <CatalogOptionsEditor
          v-if="
            selected.id === 'catalog-customizations' &&
            loadedProductId &&
            loadedProductId === readValues.productId
          "
          :key="loadedProductId"
          :product-id="loadedProductId"
          :actor-id="actorId"
          :request="request"
          @changed="
            refresh();
            emit('changed');
          "
        />
        <aside v-if="selectedIncident" class="notice-text" :aria-label="t('Reported delivery problem', 'Problème de livraison signalé')">
          <strong>{{ controlCopy(selectedIncident.reason) }}</strong>
          <p>{{ t("Parcel holder:", "Détenteur du colis :") }} {{ controlCopy(selectedIncident.holderLabel) }}</p>
          <p v-if="selectedIncident.note">{{ selectedIncident.note }}</p>
          <p>{{ controlCopy(selectedIncident.instruction) }}</p>
        </aside>
        <slot v-if="selectedRecord && !loading && !error" name="record-context" :record="selectedRecord" />
        <div
          v-if="
            actions.length && selected.id !== 'catalog-customizations' && (!deliveryMission || selectedRecord)
          "
          class="control-action-area"
        >
          <div class="section-caption">
            <div>
              <h3>{{ deliveryMission ? t('Delivery actions', 'Actions de livraison') : t('Actions', 'Actions') }}</h3>
              <p>
                {{
                  selectedRecord
                    ? t('Review the selected record, then choose an action.', 'Examinez le dossier sélectionné puis choisissez une action.')
                    : t('Select a record above or choose a creation action.', 'Sélectionnez un dossier ou choisissez une action de création.')
                }}
              </p>
            </div>
            <div class="control-action-buttons">
              <button
                v-if="quickAccessAction"
                type="button"
                class="secondary"
                :class="{ 'suspend-access-button': quickAccessAction.id === 'suspend' }"
                :disabled="loading || working || !!pending || uncertain"
                @click="openQuickAccessAction"
              >
                {{ controlCopy(quickAccessAction.label) }}
              </button>
              <select
                v-if="pickerActions.length"
                :value="isQuickAccessAction(actionId) ? '' : actionId"
                :disabled="busy || confirmationOpen || !!pending"
                :aria-label="t('Choose service action', 'Choisir une action')"
                @change="chooseAction(($event.target as HTMLSelectElement).value)"
              >
                <option value="">{{ quickAccessAction ? t('Other actions…', 'Autres actions…') : t('Choose an action…', 'Choisir une action…') }}</option>
                <option v-for="item in pickerActions" :key="item.id" :value="item.id">
                  {{ controlCopy(item.label) }}{{ canAct(item) ? "" : t(' · unavailable', ' · indisponible') }}
                </option>
              </select>
            </div>
          </div>
          <form
            v-if="action"
            ref="actionForm"
            class="action-form"
            @submit.prevent="prepareAction"
          >
            <p v-if="!canAct(action)" class="notice-text">
              {{
                action.reason ? controlCopy(action.reason) : (selectedIncident ? t("Review the recorded parcel holder before taking this action.", "Vérifiez qui détient le colis avant cette action.") : t("This action needs an additional administrator permission.", "Cette action exige une autorisation supplémentaire."))
              }}
            </p>
            <p v-else-if="action.description" class="subtle">
              {{ controlCopy(action.description) }}
            </p>
            <fieldset
              :disabled="
                busy ||
                confirmationOpen ||
                !canAct(action) ||
                uncertain ||
                completed
              "
            >
              <div class="action-field-grid">
                <template v-for="field in action.fields.filter(showActionField)" :key="field.name">
                  <AdminActionReasonField
                    v-if="field.name === 'reason' && reasonSuggestions.length"
                    :label="controlCopy(field.label)"
                    :model-value="String(actionValues[field.name] ?? '')"
                    :suggestions="reasonSuggestions"
                    :required="field.required"
                    :max-length="field.maxLength"
                    @update:model-value="actionValues[field.name] = $event"
                  />
                  <label v-else><span
                    >{{ controlCopy(field.label)
                    }}<small v-if="field.required || field.name === 'completionEvidence'"> *</small></span
                  ><select
                    v-if="field.type === 'boolean'"
                    v-model="actionValues[field.name]"
                  >
                    <option v-if="!field.required || field.requireTrue" :value="undefined">
                      {{ field.requireTrue ? t('Select…', 'Sélectionner…') : t('Leave unchanged', 'Conserver') }}
                    </option>
                    <option :value="true">{{ t('Yes', 'Oui') }}</option>
                    <option v-if="!field.requireTrue" :value="false">{{ t('No', 'Non') }}</option></select
                  ><select
                    v-else-if="field.type === 'enum'"
                    v-model="actionValues[field.name]"
                  >
                    <option value="">
                      {{ field.required ? t('Select…', 'Sélectionner…') : t('Leave unchanged', 'Conserver') }}
                    </option>
                    <option
                      v-for="option in fieldOptions(field, action)"
                      :key="option"
                      :value="option"
                    >
                      {{ enumLabel(option) }}
                    </option></select
                  ><textarea
                    v-else-if="
                      field.type === 'string' && (field.maxLength ?? 0) > 255
                    "
                    :value="String(actionValues[field.name] ?? '')"
                    @input="
                      actionValues[field.name] = (
                        $event.target as HTMLTextAreaElement
                      ).value
                    "
                    :required="field.required || field.name === 'completionEvidence'"
                    :maxlength="field.maxLength"
                    :placeholder="field.placeholder && controlCopy(field.placeholder)"
                    rows="3"
                  /><input
                    v-else-if="field.name === 'messageId'"
                    :value="actionValues.messageId ? selectedRecord?.title ?? t('Selected message', 'Message sélectionné') : ''"
                    readonly required :placeholder="t('Select a message above', 'Sélectionnez un message ci-dessus')"
                  /><AdminReferenceInput
                    v-else-if="hasAdminReference(field.name)"
                    v-model="actionValues[field.name]"
                    :field="field"
                    :request="request"
                    :disabled="['relay-reroute', 'resolve-problem'].includes(action.id) && field.name === 'missionId'"
                  /><input
                    v-else
                    v-model="actionValues[field.name]"
                    :type="
                      field.type === 'number'
                        ? 'number'
                        : field.type === 'datetime'
                          ? 'datetime-local'
                          : 'text'
                    "
                    :required="field.required"
                    :placeholder="field.placeholder && controlCopy(field.placeholder)"
                    :maxlength="field.maxLength"
                    :min="field.min"
                    :max="field.max"
                    :step="field.integer ? 1 : 'any'"
                  /><small v-if="field.description">{{ controlCopy(field.description) }}</small></label>
                </template>
              </div>
              <div class="form-footer">
                <p class="subtle">
                  {{ t('Changes are checked and recorded by the server.', 'Le serveur vérifie et enregistre les modifications.') }}
                </p>
                <button
                  type="submit"
                  :disabled="busy || !canAct(action) || uncertain || completed || needsActionReason"
                >
                  <span v-if="busy" class="loader small" /><AdminIcon
                    v-else
                    name="check"
                    :size="16"
                  />{{ busy ? t('Saving…', 'Enregistrement…') : t('Review action', 'Examiner l’action') }}
                </button>
              </div>
            </fieldset>
            <div v-if="uncertain" class="pending-action-tools">
              <button
                type="button"
                class="secondary"
                :disabled="busy"
                @click="refresh"
              >
                {{ t('Refresh server records', 'Actualiser les données du serveur') }}</button
              ><button
                v-if="
                  pending &&
                  action.fields.some((field) => field.name === 'idempotencyKey')
                "
                type="button"
                class="secondary"
                :disabled="busy"
                @click="reviewRetry"
              >
                {{ t('Review exact retry', 'Examiner la relance à l’identique') }}</button
              ><button
                v-if="pending"
                type="button"
                class="text-button"
                :disabled="busy"
                @click="resolveAfterReview"
              >
                {{ t('Resolve after review', 'Clore après examen') }}
              </button>
            </div>
            <button
              v-if="completed"
              type="button"
              class="secondary"
              @click="chooseAction(isQuickAccessAction(actionId) ? '' : actionId)"
            >
              {{ t('Start another action', 'Commencer une autre action') }}
            </button>
          </form>
        </div>
        <details v-if="selectedRecord && !isActivityHistory && !isOrderDetail" class="record-details">
          <summary>{{ t('Selected record details', 'Détails du dossier sélectionné') }}</summary>
          <dl>
            <div v-for="([key, value]) in humanRecordEntries(selectedRecord)" :key="key">
              <dt>{{ enumLabel(String(key)) }}</dt>
              <dd>{{ text(referenceDisplayValue(selectedRecord!, String(key))) }}</dd>
            </div>
          </dl>
        </details>
        <details v-if="result !== null" class="record-details">
          <summary>{{ t('Recorded server result', 'Résultat enregistré sur le serveur') }}</summary>
          <pre>{{ JSON.stringify(referenceDisplayTree(result), null, 2) }}</pre>
        </details>
      </template>
    </article>
    <div
      v-if="confirmationOpen && action"
      class="modal-backdrop"
      @click.self="confirmationOpen = false"
      @keydown.esc.stop="confirmationOpen = false"
    >
      <section
        ref="confirmationDialog"
        class="confirm-dialog"
        @keydown="trapConfirmationFocus"
        role="dialog"
        aria-modal="true"
        aria-labelledby="control-confirm-title"
        tabindex="-1"
      >
        <div class="confirm-icon"><AdminIcon name="shield" :size="25" /></div>
        <h2 id="control-confirm-title">{{ controlCopy(action.label) }}{{ t("?", " ?") }}</h2>
        <p>{{ controlCopy(action.confirmation) }}</p>
        <dl class="confirmation-values">
          <div v-if="action.id === 'review-deletion'"><dt>{{ t('Account', 'Compte') }}</dt><dd>{{ referenceText(selectedRecord, 'userId') }}</dd></div>
          <div v-if="action.id === 'resolve-cancellation'"><dt>{{ t('Merchant order', 'Commande du commerçant') }}</dt><dd>{{ referenceText(selectedRecord, 'subOrderId') }}</dd></div>
          <div
            v-for="field in action.fields.filter(
              (field) =>
                !hiddenActionFields.includes(field.name) &&
                !['deletionRequestId', 'operationId'].includes(field.name) &&
                (field.name !== 'completionEvidence' || reviewedValues?.status === 'COMPLETED') &&
                reviewedValues?.[field.name] !== undefined &&
                reviewedValues?.[field.name] !== '',
            )"
            :key="field.name"
          >
            <dt>{{ controlCopy(field.label) }}</dt>
            <dd v-if="field.name === 'missionId' && deliveryMission">{{ referenceText(selectedRecord) }}</dd>
            <dd v-else-if="field.name === 'messageId'">{{ selectedRecord?.title ?? t('Selected message', 'Message sélectionné') }}</dd>
            <dd v-else-if="field.name === 'userId' && selected?.id === 'user-access-management' && selectedRecord">
              {{ verifiedUserLabel(selectedRecord, reviewedValues?.userId) }}
            </dd>
            <dd v-else-if="hasAdminReference(field.name)">{{ referenceForId(field.name, reviewedValues?.[field.name]) }}</dd>
            <dd v-else>{{ text(reviewedValues?.[field.name]) }}</dd>
          </div>
        </dl>
        <div class="dialog-actions">
          <button
            type="button"
            class="secondary"
            autofocus
            @click="confirmationOpen = false"
          >
            {{ t('Cancel', 'Annuler') }}</button
          ><button type="button" :disabled="busy" @click="confirmAction">
            {{ t('Confirm action', 'Confirmer l’action') }}<AdminIcon name="arrow_forward" :size="16" />
          </button>
        </div>
      </section>
    </div>
  </section>
</template>

<style scoped>
.control-action-buttons { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.control-action-buttons select { max-width: 270px; font-size: 12px; }
.control-action-buttons .suspend-access-button { color: var(--red); }
.workspace-tool-picker {
  width: min(100%, 420px);
  margin-bottom: 12px;
}
.delivery-record-summary {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(145px, 100%), 1fr));
  gap: 12px;
}
.delivery-record-summary dd { overflow-wrap: anywhere; }
.activity-pagination {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 12px;
}
.activity-pagination [aria-disabled='true'] {
  opacity: 0.46;
  cursor: default;
}
</style>
