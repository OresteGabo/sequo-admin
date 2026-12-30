<script setup lang="ts">
import { AdminDisplayError, AdminRequestError, displayAdminError } from './adminErrors'
import { orderStatusMessage } from './orderStatusCopy'
import { localDeadline, useVisibleDeadline } from './adminVisibleDeadline'
import { computed, nextTick, onBeforeUnmount, reactive, ref, useId, watch } from "vue";
import { accountAccessNotice, accountAccessShortcut, canChangeAccountAccess, canChangeAccountRoles, canManageAccount, grantableRoles, hasAdminAccess, isOwner } from "./adminPermissions";
import AdminActionReasonField from "./AdminActionReasonField.vue";
import AdminPermissionNotice from "./AdminPermissionNotice.vue";
import { adminReasonSuggestions } from "./adminActionReasons";
import ActivityHistorySearch from "./ActivityHistorySearch.vue";
import { activityActionLabel, activityActorLabel, activityResultLabel, isAccountToolActivity, isOperationalActivity } from "./activityHistory";
import AdminIcon from "./AdminIcon.vue";
import { adminLanguage, formatAdminDateTime, t } from "./adminLocale";
import { formatAdminCode, formatAdminNotification, translateAdminControlCopy } from "./adminControlCopy";
import AdminReferenceInput from "./AdminReferenceInput.vue";
import AdminOrderDetails from "./AdminOrderDetails.vue";
import AdminOrderLookup from "./AdminOrderLookup.vue";
import AdminDeliveryJourney from "./AdminDeliveryJourney.vue";
import DeliveryIncidentPhoto from "./DeliveryIncidentPhoto.vue";
import { deliveryIncidentLocation } from "./deliveryIncidentLocation";
import { deliveryIncidentPhotoEvidence, type DeliveryIncidentPhotoEvidence } from "./deliveryIncidentEvidence";
import AdminRecordSections from "./AdminRecordSections.vue";
import { actionResultDetails, adminRecordDetails, type DisplayFact, type DisplaySection, type RecordFormat, type RecordSection } from "./adminRecordDetails";
import { hasAdminReference, referenceText, referenceDisplayValue, referenceForId, referenceSearchQuery } from "./adminReferences";
import CatalogOptionsEditor from "./CatalogOptionsEditor.vue";
import GroceryDeliveryNotice from "./GroceryDeliveryNotice.vue";
import MerchantStoreEditor from "./MerchantStoreEditor.vue";
import CopyableReference from "./CopyableReference.vue";
import PaymentTechnicalDetails from "./PaymentTechnicalDetails.vue";
import { formatPaymentCfa, paymentMode, paymentModeLabel, paymentReconciliationLabel, paymentReconciliationReason } from "./paymentDisplay";
import {
  adminControlCatalog,
  adminControlPendingKey,
  availableDeletionReviewStatuses,
  availableMerchantCancellationDecisions,
  permitsControlRole,
  readAdminControl,
  runAdminControlAction,
  buildAdminControlRequest,
  hiddenAdminActionFields as hiddenActionFields,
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
  actionOnly?: boolean;
  initialValues?: AdminControlValues;
  deliveryMission?: string;
  requestDeliveryIncidentPhoto?: (missionId: string, photo: DeliveryIncidentPhotoEvidence) => Promise<Blob>;
  controlIds?: readonly string[];
  actionIds?: readonly string[];
  recordId?: string;
  recordValues?: AdminControlValues;
  openRecords?: boolean;
}>();
const emit = defineEmits<{
  changed: [];
  recordOpened: [row: Record<string, unknown>];
  orderCancellationOpened: [operationId: string, orderId: string];
}>();
const scopedServices = computed(() => adminControlCatalog.filter(control =>
  control.group === props.category && (!props.controlIds || props.controlIds.includes(control.id))));
const services = computed(() => scopedServices.value.filter(control => permitsControlRole(control, props.roles)));
const recordScope = computed(() => {
  const entries = Object.entries(props.recordValues ?? {}).sort(([first], [second]) => first.localeCompare(second));
  return entries.length || props.recordId ? `:record:${encodeURIComponent(JSON.stringify([props.recordId, entries]))}` : "";
});
const selectedId = ref(initialTool());
const toolPermissionBlocked = computed(() => scopedServices.value.length > 0 && (
  services.value.length === 0 || scopedServices.value.some(control =>
    control.id === selectedId.value && !permitsControlRole(control, props.roles))));
const selected = computed(() => {
  if (toolPermissionBlocked.value) return undefined;
  if (props.toolLayer && services.value.length > 1 && !selectedId.value) return undefined;
  return services.value.find((item) => item.id === selectedId.value) ?? services.value[0];
});
const scopedRecord = computed(() => Boolean(props.recordId || (recordScope.value && selected.value?.read?.shape === "record")));
const readValues = reactive<AdminControlValues>({});
const actionValues = reactive<AdminControlValues>({});
const records = ref<Record<string, unknown>[]>([]);
const selectedRecord = ref<Record<string, unknown> | null>(null);
const workspacePanel = ref<HTMLElement | null>(null);
const loading = ref(false);
const refreshing = ref(false);
const refreshFailed = ref(false);
const busy = ref(false);
const readErrorMessage = ref<(() => string) | null>(null);
const errorMessage = ref<(() => string) | null>(null);
const noticeMessage = ref<(() => string) | null>(null);
const error = computed(() => errorMessage.value?.() ?? readErrorMessage.value?.() ?? "");
const notice = computed(() => noticeMessage.value?.() ?? "");
const search = ref("");
const isRecordView = computed(() => scopedRecord.value || selected.value?.read?.shape === "record");
const isOrderDetail = computed(() => selected.value?.id === "order-detail");
const showOrderRecord = computed(() => isOrderDetail.value && Boolean(selectedRecord.value));
const cancellationCase = adminControlCatalog.find(item => item.id === "merchant-cancellation-case");
const canReadCancellation = computed(() => Boolean(cancellationCase && permitsControlRole(cancellationCase, props.roles)));
const canDecideCancellation = computed(() => cancellationCase?.actions.some(
  item => item.id === "resolve-cancellation" && permitsControlRole(item, props.roles),
) ?? false);
function openOrderCancellation(operationId: string) {
  if (!selectedRecord.value || !canReadCancellation.value || working.value) return;
  const orderId = readAt(selectedRecord.value, "order.id");
  if (typeof orderId === "string" && orderId) emit("orderCancellationOpened", operationId, orderId);
}
const isNegotiationOverview = computed(() => selected.value?.id === "negotiation-oversight");
const isActivityHistory = computed(() => selected.value?.id === "activity-journal");
const isNotificationInbox = computed(() => selected.value?.id === "notification-inbox");
const isPaymentCheckout = computed(() => selected.value?.id === "payment-checkouts");
const isPaymentUpdate = computed(() => selected.value?.id === "payment-events");
const isPaymentRecord = computed(() => isPaymentCheckout.value || isPaymentUpdate.value);
const isPaymentProvider = computed(() => selected.value?.id === "payment-providers");
const merchantPayouts = new Set(["merchant-payout-queue", "merchant-payouts", "payout-eligibility"]);
const isMerchantPayout = computed(() => merchantPayouts.has(selected.value?.id ?? ""));
const paymentProviderIssues = computed(() => {
  const issues = selectedRecord.value?.configurationIssues;
  if (!isPaymentProvider.value || !Array.isArray(issues)) return [];
  return [...new Set(issues.filter((issue): issue is string => typeof issue === "string").map(enumLabel))];
});

const inboxFiltersOpen = ref(false);
const activityPage = computed(() => Number(readValues.page ?? 0));
const hasOlderActivity = computed(() => activityPage.value < 100000 && records.value.length === Number(readValues.limit ?? 50));
const actionId = ref("");
const deniedActionId = ref("");
const actionForm = ref<HTMLFormElement | null>(null);
const confirmationOpen = ref(false);
const checkingTarget = ref(false);
const working = computed(() => busy.value || confirmationOpen.value || checkingTarget.value);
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
  t("en-US", "fr-FR"), { hour: "2-digit", minute: "2-digit" },
));
let generation = 0;
let readVersion = 0;
let requestedPath: string | undefined;
let loadedPath: string | undefined;
const actions = computed(() =>
  selected.value?.actions.filter(item => item.supported &&
    (!props.actionIds || props.actionIds.includes(item.id) || pending.value?.actionId === item.id)) ?? [],
);
const action = computed(() => actions.value.find((item) => item.id === actionId.value));
const isCatalogCategoryAction = computed(() => selected.value?.group === "catalog" &&
  action.value?.fields.some(field => field.name === "category"));
const permittedActions = computed(() => actions.value.filter(hasActionPermission));
const restrictedActions = computed(() => actions.value.filter(item => !hasActionPermission(item)));
const quickAccessAction = computed(() => {
  if (selected.value?.id !== "user-access-management") return;
  const shortcut = accountAccessShortcut(props.roles, props.actorId, selectedRecord.value);
  return permittedActions.value.find(item => item.id === shortcut && canAct(item));
});
const pickerActions = computed(() => permittedActions.value.filter(item => !isQuickAccessAction(item.id)));
const canChooseAnAction = computed(() => Boolean(quickAccessAction.value || pickerActions.value.some(canAct)));
const showActionForm = computed(() => action.value && hasActionPermission(action.value) && (canAct(action.value) || completed.value));
const canReviewPending = computed(() => Boolean(pending.value && action.value && !loading.value &&
  hasActionPermission(action.value) && (!requiresKnownPermissionTarget(action.value) || selectedRecord.value) &&
  action.value.fields.some(field => ['idempotencyKey', 'eventId'].includes(field.name))));
const accessNotice = computed(() => selected.value?.id === 'user-access-management' && selectedRecord.value
  ? accountAccessNotice(props.roles, props.actorId, selectedRecord.value) : undefined);
const permissionNotice = computed(() => {
  if (accessNotice.value?.permission) return t(...accessNotice.value.message);
  if (!restrictedActions.value.length) return '';
  switch (selected.value?.id) {
    case 'merchant-memberships':
      return t('Only staff managers and Owners can change the merchant team.', 'Seuls les responsables du personnel et les propriétaires peuvent modifier l’équipe du commerçant.');
    case 'relay-site-detail':
    case 'relay-site-management':
      return t('Only staff managers and Owners can change the relay operator.', 'Seuls les responsables du personnel et les propriétaires peuvent modifier l’opérateur du point relais.');
    case 'courier-detail':
      return t('Only staff managers and Owners can change a rider’s employment type.', 'Seuls les responsables du personnel et les propriétaires peuvent modifier le statut professionnel d’un livreur.');
    case 'account-deletion-case':
      return selectedRecord.value?.userId === props.actorId && isOwner(props.roles)
        ? t('Another Owner must decide your own deletion request.', 'Un autre propriétaire doit statuer sur votre demande de suppression.')
        : t('Only an Owner can decide account deletion requests.', 'Seul un propriétaire peut statuer sur les demandes de suppression de compte.');
    default:
      return t('Your account does not have permission to make these changes.', 'Votre compte ne dispose pas des autorisations nécessaires pour effectuer ces modifications.');
  }
});
const reasonSuggestions = computed(() => adminReasonSuggestions(selected.value?.id, action.value?.id));
const needsActionReason = computed(() => reasonSuggestions.value.length > 0 && !String(actionValues.reason ?? '').trim());
const readFields = computed(() => props.recordId ? [] : selected.value?.read?.fields?.filter((field) => !boundField(field.name)) ?? []);
const orderLookup = computed(() => isOrderDetail.value ? readFields.value.find(field => field.name === "orderId") : undefined);
function submitOrderLookup(orderId: string) {
  if (!orderId || loading.value || working.value) return;
  readValues.orderId = orderId;
  void refresh();
}
const negotiationMerchantId = useId();
const negotiationLimitId = useId();
const negotiationMerchantInput = ref<InstanceType<typeof AdminReferenceInput> | null>(null);
const negotiationLookup = computed(() => {
  if (!isNegotiationOverview.value) return;
  const merchant = readFields.value.find(field => field.name === "merchantId");
  const limit = readFields.value.find(field => field.name === "limit");
  if (merchant && limit) return { merchant, limit };
});
const negotiationReferencePending = computed(() => negotiationMerchantInput.value?.referenceReady === false);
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
    const activity = records.value.filter(readValues.accountOnly ? isAccountToolActivity : isOperationalActivity);
    return query
      ? activity.filter((row) => selected.value?.read?.columns.some(
        (column) => activityCell(row, column).toLowerCase().includes(query),
      ))
      : activity;
  }
  if (!query) return records.value;
  return records.value.filter(row =>
    selected.value?.read?.columns.some(column => columnValue(row, column).toLowerCase().includes(query)) ||
    (isNotificationInbox.value && format(notificationValue(row, 'body')).toLowerCase().includes(query)) ||
    (isPaymentRecord.value && [row.paymentReference, row.providerReference, row.eventId]
      .some(reference => optionalText(reference)?.toLowerCase() === query)) ||
    referenceText(row, 'id', '').toLowerCase() === query,
  );
});

function applyActivitySearch(filters: AdminControlValues, query: string) {
  if (!isActivityHistory.value || loading.value || busy.value) return;
  reset(readValues, selected.value?.read?.fields);
  Object.assign(readValues, filters, { page: 0 }, props.recordValues);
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
function rowKey(value: unknown): string {
  return typeof value === "number" || typeof value === "string" ? String(value) : "";
}
function controlCopy(value: string): string {
  return translateAdminControlCopy(value, adminLanguage.value);
}
function activityCell(row: Record<string, unknown>, column: AdminControlColumn): string {
  if (column.key === 'action') return activityActionLabel(row.action, adminLanguage.value);
  if (column.key === 'phase') return activityResultLabel(row.phase, adminLanguage.value, row.action);
  if (column.key === 'actorUserId') return activityActorLabel(row, adminLanguage.value);
  return format(row[column.key], column.key, column.format);
}
function enumLabel(value: string): string {
  return formatAdminCode(value, adminLanguage.value);
}
const enumFields = new Set([
  "action", "actorType", "aggregateType", "afterStatus", "approvalStatus", "beforeStatus", "category",
  "channel", "configuredReadiness", "decision", "destinationType", "eventType", "fulfillmentPriority",
  "holder", "inspectionDecision", "integrationStatus", "kind", "mode", "offerType", "orderStatus",
  "outcome", "paymentProvider", "paymentStatus", "previousStatus", "profile", "provider", "providerStatus", "readiness", "reasonCode",
  "reconciliationStatus", "refundDeadlineState", "refundInstructionState", "refundProviderStatus", "refundResponsibility", "resolution",
  "reviewStatus", "role", "roleCode", "roles", "route", "serviceLevel", "severity", "snapshotState",
  "sourceType", "state", "status", "targetRole", "transferStatus", "vehicleType", "walletProvider", "workforceType",
]);
const timestampFields = new Set(["effectiveFrom", "payoutDueBy", "pausedUntil"]);
function format(value: unknown, path = "", kind?: string): string {
  if (value === null || value === undefined || value === "") return "—";
  const key = path.split(".").at(-1) ?? "";
  if (Array.isArray(value) && kind === "count") value = value.length;
  if (typeof value === "number") {
    const locale = t("en-US", "fr-FR");
    if (kind === "money" || key.endsWith("Cfa")) return formatPaymentCfa(value, adminLanguage.value);
    if (kind === "count") return value.toLocaleString(locale);
    if (key.endsWith("Bps") || key.endsWith("Percent")) {
      const rate = key.endsWith("Bps") ? value / 10_000 : value / 100;
      return rate.toLocaleString(locale, { style: "percent", maximumFractionDigits: 2 });
    }
  }
  if (typeof value === "string") {
    if ((kind === "date" || key.endsWith("At") || timestampFields.has(key)) && Number.isFinite(Date.parse(value))) return formatAdminDateTime(value);
    if (isPaymentUpdate.value && key === "reconciliationStatus") return paymentReconciliationLabel(value, adminLanguage.value);
    if (isPaymentUpdate.value && key === "reconciliationReason") return paymentReconciliationReason(value, adminLanguage.value);
    if (isPaymentCheckout.value && key === "status" && value === "COMPLETED") return t("Session complete", "Session terminée");
    if (key === "status" && value === "ACCEPTED" && (isNegotiationOverview.value || selected.value?.id === "negotiation-detail"))
      return t("Price agreed", "Prix convenu");
    if (key === "offerType" && selected.value?.id === "negotiation-detail") {
      if (value === "ACCEPT") return t("Offer accepted", "Offre acceptée");
      if (value === "REJECT") return t("Offer declined", "Offre refusée");
    }
    if (isMerchantPayout.value && key === "status" && value === "Paid") return t("Recorded as paid", "Enregistré comme payé");
    if (kind === "code" || kind === "role-list" || enumFields.has(key)) return enumLabel(value);
    return value === "Reference unavailable" ? t("Reference unavailable", "Référence indisponible") : value;
  }
  if (typeof value === "boolean") return value ? t("Yes", "Oui") : t("No", "Non");
  if (Array.isArray(value)) {
    if (value.every(item => item === null || typeof item !== "object"))
      return value.map(item => format(item, key)).join(", ") || "—";
    return `${value.length} ${value.length === 1 ? t("record", "dossier") : t("records", "dossiers")}`;
  }
  return typeof value === "object" ? t("See details", "Voir le détail") : String(value);
}
function priceChange(value: unknown): string | undefined {
  if (typeof value !== "string") return;
  const prices = /^minimum=(\d+);extraKm=(\d+);includedKm=(\d+)$/.exec(value);
  if (!prices) return;
  return [
    `${t("Minimum", "Minimum")} ${format(Number(prices[1]), "minimumDeliveryFeeCfa")}`,
    `${t("Additional kilometre", "Kilomètre supplémentaire")} ${format(Number(prices[2]), "extraKmFeeCfa")}`,
    `${t("Included distance", "Distance incluse")} ${Number(prices[3])} km`,
  ].join(" · ");
}
function optionalText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function checkoutReference(row: Record<string, unknown>): string {
  const reference = referenceText(row, "checkoutId", "");
  return reference === "—" ? "" : reference;
}

function paymentRecordAmount(row: Record<string, unknown>): string {
  return typeof row.amountCfa === "number" && Number.isFinite(row.amountCfa)
    ? formatPaymentCfa(row.amountCfa, adminLanguage.value, optionalText(row.currency))
    : "—";
}

function operationalObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function meaningful(value: string) {
  return Boolean(value && !["—", t("Reference unavailable", "Référence indisponible"),
    t("See details", "Voir le détail")].includes(value));
}

function knownCode(value: string) {
  const rendered = enumLabel(value.replace(/^ROLE_/, ""));
  return rendered === t("Not listed", "Non répertorié") ? undefined : rendered;
}

function historyValue(row: Record<string, unknown>, key: string, value: unknown): string | undefined {
  const reference = referenceDisplayValue(row, key);
  if (typeof reference === "string" && meaningful(reference)) return reference;
  const text = optionalText(value);
  if (!text) return;
  const accessState = /^(true|false):([A-Z_]+)$/.exec(text);
  if (accessState?.[2]) return accessState[1] === "true"
    ? knownCode(accessState[2]) : t("Sign-in disabled", "Connexion désactivée");
  const membership = /^merchant=[^;]+;role=([A-Z_]+);active=(true|false)$/.exec(text);
  if (membership?.[1]) return [knownCode(membership[1]), membership[2] === "true"
    ? t("Active", "Actif") : t("Inactive", "Inactif")].filter(Boolean).join(" · ");
  if (/^(on|off|true|false)$/i.test(text)) return /^(true|on)$/i.test(text) ? t("Enabled", "Activé") : t("Disabled", "Désactivé");
  const values = text.split(",").map(token => knownCode(token.trim()));
  return values.every(Boolean) ? values.join(", ") : undefined;
}

function operationalValue(row: Record<string, unknown>, path: string, kind?: RecordFormat | "boolean") {
  const original = readAt(row, path);
  if (path === "paymentMode") return paymentModeLabel(paymentMode(row.paymentReference), adminLanguage.value);
  if (kind === "notification-body" || kind === "notification-title") {
    return optionalText(notificationValue(row, kind === "notification-body" ? "body" : "title"));
  }
  if (kind === "history-value") return historyValue(row, path, original);
  if (kind === "pricing") return priceChange(original);
  if (kind === "date" && (typeof original !== "string" || !Number.isFinite(Date.parse(original)))) return;
  if (kind === "role-list") {
    const values = Array.isArray(original) ? original : [];
    return values.map(value => typeof value === "string" && knownCode(value)).filter(Boolean).join(", ");
  }
  const value = referenceDisplayValue(row, path);
  if (value === undefined || operationalObject(value) ||
    Array.isArray(value) && kind !== "count" && (!value.length || value.some(operationalObject))) return;
  return isPaymentRecord.value && path === "amountCfa" ? paymentRecordAmount(row) : format(value, path, kind);
}

function displaySections(row: unknown, definitions: readonly RecordSection[]): DisplaySection[] {
  if (!operationalObject(row)) return [];
  return definitions.flatMap(section => {
    const source = section.path ? readAt(row, section.path) : row;
    const records = Array.isArray(source) ? source : [source];
    const rows = records.filter(operationalObject).map(record => section.fields.flatMap<DisplayFact>(([key, en, fr, kind, copyLabel]) => {
      const value = operationalValue(record, key, kind);
      if (!value || !meaningful(value)) return [];
      const at = kind === "date" ? optionalText(readAt(record, key)) : undefined;
      return [{ key, label: t(en, fr), value, at, copyLabel: copyLabel && t(...copyLabel) }];
    })).filter(facts => facts.length > 0);
    return rows.length ? [{ title: t(...section.title), rows, timeline: section.timeline, collapsed: section.collapsed }] : [];
  });
}

const operatorDetails = computed(() => {
  const control = selected.value;
  const row = selectedRecord.value;
  if (!control || !row || isActivityHistory.value || isOrderDetail.value || props.deliveryMission) return [];
  const curated = adminRecordDetails[control.id];
  if (curated) return displaySections(row, curated);
  if (!isRecordView.value) return [];
  const facts = (control.read?.columns ?? []).flatMap<DisplayFact>(column => {
    const value = operationalValue(row, column.key, column.format);
    if (!value || !meaningful(value)) return [];
    return [{ key: column.key, label: controlCopy(column.label), value }];
  });
  return facts.length ? [{ title: t("Summary", "Résumé"), rows: [facts] }] : [];
});

const operatorActionResult = computed(() => displaySections(result.value,
  actionResultDetails[`${selected.value?.id}:${action.value?.id}`] ?? []));
function notificationValue(row: Record<string, unknown>, field: 'title' | 'body'): unknown {
  return formatAdminNotification(row, field, adminLanguage.value);
}
const selectedMessageTitle = computed(() =>
  selectedRecord.value && notificationValue(selectedRecord.value, 'title')
    ? String(notificationValue(selectedRecord.value, 'title'))
    : t('Selected message', 'Message sélectionné'),
);
function columnValue(row: Record<string, unknown>, column: AdminControlColumn) {
  if (column.key === "customerFacingStatus") return orderStatusMessage(row.customerFacingStatus, row.orderStatus) || "—";
  if (selected.value?.id === "business-parameters" && column.key === "label")
    return controlCopy(String(row.label ?? ""));
  if (isNotificationInbox.value && column.key === "title")
    return format(notificationValue(row, 'title'));
  if (isPaymentRecord.value && column.key === "paymentMode")
    return paymentModeLabel(paymentMode(row.paymentReference), adminLanguage.value) || "—";
  if (isPaymentRecord.value && column.key === "amountCfa")
    return paymentRecordAmount(row);
  if (column.key === "beforeValue" || column.key === "afterValue") {
    return historyValue(row, column.key, readAt(row, column.key)) ?? "—";
  }
  return format(referenceDisplayValue(row, column.key), column.key, column.format);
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
  if (currentAction?.id !== 'grant-role' && currentAction?.id !== 'revoke-role') {
    return (field.options ?? []).filter(role => availableRoles.includes(role));
  }
  const targetRoles = selectedRecord.value && readAt(selectedRecord.value, 'user.roles');
  if (!Array.isArray(targetRoles)) return [];
  if (currentAction.id === 'grant-role') {
    return (field.options ?? []).filter(role => availableRoles.includes(role) && !targetRoles.includes(role));
  }
  if (targetRoles.length < 2) return [];
  return (field.options ?? []).filter(role => targetRoles.includes(role) &&
    (availableRoles.includes(role) || (role === 'SUPPORT_AGENT' && isOwner(props.roles))));
}
const incidentHolders: Record<string, string> = {
  MERCHANT: 'Merchant at pickup', RIDER: 'Assigned rider', SEQUO: 'SEQUO', RELAY: 'Relay', UNKNOWN: 'Unconfirmed',
};
const roadsideIncidentReasons: Record<string, string> = {
  FLAT_TIRE: 'Flat tire', COLLISION: 'Collision', MECHANICAL_BREAKDOWN: 'Mechanical breakdown',
  POLICE_STOP: 'Police stop', ROAD_BLOCKED_WEATHER: 'Road blocked by weather', PACKAGE_LOST: 'Parcel lost',
};
const incidentReasons: Record<string, string> = {
  ...roadsideIncidentReasons,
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
  const reasonCode = String(readAt(mission, 'incident.reasonCode') ?? '');
  const note = readAt(mission, 'incident.note') ?? mission.problemMetadata;
  const canViewSensitiveDetails = selected.value?.id === 'delivery-mission-detail' && hasAdminAccess(props.roles);
  const photo = canViewSensitiveDetails ? deliveryIncidentPhotoEvidence(readAt(mission, 'incident.photoEvidence')) : undefined;
  const location = canViewSensitiveDetails ? deliveryIncidentLocation(readAt(mission, 'incident.location')) : null;
  const transferRequested = readAt(mission, 'incident.requestParcelTransfer') === true;
  const parcelLost = reasonCode === 'PACKAGE_LOST';
  const holderLabel = Object.hasOwn(incidentHolders, holder) ? incidentHolders[holder] : undefined;
  const reasonLabel = Object.hasOwn(incidentReasons, reasonCode) ? incidentReasons[reasonCode] : undefined;
  const roadsideInstruction = parcelLost
    ? 'Contact the assigned rider to verify the loss and coordinate recovery with operations.'
    : transferRequested && holder === 'RIDER'
      ? 'Contact the assigned rider to coordinate where the parcel should be handed over.'
      : undefined;
  const recoveryInstruction = canResolveBeforePickup
    ? 'Confirm pickup readiness, then resolve or requeue this mission.'
    : next === 'KEEP_PARCEL_AND_CONTACT_OPERATIONS' && holder === 'RIDER'
      ? hasIncidentRelayPath(mission)
        ? 'The rider keeps the parcel. Coordinate next instructions with operations or approve an eligible relay reroute.'
        : 'The rider keeps the parcel while operations confirms where to hand it over.'
      : 'Confirm the parcel holder with operations before taking a recovery action.';
  return {
    missionId: typeof mission.id === 'string' ? mission.id : '',
    photo,
    location,
    holder,
    transferRequested,
    parcelLost,
    roadside: Object.hasOwn(roadsideIncidentReasons, reasonCode),
    canResolveBeforePickup,
    holderLabel: holderLabel ?? 'Unconfirmed',
    reason: reasonLabel ?? 'Field problem reported',
    note: typeof note === 'string' ? note.trim() : '',
    instruction: roadsideInstruction ?? recoveryInstruction,
  };
});
function hasActionPermission(item: AdminControlAction): boolean {
  if (deniedActionId.value === item.id || !permitsControlRole(item, props.roles)) return false;
  const record = selectedRecord.value;
  if (!record) return true;
  if (item.id === 'review-deletion') return record.userId !== props.actorId;
  if (!item.path.startsWith('/api/admin/web/users/')) return true;
  const editsSignIn = item.path.endsWith('/access');
  if (editsSignIn && record.canChangeAccess === false && ['ACTIVE', 'LOCKED', 'SUSPENDED'].includes(String(readAt(record, 'user.status')))) return false;
  return canManageAccount(props.roles, props.actorId, record.user, editsSignIn);
}
function requiresKnownPermissionTarget(item: AdminControlAction): boolean {
  return item.id === 'review-deletion' || item.path.startsWith('/api/admin/web/users/');
}
function canAct(item: AdminControlAction): boolean {
  if (!item.supported || !hasActionPermission(item)) return false;
  if (scopedRecord.value && selected.value?.read && !selectedRecord.value) return false;
  if (props.deliveryMission && selectedRecord.value?.id !== props.deliveryMission) return false;
  if (selectedIncident.value && ['assign', 'reassign', 'assign-policy', 'offer'].includes(item.id)) return false;
  if (item.id === 'resolve-problem' || (item.id === 'cancel' && selectedIncident.value)) {
    return selectedRecord.value?.status === 'PROBLEM_REPORTED' && selectedIncident.value?.canResolveBeforePickup === true;
  }
  if (item.id === 'relay-reroute') {
    return selectedIncident.value?.holder === 'RIDER' && !selectedIncident.value.parcelLost && hasIncidentRelayPath(selectedRecord.value);
  }
  if (item.id === 'review-deletion') return availableDeletionReviewStatuses(selectedRecord.value?.status).length > 0;
  if (item.id === 'resolve-cancellation') return availableMerchantCancellationDecisions(selectedRecord.value).length > 0;
  if (selected.value?.id === 'relay-site-detail' || item.id === 'set-membership') return Boolean(selectedRecord.value);
  if (item.path.startsWith('/api/admin/web/users/')) {
    if (item.path.endsWith('/access')) return canChangeAccountAccess(props.roles, props.actorId, selectedRecord.value);
    const roleField = item.fields.find(field => field.name === 'roleCode');
    return Boolean(roleField && canChangeAccountRoles(props.roles, props.actorId, selectedRecord.value) &&
      fieldOptions(roleField, item).length);
  }
  return true;
}
function boundField(name: string) {
  return Object.hasOwn(props.recordValues ?? {}, name);
}
function matchesScope(values: AdminControlValues) {
  return Object.entries(props.recordValues ?? {}).every(([field, value]) => values[field] === value);
}
function verifyActionTarget(values: AdminControlValues) {
  if (!matchesScope(values)) throw new AdminDisplayError("The reviewed action targets a different record.", "L’action examinée concerne un autre dossier.");
  if (selected.value?.id !== 'user-access-management' || !selectedRecord.value) return;
  const expectedUserId = readAt(selectedRecord.value, 'user.id');
  if (values.userId !== expectedUserId || readValues.userId !== expectedUserId) {
    throw new AdminDisplayError("Reload this account before continuing.", "Actualisez ce compte avant de poursuivre.");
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
  return props.recordId ? rows.filter((row) => rowKey(readAt(row, rowId)) === props.recordId) : rows;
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
  if (checkingTarget.value) return;
  if (selectedRecord.value !== row && !pending.value) deniedActionId.value = '';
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
    errorMessage.value = () => t("Review the pending action before starting another one.", "Examinez l’action en attente avant d’en commencer une autre.");
    return;
  }
  actionId.value = permittedActions.value.some(item => item.id === id && canAct(item)) ? id : '';
  confirmationOpen.value = false;
  result.value = null;
  noticeMessage.value = null;
  errorMessage.value = null;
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
const nextOverdueDeadline = ref<string>();
function clearReadSnapshot() {
  nextOverdueDeadline.value = undefined;
  records.value = [];
  selectedRecord.value = null;
  loadedProductId.value = "";
  loadedMerchantId.value = "";
  lastReadAt.value = undefined;
  refreshFailed.value = false;
  loadedPath = undefined;
}
function refresh() {
  return refreshRecords(false);
}
function refreshQuietly(controlIds?: readonly string[]) {
  if (controlIds && !controlIds.includes(selected.value?.id ?? "")) return;
  return refreshRecords(true);
}
async function refreshRecords(automatic: boolean) {
  const service = selected.value;
  if (props.actionOnly || !service?.supported || !service.read || working.value || negotiationReferencePending.value)
    return;
  const parameters = structuredClone({ ...readValues });
  let path: string;
  try {
    path = buildAdminControlRequest(service.id, null, parameters).path;
  } catch (failure) {
    if (!automatic) readErrorMessage.value = () => displayAdminError(failure, t("Choose a record to continue.", "Sélectionnez un dossier pour continuer."));
    return;
  }
  if (automatic && path !== requestedPath) return;
  if ((loading.value || refreshing.value) && path === requestedPath) return;

  const quiet = path === loadedPath;
  const requestGeneration = generation;
  const requestVersion = ++readVersion;
  const requestIsCurrent = () => requestGeneration === generation && requestVersion === readVersion;
  const filtersAreCurrent = () => JSON.stringify(parameters) === JSON.stringify({ ...readValues });
  requestedPath = path;
  loading.value = !quiet;
  refreshing.value = quiet;
  readErrorMessage.value = null;
  if (!quiet) {
    clearReadSnapshot();
    errorMessage.value = null;
  }
  try {
    const response = await readAdminControl(
      service.id,
      parameters,
      props.request,
    );
    if (!requestIsCurrent() || !filtersAreCurrent() || working.value) return;
    const focused = document.activeElement;
    records.value = scopedRows(response.rows, service.read.rowId);
    if (service.id === 'relay-overdue') {
      const metadata = response.data as { nextDeadlineAt?: unknown; evaluatedAt?: unknown } | null;
      nextOverdueDeadline.value = localDeadline(metadata?.nextDeadlineAt, metadata?.evaluatedAt);
    }
    const previous = selectedRecord.value;
    const oldId = previous && rowKey(readAt(previous, service.read.rowId));
    const sameRecord = records.value.find(
      (row) => rowKey(readAt(row, service.read!.rowId)) === oldId,
    );
    const singleRecord = service.read.shape === "record" || !!props.recordId;
    selectedRecord.value = sameRecord ?? (singleRecord ? records.value[0] ?? null : quiet ? previous : null);
    if (!quiet && !sameRecord && !pending.value && action.value && singleRecord) {
      reset(actionValues, action.value.fields, selectedRecord.value);
    }
    refreshFailed.value = false;
    loadedPath = path;
    lastReadAt.value = Date.now();
    loadedProductId.value =
      typeof parameters.productId === "string" ? parameters.productId : "";
    loadedMerchantId.value =
      typeof parameters.merchantId === "string" ? parameters.merchantId : "";
    if (!pending.value) uncertain.value = false;
    if (quiet && focused instanceof HTMLElement && workspacePanel.value?.contains(focused)) {
      void nextTick(() => {
        if (requestIsCurrent() && focused.isConnected && focused.getClientRects().length && document.activeElement === document.body)
          focused.focus({ preventScroll: true });
      });
    }
  } catch (failure) {
    if (!requestIsCurrent() || !filtersAreCurrent()) return;
    const accessDenied = failure instanceof AdminRequestError && (failure.status === 401 || failure.status === 403);
    if (quiet && !accessDenied) {
      refreshFailed.value = true;
      return;
    }
    clearReadSnapshot();
    readErrorMessage.value = () => displayAdminError(failure, t("Could not load these records. Try again.", "Impossible de charger ces dossiers. Réessayez."));
  } finally {
    if (requestIsCurrent()) {
      loading.value = false;
      refreshing.value = false;
    }
  }
}
async function checkMerchantTeamTarget(values: AdminControlValues) {
  if (values.userId === props.actorId) {
    throw new AdminDisplayError('Another authorized administrator must change your own merchant access.', 'Un autre administrateur autorisé doit modifier votre accès commerçant.');
  }
  const { rows } = await readAdminControl('user-access-management', { userId: values.userId }, props.request);
  const user = rows[0]?.user;
  if (!operationalObject(user) || !canManageAccount(props.roles, props.actorId, user)) {
    throw new AdminDisplayError('You do not have permission to change merchant access for this account.', 'Vous ne disposez pas des autorisations nécessaires pour modifier l’accès commerçant de ce compte.');
  }
  if (readAt(user, 'active') !== true || readAt(user, 'status') !== 'ACTIVE') {
    throw new AdminDisplayError('Choose an active account for the merchant team.', 'Choisissez un compte actif pour l’équipe du commerçant.');
  }
  const roles = readAt(user, 'roles');
  if (!Array.isArray(roles) || !roles.includes(values.roleCode)) {
    throw new AdminDisplayError('This account needs the matching merchant role before it can join the team.', 'Le compte doit avoir le rôle commerçant correspondant avant de rejoindre l’équipe.');
  }
}
async function prepareAction() {
  const current = action.value;
  if (
    !selected.value ||
    !current ||
    !canAct(current) ||
    working.value ||
    uncertain.value
  )
    return;
  const requestGeneration = generation;
  try {
    const values = structuredClone({ ...readValues, ...actionValues, ...props.recordValues });
    verifyActionTarget(values);
    if (current.id === 'resolve-cancellation' && !availableMerchantCancellationDecisions(selectedRecord.value).includes(String(values.decision))) {
      throw new AdminDisplayError("Choose a decision offered by the current cancellation case.", "Choisissez une décision proposée dans ce dossier d’annulation.");
    }
    buildAdminControlRequest(selected.value.id, current.id, values);
    if (current.id === 'set-membership') {
      checkingTarget.value = true;
      await checkMerchantTeamTarget(values);
      if (requestGeneration !== generation || current !== action.value || !canAct(current)) return;
    }
    reviewedValues.value = values;
    errorMessage.value = null;
    confirmationOpen.value = true;
  } catch (failure) {
    if (requestGeneration !== generation) return;
    const needsRecord = current.fields.some((field) =>
      ["expectedUpdatedAt", "expectedRevision"].includes(field.name) && !actionValues[field.name],
    );
    errorMessage.value = needsRecord
        ? () => t("Select the current record above before reviewing this action.", "Sélectionnez le dossier actuel ci-dessus avant d’examiner l’action.")
        : () => displayAdminError(failure, t("Check the highlighted details.", "Vérifiez les informations signalées."));
  } finally {
    if (requestGeneration === generation) checkingTarget.value = false;
  }
}
function storageKey(controlId = selected.value?.id, record = recordScope.value) {
  const missionScope = props.deliveryMission ? `:${props.deliveryMission}` : "";
  return adminControlPendingKey(props.actorId, controlId ?? "") + missionScope + record;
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
      t("Have you checked the latest record? Closing this review will keep the current result.", "Avez-vous vérifié le dossier ? Clore cet examen conserve le résultat actuel."),
    )
  )
    return;
  clearPending();
  uncertain.value = false;
  completed.value = false;
  chooseAction(actionId.value);
}
function reviewRetry() {
  if (!pending.value || !canReviewPending.value || busy.value) return;
  reviewedValues.value = structuredClone({ ...pending.value.values });
  confirmationOpen.value = true;
}
async function confirmAction() {
  if (
    !selected.value ||
    !action.value ||
    busy.value ||
    !(pending.value ? canReviewPending.value : canAct(action.value)) ||
    (!pending.value && !reviewedValues.value)
  )
    return;
  const requestGeneration = generation;
  const retryingPending = Boolean(pending.value);
  if (refreshing.value) {
    readVersion++;
    refreshing.value = false;
  }
  busy.value = true;
  confirmationOpen.value = false;
  errorMessage.value = null;
  noticeMessage.value = null;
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
      noticeMessage.value = () => response.readbackError ?? "";
      uncertain.value = true;
    } else {
      clearPending();
      uncertain.value = false;
      completed.value = true;
      noticeMessage.value = response.readback
        ? () => t("Action confirmed. This record is up to date.", "Action confirmée. Le dossier est à jour.")
        : () => t("Action received.", "Action reçue.");
      if (response.readback?.controlId === selected.value.id) {
        records.value = scopedRows(response.readback.rows, selected.value.read!.rowId);
        const id =
          selectedRecord.value &&
          selected.value.read &&
          rowKey(readAt(selectedRecord.value, selected.value.read.rowId));
        if (id && selected.value.read)
          selectedRecord.value =
            records.value.find(
              (row) => rowKey(readAt(row, selected.value!.read!.rowId)) === id,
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
    if (failure instanceof AdminRequestError && failure.status === 403) {
      deniedActionId.value = action.value.id;
      if (!retryingPending) clearPending();
      uncertain.value = retryingPending;
      errorMessage.value = () => displayAdminError(failure, t('Your account does not have access to this action.', 'Votre compte ne permet pas cette action.'));
      return;
    }
    uncertain.value = true;
    errorMessage.value = () => `${displayAdminError(failure, t("The request was not confirmed.", "La demande n’a pas été confirmée."))} ${t("Refresh and check the record before retrying.", "Actualisez et vérifiez le dossier avant de réessayer.")}`;
  } finally {
    if (requestGeneration === generation) busy.value = false;
  }
}
function activateService(service?: AdminControlDescriptor) {
  generation++;
  loading.value = false;
  refreshing.value = false;
  busy.value = false;
  checkingTarget.value = false;
  clearReadSnapshot();
  requestedPath = undefined;
  search.value = "";
  readErrorMessage.value = null;
  errorMessage.value = null;
  noticeMessage.value = null;
  result.value = null;
  actionId.value = "";
  deniedActionId.value = "";
  uncertain.value = false;
  confirmationOpen.value = false;
  completed.value = false;
  pending.value = null;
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
        noticeMessage.value = () => t("Check the record before you retry the previous action.", "Vérifiez le dossier avant de relancer l’action précédente.");
      }
    } catch {
      errorMessage.value = () => t("Could not verify the previous action. Check the record before trying again.", "Impossible de vérifier l’action précédente. Consultez le dossier avant de réessayer.");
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
watch(() => action.value && (pending.value ? canReviewPending.value : canAct(action.value)), allowed => {
  if (!allowed) confirmationOpen.value = false;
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
  const service = scopedServices.value.find(item => item.id === controlId);
  if (!service || working.value) return;
  selectedId.value = controlId;
  if (!permitsControlRole(service, props.roles)) return;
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
    void refreshQuietly();
  },
);
onBeforeUnmount(() => {
  generation++;
});
const activeControlId = computed(() => selected.value?.id ?? "");
const visibleDeadlineFields: Readonly<Record<string, readonly string[]>> = {
  'courier-availability': ['pausedUntil'],
  'courier-detail': ['availability.pausedUntil'],
  'negotiation-detail': ['expiresAt'],
  'negotiation-oversight': ['expiresAt'],
  'relay-parcels': ['custody.reviewDueAt', 'custody.feeStartsAt'],
  'relay-parcel-detail': ['custody.reviewDueAt', 'custody.feeStartsAt'],
  'relay-overdue': ['custody.reviewDueAt', 'custody.feeStartsAt'],
}
useVisibleDeadline(
  () => {
    const fields = visibleDeadlineFields[activeControlId.value] ?? [];
    const deadlines = records.value.flatMap(row => fields.map(field => readAt(row, field)));
    return activeControlId.value === 'relay-overdue' ? [...deadlines, nextOverdueDeadline.value] : deadlines;
  },
  () => { void refreshQuietly(); },
  () => Boolean(workspacePanel.value?.getClientRects().length && !working.value),
);

defineExpose({ refresh, refreshQuietly, openControl, working, activeControlId });
</script>

<template>
  <section
    v-if="services.length || toolPermissionBlocked || $slots['order-navigation']"
    class="operations-controls"
    :aria-label="t('Service controls', 'Commandes opérationnelles')"
  >
    <AdminPermissionNotice v-if="toolPermissionBlocked">
      {{ t('Your role does not have access to this tool.', 'Votre rôle ne permet pas l’accès à cet outil.') }}
    </AdminPermissionNotice>
    <div v-if="services.length && !toolLayer && !deliveryMission" class="section-caption">
      <div>
        <span class="eyebrow">{{ t('Manage this service', 'Gérer ce service') }}</span>
        <h2>{{ t('Operational controls', 'Gestion opérationnelle') }}</h2>
      </div>
      <span class="subtle"
        >{{ services.length }}
        {{ services.length === 1 ? t('workspace', 'espace de gestion') : t('workspaces', 'espaces de gestion') }}</span
      >
    </div>
    <div v-if="$slots['order-navigation'] || (toolLayer && !deliveryMission && services.length > 1)"
      :class="{ 'order-workspace-navigation': $slots['order-navigation'] }">
      <slot name="order-navigation" />
      <label v-if="toolLayer && !deliveryMission && services.length > 1" class="workspace-tool-picker"
        :class="{ 'workspace-tool-picker--orders': category === 'orders' }">
        <span>{{ category === 'orders' ? t('Order tools', 'Outils de commande') : t('Choose a tool', 'Choisir un outil') }}</span>
        <select :value="selected?.id ?? ''" :disabled="working"
          @change="selectedId = ($event.target as HTMLSelectElement).value">
          <option value="" disabled>{{ t('Select a tool…', 'Sélectionner un outil…') }}</option>
          <option v-for="service in services" :key="service.id" :value="service.id">
            {{ controlCopy(service.label) }}{{ service.supported ? '' : t(' · unavailable', ' · indisponible') }}
          </option>
        </select>
      </label>
    </div>
    <div
      v-else-if="services.length && !toolLayer && !deliveryMission"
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
    <article v-if="selected" ref="workspacePanel" class="control-workspace" :class="showOrderRecord ? 'order-control-workspace' : 'panel'">
      <div v-if="!actionOnly && !showOrderRecord" class="panel-heading">
        <div>
          <h3>
            <CopyableReference v-if="deliveryMission && selectedRecord" plain :reference="referenceText(selectedRecord, 'id', '')"
              :label="t('Copy delivery reference', 'Copier la référence de la livraison')">
              <template #empty>{{ referenceText(selectedRecord) }}</template>
            </CopyableReference>
            <template v-else>{{ controlCopy(selected.label) }}</template>
          </h3>
          <p v-if="!deliveryMission">{{ controlCopy(selected.description) }}</p>
        </div>
        <div v-if="lastReadTime || ((deliveryMission || isRecordView) && !orderLookup)" class="record-refresh">
          <span v-if="refreshFailed" class="subtle control-refresh-status" role="status">
            {{ t("Refresh failed. Showing last loaded data.", "Échec de l’actualisation. Affichage des dernières données chargées.") }}
          </span>
          <span v-else-if="lastReadTime" class="subtle">{{ t("Updated", "Mis à jour à") }} {{ lastReadTime }}</span>
          <button v-if="(deliveryMission || isRecordView) && !orderLookup" class="icon-button secondary" type="button" :disabled="loading || busy"
            :aria-label="deliveryMission ? t('Refresh delivery details', 'Actualiser le détail de la livraison')
              : isOrderDetail ? t('Refresh order details', 'Actualiser le détail de la commande')
              : t('Refresh service records', 'Actualiser les dossiers')" @click="refresh">
            <AdminIcon name="refresh" :size="17" :class="{ spinning: loading }" />
          </button>
        </div>
      </div>
      <div v-if="!selected.supported" class="empty-state compact-empty">
        <AdminIcon name="lock" :size="28" />
        <h3>{{ t('Not available yet', 'Bientôt disponible') }}</h3>
        <p>
          {{
            selected.reason ? controlCopy(selected.reason) : t("This tool is currently unavailable.", "Cet outil est actuellement indisponible.")
          }}
        </p>
      </div>
      <template v-else>
        <AdminOrderLookup v-if="orderLookup && !showOrderRecord" :field="orderLookup" :request="request"
          :disabled="loading || working" @submit="submitOrderLookup" />
        <form v-else-if="negotiationLookup && !actionOnly" class="control-filter-grid negotiation-lookup" @submit.prevent="refresh">
          <label :for="negotiationMerchantId" class="negotiation-merchant-label">
            {{ t('Merchant reference (optional)', 'Référence du commerçant (facultative)') }}
          </label>
          <label :for="negotiationLimitId" class="negotiation-limit-label">{{ t('Show up to', 'Afficher au maximum') }}</label>
          <AdminReferenceInput
            ref="negotiationMerchantInput"
            v-model="readValues.merchantId"
            class="negotiation-merchant-input"
            :input-id="negotiationMerchantId"
            :field="negotiationLookup.merchant"
            :request="request"
          />
          <input
            :id="negotiationLimitId"
            v-model="readValues.limit"
            class="negotiation-limit-input"
            type="number"
            :required="negotiationLookup.limit.required"
            :min="negotiationLookup.limit.min"
            :max="negotiationLookup.limit.max"
            step="1"
          />
          <button type="submit" class="secondary" :disabled="loading || busy || negotiationReferencePending">
            <AdminIcon name="search" :size="16" />{{ t('Find negotiations', 'Rechercher des négociations') }}
          </button>
        </form>
        <form
          v-else-if="!actionOnly && !showOrderRecord && !deliveryMission && !isActivityHistory && readFields.length"
          v-show="!isNotificationInbox || inboxFiltersOpen"
          :id="isNotificationInbox ? 'notification-inbox-filters' : undefined"
          class="control-filter-grid"
          @submit.prevent="refresh"
        >
          <label v-for="field in readFields" :key="field.name"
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
              v-else-if="field.name === 'page'"
              :value="Number(readValues.page ?? 0) + 1"
              type="number" min="1" :max="field.max === undefined ? undefined : field.max + 1" step="1"
              :required="field.required"
              @input="readValues.page = ($event.target as HTMLInputElement).valueAsNumber - 1"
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
        <div v-if="!actionOnly && selected.read && !deliveryMission && !isRecordView" class="resource-toolbar">
          <div v-if="!isRecordView">
            <strong>{{ visibleRecords.length }}</strong>
            <span class="subtle">{{
              isNegotiationOverview
                ? (visibleRecords.length === 1 ? t('negotiation', 'négociation') : t('negotiations', 'négociations'))
                : (visibleRecords.length === 1 ? t('record', 'dossier') : t('records', 'dossiers'))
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
            <label v-else-if="!isRecordView" class="search-field"
              ><AdminIcon name="search" :size="16" /><input
                v-model="search"
                type="search"
                :aria-label="isNegotiationOverview ? t('Search loaded negotiations', 'Rechercher dans les négociations affichées') : t('Search loaded service records', 'Rechercher dans les dossiers chargés')"
                :placeholder="isNegotiationOverview ? t('Search these negotiations…', 'Rechercher dans ces négociations…') : t('Search records…', 'Rechercher des dossiers…')" /></label>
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
              :disabled="loading || busy || negotiationReferencePending"
              :aria-label="isNegotiationOverview ? t('Refresh negotiations', 'Actualiser les négociations') : t('Refresh service records', 'Actualiser les dossiers')"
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
          <AdminOrderDetails v-if="selectedRecord" :record="selectedRecord" :request="request"
            :can-read-cancellation="canReadCancellation" :can-decide-cancellation="canDecideCancellation"
            :refreshing="refreshing" :refresh-failed="refreshFailed" :last-read-time="lastReadTime"
            @refresh="refresh" @review-cancellation="openOrderCancellation">
            <template v-if="orderLookup" #lookup>
              <AdminOrderLookup :field="orderLookup" :request="request" :disabled="loading || working"
                compact @submit="submitOrderLookup" />
            </template>
          </AdminOrderDetails>
          <p v-else-if="!error" class="subtle">
            {{ t('Enter an order reference to see its details.', 'Saisissez une référence pour voir le détail de la commande.') }}
          </p>
        </template>
        <div
          v-else-if="!actionOnly && selected.read && !visibleRecords.length && !error"
          class="empty-state compact-empty"
        >
          <AdminIcon name="inventory_2" :size="28" />
          <h3 v-if="isActivityHistory">{{ t('No matching activity on this page', 'Aucune activité correspondante sur cette page') }}</h3>
          <h3 v-else-if="isNegotiationOverview">
            {{ search.trim() ? t('No matching negotiations.', 'Aucune négociation ne correspond à la recherche.')
              : t('No negotiations found.', 'Aucune négociation trouvée.') }}
          </h3>
          <h3 v-else>{{ t('No records to show', 'Aucun dossier à afficher') }}</h3>
          <p v-if="isNegotiationOverview">
            {{ search.trim()
              ? t('Try a different search.', 'Essayez une autre recherche.')
              : loadedMerchantId
                ? t('Clear the merchant reference or choose another merchant.', 'Effacez la référence ou choisissez un autre commerçant.')
                : t('Negotiations appear here when a customer proposes a price.', 'Les négociations apparaissent ici lorsqu’un client propose un prix.') }}
          </p>
          <p v-else-if="!isActivityHistory">
            {{
              readFields.some((field) => field.required)
                ? t('Choose the required filters, then load records.', 'Choisissez les filtres requis puis chargez les dossiers.')
                : t('Records will appear here when this service has activity.', 'Les dossiers apparaîtront ici dès que le service aura de l’activité.')
            }}
          </p>
        </div>
        <AdminDeliveryJourney v-else-if="deliveryMission && selectedRecord" :record="selectedRecord" />
        <div
          v-else-if="!actionOnly && !isRecordView && selected.read && visibleRecords.length"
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
                :key="rowKey(readAt(row, selected.read.rowId)) || index"
                :class="{ 'row-selected': selectedRecord === row }"
                :aria-current="selectedRecord === row ? 'true' : undefined"
              >
                <td v-for="column in selected.read.columns" :key="column.key">
                  <CopyableReference v-if="isPaymentRecord && column.key === 'checkoutId' && checkoutReference(row)"
                    :reference="checkoutReference(row)" :label="t('Copy payment session reference', 'Copier la référence de la session de paiement')" />
                  <template v-else>{{ isActivityHistory ? activityCell(row, column) : columnValue(row, column) }}</template>
                </td>
                <td v-if="!isActivityHistory">
                  <button
                    type="button"
                    class="text-button"
                    :disabled="openRecords && (!!pending || working)"
                    @click="openRecord(row)"
                  >
                    {{ isNegotiationOverview ? t('View negotiation', 'Voir la négociation')
                      : caseQueues.includes(selected.id) ? t('Open case', 'Ouvrir le dossier') : t('Manage', 'Gérer') }}<AdminIcon name="chevron_right" :size="15" />
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <AdminRecordSections v-if="!error" :sections="operatorDetails" />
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
          <p v-if="selectedIncident.roadside" class="incident-report-kind">{{ t('Roadside assistance', 'Assistance sur la route') }}</p>
          <strong>{{ controlCopy(selectedIncident.reason) }}</strong>
          <p>
            {{ selectedIncident.parcelLost ? t('Last recorded parcel holder', 'Dernier détenteur enregistré du colis') : t('Parcel holder', 'Détenteur du colis') }} ·
            {{ controlCopy(selectedIncident.holderLabel) }}
          </p>
          <p v-if="selectedIncident.transferRequested"><strong>{{ t('Parcel transfer requested', 'Transfert du colis demandé') }}</strong></p>
          <p v-if="selectedIncident.location && !loading && !error" class="incident-report-location">
            <span>{{ t('Reported GPS location', 'Position GPS signalée') }}</span>
            <CopyableReference
              :reference="selectedIncident.location.coordinates"
              :label="t('Copy incident coordinates', 'Copier les coordonnées de l’incident')"
            />
            <span v-if="selectedIncident.location.accuracyMeters !== undefined" class="subtle">
              {{ t('Accuracy', 'Précision') }} ±{{ selectedIncident.location.accuracyMeters }} m
            </span>
          </p>
          <p v-if="selectedIncident.note" class="incident-report-note">{{ selectedIncident.note }}</p>
          <p>{{ controlCopy(selectedIncident.instruction) }}</p>
          <DeliveryIncidentPhoto
            v-if="selectedIncident.missionId && selectedIncident.photo && requestDeliveryIncidentPhoto && !loading && !error"
            :key="`${actorId}:${selectedIncident.missionId}:${selectedIncident.photo.id}`"
            :mission-id="selectedIncident.missionId"
            :photo="selectedIncident.photo"
            :request-photo="requestDeliveryIncidentPhoto"
          />
        </aside>
        <slot v-if="selectedRecord && !loading && !error" name="record-context" :record="selectedRecord" />
        <div
          v-if="
            actions.length && selected.id !== 'catalog-customizations' && (!deliveryMission || selectedRecord)
          "
          class="control-action-area"
        >
          <AdminPermissionNotice v-if="permissionNotice && !loading">{{ permissionNotice }}</AdminPermissionNotice>
          <p v-if="accessNotice && !accessNotice.permission && !loading" class="notice-text" role="status">{{ t(...accessNotice.message) }}</p>
          <div v-if="!actionOnly && (quickAccessAction || pickerActions.length)" class="section-caption">
            <div>
              <h3>{{ deliveryMission ? t('Delivery actions', 'Actions de livraison') : t('Actions', 'Actions') }}</h3>
              <p>
                {{
                  canChooseAnAction
                    ? selectedRecord
                      ? t('Review the selected record, then choose an action.', 'Examinez le dossier sélectionné puis choisissez une action.')
                      : t('Select a record above or choose a creation action.', 'Sélectionnez un dossier ou choisissez une action de création.')
                    : selectedRecord
                      ? t('No actions are available in this record’s current status.', 'Aucune action n’est disponible dans l’état actuel de ce dossier.')
                      : t('Load a record to see the available actions.', 'Chargez un dossier pour voir les actions disponibles.')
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
                :disabled="working || loading || !!pending"
                :aria-label="t('Choose service action', 'Choisir une action')"
                @change="chooseAction(($event.target as HTMLSelectElement).value)"
              >
                <option value="">{{ quickAccessAction ? t('Other actions…', 'Autres actions…') : t('Choose an action…', 'Choisir une action…') }}</option>
                <option v-for="item in pickerActions" :key="item.id" :value="item.id" :disabled="!canAct(item)">
                  {{ controlCopy(item.label) }}{{ canAct(item) ? "" : t(' · unavailable', ' · indisponible') }}
                </option>
              </select>
            </div>
          </div>
          <form
            v-if="action && showActionForm"
            ref="actionForm"
            class="action-form"
            @submit.prevent="prepareAction"
          >
            <p v-if="action.description" class="subtle">
              {{ controlCopy(action.description) }}
            </p>
            <fieldset
              :disabled="
                working ||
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
                    :value="actionValues.messageId ? selectedMessageTitle : ''"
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
                  <GroceryDeliveryNotice v-if="isCatalogCategoryAction && field.name === 'subcategory'"
                    class="catalog-delivery-inline" :category="actionValues.category" />
                </template>
              </div>
              <div class="form-footer">
                <p class="subtle">
                  {{ t('Check the details before saving.', 'Vérifiez les informations avant d’enregistrer.') }}
                </p>
                <button
                  type="submit"
                  :disabled="working || !canAct(action) || uncertain || completed || needsActionReason"
                >
                  <span v-if="busy || checkingTarget" class="loader small" /><AdminIcon
                    v-else
                    name="check"
                    :size="16"
                  />{{ busy ? t('Saving…', 'Enregistrement…') : checkingTarget
                    ? t('Checking account…', 'Vérification du compte…') : t('Review action', 'Examiner l’action') }}
                </button>
              </div>
            </fieldset>
            <button
              v-if="completed"
              type="button"
              class="secondary"
              @click="chooseAction(isQuickAccessAction(actionId) ? '' : actionId)"
            >
              {{ t('Start another action', 'Commencer une autre action') }}
            </button>
          </form>
          <div v-if="uncertain && pending" class="pending-action-tools">
              <p v-if="actionOnly" class="subtle">
                {{ t('Search the catalog for this product before starting over.', 'Recherchez ce produit dans le catalogue avant de recommencer.') }}
              </p>
              <button
                v-else
                type="button"
                class="secondary"
                :disabled="busy"
                @click="refresh"
              >
                {{ t('Refresh record', 'Actualiser le dossier') }}</button
              ><button
                v-if="canReviewPending"
                type="button"
                class="secondary"
                :disabled="busy"
                @click="reviewRetry"
              >
                {{ t('Review and retry the same action', 'Vérifier et relancer la même action') }}</button
              ><button
                type="button"
                class="text-button"
                :disabled="busy"
                @click="resolveAfterReview"
              >
                {{ t('Close after checking', 'Clore après vérification') }}
              </button>
          </div>
        </div>
        <PaymentTechnicalDetails v-if="isPaymentRecord && selectedRecord && !loading && !error"
          :key="String(isPaymentUpdate ? selectedRecord.id : selectedRecord.checkoutId)"
          :payment-reference="optionalText(selectedRecord.paymentReference)"
          :provider-reference="optionalText(selectedRecord.providerReference)"
          :event-id="isPaymentUpdate ? optionalText(selectedRecord.eventId) : undefined" />
        <details v-if="paymentProviderIssues.length && selectedRecord && !loading && !error"
          :key="String(selectedRecord.providerId)" class="record-details">
          <summary>{{ t('Setup details', 'Détails de la configuration') }}</summary>
          <ul class="record-entry-list">
            <li v-for="issue in paymentProviderIssues" :key="issue">{{ issue }}</li>
          </ul>
        </details>
        <AdminRecordSections :sections="operatorActionResult" />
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
        <GroceryDeliveryNotice v-if="isCatalogCategoryAction" :category="reviewedValues?.category" />
        <p v-if="selected?.id === 'catalog-products' && action.id === 'edit'" class="subtle">
          {{ t('If you change the category or subcategory, the shop’s active seller accounts will receive a notice in SequoVendor.',
            'Si vous modifiez la catégorie ou la sous-catégorie, les comptes vendeurs actifs de la boutique recevront une notification dans SequoVendor.') }}
        </p>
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
            <dd v-else-if="field.name === 'messageId'">{{ selectedMessageTitle }}</dd>
            <dd v-else-if="field.name === 'userId' && selected?.id === 'user-access-management' && selectedRecord">
              {{ verifiedUserLabel(selectedRecord, reviewedValues?.userId) }}
            </dd>
            <dd v-else-if="hasAdminReference(field.name)">{{ referenceForId(field.name, reviewedValues?.[field.name]) }}</dd>
            <dd v-else-if="field.type === 'enum' && typeof reviewedValues?.[field.name] === 'string'">
              {{ enumLabel(String(reviewedValues[field.name])) }}
            </dd>
            <dd v-else>{{ format(reviewedValues?.[field.name], field.name) }}</dd>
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
.incident-report-kind { margin-block: 0 .25rem; color: var(--muted); font-size: .875rem; }
.incident-report-location { display: flex; flex-wrap: wrap; align-items: center; gap: .25rem .6rem; }
.incident-report-note { white-space: pre-wrap; overflow-wrap: anywhere; }
.order-control-workspace { padding: 0; }
.record-refresh { display: flex; gap: .6rem; align-items: center; }
.catalog-delivery-inline { grid-column: 1 / -1; }
.record-entry-list { margin: 0; padding-inline-start: 1.15rem; }
.record-entry-list li + li { margin-top: 6px; }
.control-action-buttons { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.control-action-buttons select { max-width: 270px; font-size: 12px; }
.control-action-buttons .suspend-access-button { color: var(--red); }
.workspace-tool-picker {
  width: min(100%, 420px);
  margin-bottom: 12px;
}
.order-workspace-navigation {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 8px 18px;
  margin-bottom: 12px;
}
.order-workspace-navigation :slotted(.order-workspace-back) {
  min-height: 34px;
  padding: 5px 9px;
}
.workspace-tool-picker--orders {
  display: flex;
  flex: 0 1 auto;
  align-items: center;
  gap: 8px;
  width: auto;
  min-width: 0;
  max-width: 100%;
  margin: 0;
  font-size: 12px;
}
.workspace-tool-picker--orders select { min-width: 0; width: min(290px, 100%); min-height: 34px; }
.workspace-tool-picker--orders span { flex: 0 0 auto; }
@media (max-width: 640px) {
  .workspace-tool-picker--orders { flex: 1 0 100%; }
  .workspace-tool-picker--orders select { flex: 1; }
}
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
