<script setup lang="ts">
import CopyableReference from "./CopyableReference.vue";
import AdminLanguageSwitch from "./AdminLanguageSwitch.vue";
import AdminSignInQr from "./AdminSignInQr.vue";
import { readAdminSignInQr } from "./adminSignInQr";
import AdminProfileMenu from "./AdminProfileMenu.vue";
import { formatAdminCode } from "./adminControlCopy";
import AdminOrdersWorkspace from "./AdminOrdersWorkspace.vue";
import AdminOrderAttentionNotifications from "./AdminOrderAttentionNotifications.vue";
import AdminOverviewRail from "./AdminOverviewRail.vue";
import { describeOrderSignals, readOrderQueue, type OrderQueuePage, type OrderQueueRow, type OrderSummary } from "./orderQueues";
import AdminErrorBoundary from "./AdminErrorBoundary.vue";
import { AdminDisplayError, AdminNetworkError, AdminRequestError, browserIsOnline, displayAdminError, isTemporaryAdminFailure, readAdminJson, responseRequestId, withAdminDeadline } from "./adminErrors";
import { pollDelay } from "./adminPolling";
import { adminOperationsAreas, adminOperationsWebSocketUrl, createAdminOperationsRealtime, type AdminOperationsArea } from "./adminOperationsRealtime";
import { controlRefreshAreas } from "./adminLiveCoverage";
import { localDeadline, useVisibleDeadline } from "./adminVisibleDeadline";
import { adminLanguage, t } from "./adminLocale";
import { workspaceText as w } from "./workspaceFrench";
import { inspectForbiddenSession } from "./forbiddenSession";
import { referenceText, clearAdminReferenceCache } from "./adminReferences";
import { readAdminDirectory, type AdminDirectoryPage, type AdminUserRow, type DirectoryFilters, type RoleCode,
  type UserDirectoryCounts, type UserGroup, type UserStateFilter } from "./adminDirectory";
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onMounted,
  onUnmounted,
  ref,
  watch,
  type Ref,
} from "vue";
import {
  paymentReportGroups,
  readAdminSection,
  type AdminReadGroup,
  type AdminReadSection,
} from "./adminReads";
import ConsolidationPanel from "./ConsolidationPanel.vue";
import ReturnOperationsPanel from "./ReturnOperationsPanel.vue";
import FinanceLedgerPanel from "./FinanceLedgerPanel.vue";
import RiderSettlementWorkspace from "./RiderSettlementWorkspace.vue";
import PaymentInvestigationPanel from "./PaymentInvestigationPanel.vue";
import PaymentProviderUpdates from "./PaymentProviderUpdates.vue";
import CommissionOverridePanel from "./CommissionOverridePanel.vue";
import AdminIcon from "./AdminIcon.vue";
import DeliveryQueue from "./DeliveryQueue.vue";
import LiveFleetWorkspace from "./LiveFleetWorkspace.vue";
import IncidentQueueWorkspace from "./IncidentQueueWorkspace.vue";
import KycVerificationWorkspace from "./KycVerificationWorkspace.vue";
import { useWorkspaceCapabilities, type WorkspaceFeature } from "./workspaceCapabilities";
import AdminPermissionNotice from "./AdminPermissionNotice.vue";
import AdminSummaryTables from "./AdminSummaryTables.vue";
import OperationsControlPanel from "./OperationsControlPanel.vue";
import LocalFixtureGuide from "./LocalFixtureGuide.vue";
import AdminCatalogWorkspace from "./AdminCatalogWorkspace.vue";
import CatalogRiderRecord from "./CatalogRiderRecord.vue";
import RiderRoster from "./RiderRoster.vue";
import PartnerApplicationsWorkspace from "./PartnerApplicationsWorkspace.vue";
import type { RiderRosterPane } from "./riderRoster";
import AccountProviderCard from "./AccountProviderCard.vue";
import AdminUsersDirectory from "./AdminUsersDirectory.vue";
import AdminAccountTools from "./AdminAccountTools.vue";
import { adminControlCatalog, permitsControlRole } from "./adminControls";
import { revealStackedRecord } from "./recordPreview";
import OwnerAppleLinkDialog from "./OwnerAppleLinkDialog.vue";
import { canManagePersonnel, hasAdminAccess, hasAdminRole, isOwner } from "./adminPermissions";
import { deliveryIncidentPhotoUrl, readDeliveryIncidentPhoto, type DeliveryIncidentPhotoEvidence } from "./deliveryIncidentEvidence";
import PartnerOnboardingPanel from "./PartnerOnboardingPanel.vue";
import MerchantReportsPanel from "./MerchantReportsPanel.vue";
import MerchantShopDetails, { type MerchantShopSummary } from "./MerchantShopDetails.vue";
import { partnerKinds, readRiderReviewAttachment, riderReviewAttachmentUrl,
  type PartnerApplication, type PartnerKind, type PartnerOperation, type RiderReviewAttachment } from "./partnerOnboarding";
import RelayAdministrationPanel from "./RelayAdministrationPanel.vue";
import RecordOperationsWorkspace from "./RecordOperationsWorkspace.vue";
import BusinessPolicyRows from "./BusinessPolicyRows.vue";
import { readWorkspaceSection, workspacePath, type SectionId } from "./workspaceRoutes";

const MerchantSupportLibraryOffer = defineAsyncComponent(() => import("./MerchantSupportLibraryOffer.vue"));

type Section = {
  id: SectionId;
  label: string;
  title?: string;
  statusLabel: "Ready" | "View only" | "Setup needed";
  description: string;
  icon: string;
};

type WorkspaceLayer =
  | { kind: "controls"; control?: string; values?: Record<string, unknown>; deliveryMission?: string; returnOrderId?: string; returnToAccountTools?: boolean }
  | { kind: "account-tools" }
  | { kind: "user-account"; userId: string; pane: "access" | "profile" }
  | { kind: "merchant-support-offer"; mode: "library" | "custom"; shop: MerchantShopSummary & { reference: string } }
  | { kind: "catalog-rider-record"; category: "catalog" | "riders"; id: string; name: string; userId?: string; merchantName?: string; initialPane?: RiderRosterPane | "options" }
  | { kind: "merchant-payouts"; candidatesOnly: boolean }
  | { kind: "grouped-deliveries" | "reports" | "finance" | "commission-override" | "rider-directory" };

const stickyRecordSections = new Set<SectionId>(["orders", "merchants", "riders", "users", "relay"]);
const compactWorkspaceSections = new Set<SectionId>(["riders", "live-map", "incidents", "kyc-verification", "settlements"]);
const layeredSections = new Set<SectionId>(["deliveries", "orders", "merchants", "users", "payments", "commissions", "returns", "notifications", "audit"]);
type DashboardQueue = "merchant-preparation" | "return-inspection" | "merchant-payouts";

const activityTools = [
  { id: "delivery-admin-history", labels: ["Dispatch decisions", "Décisions d’affectation"] },
  { id: "courier-admin-history", labels: ["Rider dispatch history", "Historique d’affectation des livreurs"] },
  { id: "delivery-resolutions", labels: ["Delivery resolutions", "Résolution des incidents de livraison"] },
  { id: "operations-monitoring", labels: ["Operational monitoring", "Suivi opérationnel"] },
] as const;

type CurrentUser = {
  id: string;
  email?: string | null;
  phoneNumber?: string | null;
  displayName?: string | null;
  avatarUrl?: string | null;
  provider: string;
  status: string;
  active: boolean;
  roles: RoleCode[];
};

type AuthTokens = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
};

type SocialProvider = "GOOGLE" | "APPLE";

type GoogleCredentialResponse = {
  credential?: string;
};

type GoogleIdentityServices = {
  accounts: {
    id: {
      initialize: (config: {
        client_id: string;
        callback: (response: GoogleCredentialResponse) => void;
        auto_select?: boolean;
        cancel_on_tap_outside?: boolean;
      }) => void;
      prompt: () => void;
    };
  };
};

declare global {
  interface Window {
    google?: GoogleIdentityServices;
  }
}

type AdminLoginRequestStatus =
  "PENDING" | "APPROVED" | "REJECTED" | "EXPIRED" | "CONSUMED";

type AdminLoginStartResponse = {
  requestId: string;
  code: string;
  exchangeToken?: string;
  qrMatrix?: unknown;
  expiresAt: string;
  pollingIntervalSeconds: number;
};

type AdminLoginStatusResponse = {
  status: AdminLoginRequestStatus;
  expiresAt: string;
  approvedAt?: string | null;
  rejectedAt?: string | null;
};

type AdminLoginExchangeResponse = AuthTokens & {
  user: CurrentUser;
};

type AdminEmailCodeRequestResponse = {
  status: string;
  expiresInSeconds: number;
  retryAfterSeconds: number;
};

type AdminOverview = {
  totals?: {
    orders?: number;
  };
};

type MerchantPreparationItem = {
  subOrderId: string;
  orderId: string;
  status: string;
  updatedAt: string;
};

type AdminOperationsSnapshot = {
  deliveryCapacity?: {
    activeMissions?: number;
    pausedCouriers?: number;
    problemMissions?: unknown[];
  };
  merchantFulfillment?: {
    sellerBacklog?: number;
    readyForPickup?: number;
    oldestSellerItems?: MerchantPreparationItem[];
  };
  relayOperations?: {
    delayedParcels?: number;
    problemParcels?: number;
  };
  payoutQueue?: {
    merchantPayoutCandidates?: number;
  };
  returnBottlenecks?: {
    returnsWaitingRelayAction?: number;
    returnsWaitingSequoCollection?: number;
    returnsInProblem?: number;
    returnsAwaitingHandoff?: number;
    returnsAwaitingInspection?: number;
  };
};

const apiBaseUrl =
  import.meta.env.VITE_SEQUO_API_BASE_URL ??
  (import.meta.env.DEV ? "http://localhost:8080" : "https://api.sequoservice.com");
const releaseId = (import.meta.env.VITE_SEQUO_RELEASE_ID ?? "").trim();
const releaseEnvironment = (
  import.meta.env.VITE_SEQUO_RELEASE_ENVIRONMENT ?? ""
).trim();
const releaseEnvironmentLabel =
  releaseEnvironment === "LOCAL_FIXTURE"
    ? "Local fixture"
    : releaseEnvironment === "STAGING"
      ? "Staging"
      : releaseEnvironment;
const relayOperationsUrl = computed(() =>
  localDevelopmentPage && developmentAccess.value
    ? "/relay-operator.html?session=local-admin"
    : `${apiBaseUrl.replace(/\/$/, "")}/relay-operator.html`,
);
const googleWebClientId = (
  import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID ?? ""
).trim();
const activeSection = ref<SectionId>("dashboard");
const dashboardQueue = ref<DashboardQueue | null>(null);
const email = ref("");
const accessToken = ref("");
const refreshToken = ref("");
const currentUser = ref<CurrentUser | null>(null);
watch(() => currentUser.value?.id, () => clearAdminReferenceCache(), { flush: "sync" });
type WorkspaceMessage = string | (() => string);

function messageText(message: WorkspaceMessage): string {
  return typeof message === "function" ? message() : w(message);
}

const authError = ref<WorkspaceMessage>("");
const authNotice = ref("");
const authLoading = ref(false);
const loginRequestId = ref("");
const loginCode = ref("");
const loginQrMatrix = ref<readonly string[]>();
const manualApprovalCodeOpen = ref(false);
let loginExchangeToken: string | undefined;
let phoneLoginAttempt = 0;
const loginStatus = ref<AdminLoginRequestStatus | "">("");
const loginExpiresAt = ref("");
const loginPollingIntervalSeconds = ref(2);
let loginPollTimer: number | null = null;
let loginPollRequest: AbortController | null = null;
let loginPollFailures = 0;
let loginPollRetryAt = 0;
const phonePollError = ref<WorkspaceMessage>("");
const loginCountdownTimer = ref<ReturnType<typeof window.setInterval> | null>(
  null,
);
const currentTimeMs = ref(Date.now());
const exchangeInProgress = ref(false);
const emailFallbackOpen = ref(false);
const emailCode = ref("");
const emailCodeRequested = ref(false);
const emailCodeLoading = ref(false);
const emailCodeRequestedAtMs = ref(0);
const emailCodeExpiresInSeconds = ref(0);
const emailCodeRetryAfterSeconds = ref(0);
const emailCodeTimer = ref<ReturnType<typeof window.setInterval> | null>(null);
const socialLoginLoading = ref<SocialProvider | "">("");
const dashboardLoading = ref(false);
const dashboardError = ref<WorkspaceMessage>("");
const dashboardOverview = ref<AdminOverview | null>(null);
const dashboardSnapshot = ref<AdminOperationsSnapshot | null>(null);
const usersLoading = ref(false);
const usersError = ref<WorkspaceMessage>("");
const userSearch = ref("");
const userRoleFilter = ref<"ALL" | RoleCode>("ALL");
const userGroup = ref<UserGroup>("all");
const userStateFilter = ref<UserStateFilter>("all");
const userCounts = ref<UserDirectoryCounts>();
const adminUsers = ref<AdminUserRow[]>([]);
const selectedUserId = ref("");
const userPage = ref(0);
const moreUsers = ref(false);
const merchantsLoading = ref(false);
const merchantsError = ref<WorkspaceMessage>("");
const merchantSearch = ref("");
const selectedMerchantId = ref("");
const catalogShop = ref<MerchantShopSummary>();
const adminMerchants = ref<MerchantShopSummary[]>([]);
const merchantPage = ref(0);
const moreMerchants = ref(false);
const directoryRequests = { users: 0, merchants: 0 };
const directoryLoaded = ref({ users: false, merchants: false });
const ordersLoading = ref(false);
const ordersLoaded = ref(false);
const ordersError = ref<WorkspaceMessage>("");
const dashboardOrders = ref<OrderQueuePage>();
const overviewOrderDeadline = ref<string>();
const adminOrders = computed(() => dashboardOrders.value?.rows ?? []);
const overviewSelection = ref<OrderQueueRow>();
const overviewRailTab = ref<"attention" | "quick-view">("attention");
const overviewQuickViewId = "overview-order-quick-view";
const overviewList = ref<HTMLElement>();
const viewAllOrders = ref<HTMLButtonElement>();
const sectionLoading = ref(false);
const sectionError = ref<WorkspaceMessage>("");
const sectionGroups = ref<AdminReadGroup[]>([]);
const returnInspectionCount = ref<number>();
let returnInspectionRequest = 0;
let retryLiveRead: (() => void) | undefined;
const paymentUpdatesReport = computed(() => sectionGroups.value.find(group => group.key === 'payment-events'));
const paymentInvestigation = ref<InstanceType<typeof PaymentInvestigationPanel> | null>(null);
const returnOperations = ref<InstanceType<typeof ReturnOperationsPanel>>();
const financeLedger = ref<InstanceType<typeof FinanceLedgerPanel>>();
const workspaceLayer = ref<WorkspaceLayer | null>(null);
const accountToolsGroup = ref<"all" | "provisioning" | "access" | "privacy" | "activity">("all");
const accountToolsRefreshKey = ref(0);
const accountAuditLayer = computed(() => workspaceLayer.value?.kind === "controls" &&
  workspaceLayer.value.returnToAccountTools === true && workspaceLayer.value.control === "activity-journal");
const accountAuditScope = { accountOnly: true };
const workspaceLayerKey = ref(0);
const workspaceHeading = ref<HTMLElement>();
const workspaceToolsButton = ref<HTMLButtonElement>();
const pageHeadingBar = ref<HTMLElement>();
const pageHeadingHeight = ref(0);
const recentOrdersHeading = ref<HTMLElement>();
const recentOrdersHeadingHeight = ref(0);
watch([pageHeadingBar, recentOrdersHeading], ([bar, recent], _, onCleanup) => {
  const measure = () => {
    pageHeadingHeight.value = Math.ceil(bar?.getBoundingClientRect().height ?? 0);
    recentOrdersHeadingHeight.value = Math.ceil(recent?.getBoundingClientRect().height ?? 0);
  };
  measure();
  if ((!bar && !recent) || typeof ResizeObserver === "undefined") return;
  const observer = new ResizeObserver(measure);
  if (bar) observer.observe(bar, { box: "border-box" });
  if (recent) observer.observe(recent, { box: "border-box" });
  onCleanup(() => observer.disconnect());
}, { flush: "post" });
const workspaceLayerHeading = ref<HTMLElement>();
let workspaceReturnFocus: HTMLElement | null = null;
const localFixtureTarget = ref<{
  category: SectionId;
  ids: Record<string, string>;
} | null>(null);
let sectionRequest = 0;
const loadedSection = ref<AdminReadSection | null>(null);
let sessionVersion = 0;
const browserOnline = ref(browserIsOnline());
const workspaceReads = new Set<AbortController>();
let workspaceWrites = 0;
let workspaceMounted = false;
let sessionCheckInFlight = false;
let refreshInFlight: Promise<AuthTokens | null> | null = null;
const deviceIdStorageKey = "sequo_admin_device_id";
let deviceId = getOrCreateDeviceId();
let googleScriptPromise: Promise<void> | null = null;
const isAdmin = computed(() =>
  Boolean(
    currentUser.value?.active &&
    currentUser.value.roles.some(
      (role) => ["ADMIN", "STAFF_MANAGER", "SUPER_ADMIN"].includes(role),
    ),
  ),
);
const isAuthenticated = computed(() =>
  Boolean(accessToken.value.trim() && isAdmin.value),
);
const hasPendingPhoneLogin = computed(() =>
  Boolean(
    loginRequestId.value && loginCode.value && loginStatus.value === "PENDING",
  ),
);
const canRequestPhoneLogin = computed(
  () =>
    Boolean(email.value.trim()) &&
    browserOnline.value &&
    !authLoading.value &&
    !exchangeInProgress.value,
);
const emailCodeExpiresAtMs = computed(
  () => emailCodeRequestedAtMs.value + emailCodeExpiresInSeconds.value * 1000,
);
const emailCodeRetryAtMs = computed(
  () => emailCodeRequestedAtMs.value + emailCodeRetryAfterSeconds.value * 1000,
);
const emailCodeCountdownLabel = computed(() =>
  formatRemainingTime(emailCodeExpiresAtMs.value - currentTimeMs.value),
);
const emailCodeRetryLabel = computed(() =>
  formatRemainingTime(emailCodeRetryAtMs.value - currentTimeMs.value),
);
const canRequestEmailCode = computed(
  () =>
    Boolean(email.value.trim()) &&
    browserOnline.value &&
    emailFallbackOpen.value &&
    !authLoading.value &&
    !emailCodeLoading.value &&
    (!emailCodeRequested.value ||
      currentTimeMs.value >= emailCodeRetryAtMs.value),
);
const canVerifyEmailCode = computed(
  () =>
    Boolean(email.value.trim()) &&
    browserOnline.value &&
    Boolean(emailCode.value.trim()) &&
    emailCodeRequested.value &&
    !authLoading.value &&
    !emailCodeLoading.value,
);
const googleLoginReady = computed(() => Boolean(googleWebClientId));
const loginStatusLabel = computed(() => {
  if (!loginStatus.value) return w("Ready");
  if (loginStatus.value === "PENDING") return w("Waiting for approval");
  if (loginStatus.value === "CONSUMED") return t("Used", "Utilisé");
  return formatAdminCode(loginStatus.value, adminLanguage.value);
});
const loginCountdownLabel = computed(() => {
  if (!loginExpiresAt.value) return "";
  const remainingMs =
    new Date(loginExpiresAt.value).getTime() - currentTimeMs.value;
  if (remainingMs <= 0) return w("Expired");
  const totalSeconds = Math.ceil(remainingMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
});

const sections: Section[] = [
  {
    id: "dashboard",
    label: "Overview",
    description:
      "Track customer orders and day-to-day operations.",
    icon: "dashboard",
    statusLabel: "Ready",
  },
  {
    id: "live-map",
    label: "Live Fleet Map",
    description: "See rider availability, active deliveries and relay points across Lomé.",
    icon: "map",
    statusLabel: "Ready",
  },
  {
    id: "orders",
    label: "Orders",
    description: "Follow every order, payment state and customer handoff.",
    icon: "receipt_long",
    statusLabel: "Ready",
  },
  {
    id: "deliveries",
    label: "Deliveries",
    description:
      "Dispatch, coordinate pickups and resolve delivery exceptions.",
    icon: "local_shipping",
    statusLabel: "Ready",
  },
  {
    id: "relay",
    label: "Relay points",
    description: "Manage relay sites, parcel custody and overdue operations.",
    icon: "inventory_2",
    statusLabel: "Ready",
  },
  {
    id: "returns",
    label: "Returns",
    description:
      "Follow returns from customer request to inspection and refund instruction.",
    icon: "assignment_return",
    statusLabel: "Ready",
  },
  {
    id: "incidents",
    label: "Incidents & SOS",
    title: "Incident & SOS Dispatch Queue",
    description: "Review rider reports, verify incident evidence and coordinate delivery recovery.",
    icon: "warning",
    statusLabel: "Ready",
  },
  {
    id: "merchants",
    label: "Merchants",
    description: "Manage your merchant network and its operating access.",
    icon: "storefront",
    statusLabel: "Ready",
  },
  {
    id: "catalog",
    label: "Catalog",
    description: "Products, availability, food options and publishing policy.",
    icon: "catalog",
    statusLabel: "Ready",
  },
  {
    id: "riders",
    label: "Riders",
    description:
      "Your delivery workforce, assignments and recorded remuneration.",
    icon: "riders",
    statusLabel: "Ready",
  },
  {
    id: "users",
    label: "Users",
    description: "People, roles and authorized access across SEQUO.",
    icon: "groups",
    statusLabel: "Ready",
  },
  {
    id: "cooperatives",
    label: "Cooperatives",
    description: "Review merchant groupings and shared collection workflows.",
    icon: "cooperatives",
    statusLabel: "Ready",
  },
  {
    id: "settlements",
    label: "Settlements & Payouts",
    title: "Rider Settlements & Remuneration",
    description: "Review recorded rider earnings, holds, and payout account status.",
    icon: "account_balance_wallet",
    statusLabel: "Ready",
  },
  {
    id: "payments",
    label: "Payments",
    description:
      "Investigate payments, settlement records and provider readiness.",
    icon: "payments",
    statusLabel: "Ready",
  },
  {
    id: "commissions",
    label: "Commissions",
    description: "Review effective rates and manage merchant overrides.",
    icon: "percent",
    statusLabel: "Ready",
  },
  {
    id: "negotiations",
    label: "Price negotiations",
    description: "Track customer offers and seller counteroffers for individual products.",
    icon: "negotiations",
    statusLabel: "Ready",
  },
  {
    id: "benefits",
    label: "Benefits",
    description: "Subscription, loyalty and referral policy visibility.",
    icon: "benefits",
    statusLabel: "Ready",
  },
  {
    id: "notifications",
    label: "Notifications",
    description: "Staff inbox and available communication controls.",
    icon: "notifications",
    statusLabel: "Ready",
  },
  {
    id: "audit",
    label: "Activity",
    description: "Recorded operational events, exceptions and actor history.",
    icon: "audit",
    statusLabel: "Ready",
  },
  {
    id: "settings",
    label: "Settings",
    description:
      "Effective business parameters and available configuration workflows.",
    icon: "tune",
    statusLabel: "Ready",
  },
  {
    id: "kyc-verification",
    label: "KYC & Verification",
    description: "Review partner applications and verify rider documents or in-person checks.",
    icon: "badge",
    statusLabel: "Ready",
  },
];

const defaultSection = sections[0] as Section;
const active = computed<Section>(
  () =>
    sections.find((section) => section.id === activeSection.value) ??
    defaultSection,
);
const metrics = computed(() => [
  { label: "Workspace", value: "SEQUO operations" },
  {
    label: "Access",
    value: isAuthenticated.value ? "Staff verified" : "Login required",
  },
  { label: "Section", value: active.value.label },
]);

const priorityActions = computed(() => [
  {
    label: t("Packages in preparation", "Colis en préparation"),
    count: dashboardSnapshot.value?.merchantFulfillment?.sellerBacklog,
    detail: t("Merchant packages awaiting preparation.", "Colis commerçants en attente de préparation."),
    queue: "merchant-preparation" as const,
    icon: "package_2",
  },
  {
    label: w("Returns to review"),
    count: returnInspectionCount.value,
    detail: w("Received packages awaiting an inspection decision"),
    queue: "return-inspection" as const,
    icon: "assignment_return",
  },
  {
    label: w("Merchant payouts"),
    count: dashboardSnapshot.value?.payoutQueue?.merchantPayoutCandidates,
    detail: t("Merchant payments due, ready or needing attention", "Versements commerçants dus, prêts ou à vérifier"),
    queue: "merchant-payouts" as const,
    icon: "account_balance_wallet",
  },
]);

function formatKnownCount(value: unknown): string {
  return typeof value === "number" && Number.isFinite(value)
    ? formatCount(value)
    : "—";
}
const selectedMerchant = computed(
  () =>
    adminMerchants.value.find(
      (merchant) => merchant.id === selectedMerchantId.value,
    ) ??
    adminMerchants.value[0] ??
    null,
);
function selectSection(section: SectionId, updateLocation = true) {
  dashboardQueue.value = null;
  overviewSelection.value = undefined;
  overviewRailTab.value = "attention";
  catalogShop.value = undefined;
  workspaceLayer.value = null;
  workspaceReturnFocus = null;
  if (localFixtureTarget.value?.category !== section)
    localFixtureTarget.value = null;
  activeSection.value = section;
  mobileNavOpen.value = false;
  const path = workspacePath(section);
  if (updateLocation && (window.location.pathname !== path || window.location.hash))
    window.history.pushState({}, "", `${path}${window.location.search}`);
  if (!isAuthenticated.value) return;
  sectionRequest++;
  sectionGroups.value = [];
  loadedSection.value = null;
  sectionError.value = "";
  sectionLoading.value = false;
  switch (section) {
    case "dashboard":
      void loadDashboard();
      break;
    case "users":
      void loadUsers();
      break;
    case "merchants":
      void loadMerchants();
      break;
    case "commissions":
    case "relay":
    case "settings":
      void loadSection(section);
      break;
  }
}

function navigateWorkspace(event: MouseEvent, section: SectionId) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  selectSection(section);
}

async function openDashboardQueue(queue: DashboardQueue) {
  const section = queue === "merchant-preparation" ? "orders" : queue === "return-inspection" ? "returns" : "payments";
  selectSection(section);
  dashboardQueue.value = queue;
  await nextTick();
  if (activeSection.value !== section || dashboardQueue.value !== queue) return;
  if (queue === "merchant-payouts") {
    showWorkspaceLayer({ kind: "merchant-payouts", candidatesOnly: true });
  } else {
    if (queue === "merchant-preparation") {
      if (!dashboardSnapshot.value) void loadPreparationQueue();
      if (!ordersLoaded.value) void loadOrders();
    }
    workspaceHeading.value?.focus();
  }
}

onMounted(() => {
  workspaceMounted = true;
  void loadDevelopmentAccess();
  onWorkspaceLocation();
  window.addEventListener("keydown", onWorkspaceKeydown);
  window.addEventListener("popstate", onWorkspaceLocation);
  window.addEventListener("pagehide", onWorkspacePageHide);
  window.addEventListener("pageshow", onWorkspacePageShow);
  window.addEventListener("online", onConnectionChange);
  window.addEventListener("offline", onConnectionChange);
  document.addEventListener("visibilitychange", onVisibilityChange);
  accessToken.value = sessionStorage.getItem("sequo_admin_access_token") ?? "";
  refreshToken.value =
    sessionStorage.getItem("sequo_admin_refresh_token") ?? "";
  if (accessToken.value.trim()) {
    void verifySession();
  } else if (refreshToken.value) {
    clearSession();
  }
});

onUnmounted(() => {
  workspaceMounted = false;
  sessionVersion++;
  sectionRequest++;
  pauseWorkspaceRealtime();
  pendingLiveAreas.clear();
  stopLiveFallback();
  stopSessionRenewal();
  stopWorkspaceReads();
  window.removeEventListener("keydown", onWorkspaceKeydown);
  window.removeEventListener("popstate", onWorkspaceLocation);
  window.removeEventListener("pagehide", onWorkspacePageHide);
  window.removeEventListener("pageshow", onWorkspacePageShow);
  window.removeEventListener("online", onConnectionChange);
  window.removeEventListener("offline", onConnectionChange);
  document.removeEventListener("visibilitychange", onVisibilityChange);
  resetPhoneLogin();
  stopEmailCodeTimer();
});

async function verifySession() {
  if (sessionCheckInFlight) return;
  if (!accessToken.value.trim()) {
    authError.value = "Request a phone login before continuing.";
    return;
  }
  const version = sessionVersion;
  sessionCheckInFlight = true;
  currentUser.value = null;
  authLoading.value = true;
  authError.value = "";
  try {
    const user = await apiRequest<CurrentUser>("/api/auth/me");
    if (version !== sessionVersion) return;
    if (
      !user.active ||
      !Array.isArray(user.roles) ||
      !user.roles.some((role) => ["ADMIN", "STAFF_MANAGER", "SUPER_ADMIN"].includes(role))
    ) {
      clearSession();
      authError.value = "This account is not allowed to use SEQUO Admin.";
      return;
    }
    resetPhoneLogin();
    resetWorkspaceBackoff();
    currentUser.value = user;
    persistTokens();
    selectSection(activeSection.value, false);
  } catch (failure) {
    if (version === sessionVersion) {
      authError.value = () => displayAdminError(failure, w("We could not verify this admin session."));
    }
  } finally {
    sessionCheckInFlight = false;
    authLoading.value = false;
  }
}

function readPublicAdmin<T>(path: string, init?: RequestInit, controller?: AbortController) {
  return withAdminDeadline(async (signal) => readAdminJson<T>(
    await fetch(`${apiBaseUrl}${path}`, { ...init, signal }),
  ), controller);
}

async function requestPhoneLogin() {
  if (!canRequestPhoneLogin.value) return;
  resetPhoneLogin();
  resetEmailFallback();
  const attempt = phoneLoginAttempt;
  authLoading.value = true;
  try {
    const body = await readPublicAdmin<AdminLoginStartResponse>(
      "/api/admin-auth/login-requests",
      {
        method: "POST",
        cache: "no-store",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email: email.value.trim(),
          compactKeypad: true,
          qrApproval: true,
          deviceLabel: browserDeviceLabel(),
          browserInfo: navigator.userAgent.slice(0, 180),
        }),
      },
    );
    if (attempt !== phoneLoginAttempt) return;
    if (typeof body?.requestId !== "string" || !body.requestId || typeof body.code !== "string" ||
      !body.code || !Number.isFinite(Date.parse(body.expiresAt))) throw new Error("invalid_login_request");
    loginRequestId.value = body.requestId;
    loginCode.value = body.code;
    loginExchangeToken = typeof body.exchangeToken === "string" && body.exchangeToken.length
      ? body.exchangeToken
      : undefined;
    loginQrMatrix.value = loginExchangeToken ? readAdminSignInQr(body.qrMatrix) : undefined;
    loginExpiresAt.value = body.expiresAt;
    loginPollingIntervalSeconds.value = Math.min(30, Math.max(2, body.pollingIntervalSeconds || 2));
    loginStatus.value = "PENDING";
    startCountdown();
    startLoginPolling();
  } catch (failure) {
    if (attempt === phoneLoginAttempt) {
      authError.value = () => displayAdminError(failure, w("We could not create a phone login request. Try again in a moment."));
    }
  } finally {
    authLoading.value = false;
  }
}

function openEmailFallback() {
  resetPhoneLogin();
  emailFallbackOpen.value = true;
  authError.value = "";
  authNotice.value =
    "Use this only when you cannot approve from your SEQUO app.";
}

function resetEmailFallback() {
  stopEmailCodeTimer();
  emailFallbackOpen.value = false;
  emailCode.value = "";
  emailCodeRequested.value = false;
  emailCodeLoading.value = false;
  emailCodeRequestedAtMs.value = 0;
  emailCodeExpiresInSeconds.value = 0;
  emailCodeRetryAfterSeconds.value = 0;
}

async function requestEmailCode() {
  if (!canRequestEmailCode.value) return;
  stopLoginPolling();
  stopCountdown();
  emailCodeLoading.value = true;
  authError.value = "";
  authNotice.value = "";
  emailCode.value = "";
  try {
    const body = await readPublicAdmin<AdminEmailCodeRequestResponse>("/api/admin-auth/email-codes", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email: email.value.trim() }),
    });
    emailCodeRequested.value = true;
    emailCodeRequestedAtMs.value = Date.now();
    emailCodeExpiresInSeconds.value = Math.max(
      60,
      body.expiresInSeconds || 300,
    );
    emailCodeRetryAfterSeconds.value = Math.max(
      30,
      body.retryAfterSeconds || 60,
    );
    currentTimeMs.value = Date.now();
    authNotice.value =
      "If this account can use SEQUO Admin, a login code will arrive by email.";
    startEmailCodeTimer();
  } catch (failure) {
    authError.value = () => failure instanceof AdminRequestError && failure.status === 503
      ? w("Email sign-in is temporarily unavailable. Please contact SEQUO support.")
      : displayAdminError(failure, w("We could not send an email code. Try again in a moment."));
  } finally {
    emailCodeLoading.value = false;
  }
}

async function verifyEmailCode() {
  if (!canVerifyEmailCode.value) return;
  emailCodeLoading.value = true;
  authError.value = "";
  authNotice.value = "";
  try {
    const body = await readPublicAdmin<AdminLoginExchangeResponse>(
      "/api/admin-auth/email-codes/verify",
      {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email: email.value.trim(),
          code: emailCode.value.trim(),
          deviceId,
          ...adminDeviceMetadata(),
        }),
      },
    );
    accessToken.value = body.accessToken;
    refreshToken.value = body.refreshToken;
    persistTokens();
    resetEmailFallback();
    await verifySession();
  } catch (failure) {
    const message = failure instanceof AdminRequestError && failure.code === "device_session_conflict"
      ? "Open SEQUO Admin in a new tab, then request a new email code."
      : "We could not verify this email code. Check the code or request a new one.";
    authError.value = () => failure instanceof AdminRequestError && failure.status === 401
      ? w(message)
      : displayAdminError(failure, w(message));
  } finally {
    emailCodeLoading.value = false;
  }
}

async function startGoogleLogin() {
  if (!googleLoginReady.value || socialLoginLoading.value) return;
  socialLoginLoading.value = "GOOGLE";
  authError.value = "";
  authNotice.value = "Use social login only on a trusted computer.";
  try {
    await loadGoogleIdentityServices();
    const googleId = window.google?.accounts.id;
    if (!googleId) throw new Error("google_unavailable");
    googleId.initialize({
      client_id: googleWebClientId,
      callback: (response) => {
        void completeSocialLogin("GOOGLE", response.credential);
      },
      auto_select: false,
      cancel_on_tap_outside: true,
    });
    googleId.prompt();
    authNotice.value = "Choose the Google account allowed for SEQUO Admin.";
  } catch {
    authError.value =
      "Google login is not available right now. Use phone approval instead.";
  } finally {
    socialLoginLoading.value = "";
  }
}

async function completeSocialLogin(
  provider: SocialProvider,
  providerToken?: string,
) {
  if (!providerToken) {
    authError.value =
      "Social login could not be completed. Use phone approval instead.";
    return;
  }
  socialLoginLoading.value = provider;
  authError.value = "";
  authNotice.value = "";
  try {
    const tokens = await readPublicAdmin<AuthTokens>(`/api/auth/social/${provider}`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        token: providerToken,
        device: {
          deviceId,
          appSource: "SEQUO_ADMIN",
          ...adminDeviceMetadata(),
        },
      }),
    });
    accessToken.value = tokens.accessToken;
    refreshToken.value = tokens.refreshToken;
    persistTokens();
    await verifySession();
  } catch (failure) {
    clearSession();
    authError.value = () => displayAdminError(failure, w("Social login could not open SEQUO Admin. Use phone approval instead."));
  } finally {
    socialLoginLoading.value = "";
  }
}

function loadGoogleIdentityServices(): Promise<void> {
  if (window.google?.accounts.id) return Promise.resolve();
  if (googleScriptPromise) return googleScriptPromise;
  googleScriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("google_script_failed"));
    document.head.appendChild(script);
  });
  return googleScriptPromise;
}

function sanitizeEmailCodeInput() {
  emailCode.value = emailCode.value
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, "")
    .slice(0, 16);
}

function pasteEmailCode(event: ClipboardEvent) {
  const text = event.clipboardData?.getData("text/plain").trimStart();
  const code = text?.match(/^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{3}-[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{3}(?=$|[\s·–—])/i)?.[0];
  if (!code) return;
  event.preventDefault();
  emailCode.value = code.toUpperCase();
}

function startEmailCodeTimer() {
  stopEmailCodeTimer();
  currentTimeMs.value = Date.now();
  emailCodeTimer.value = window.setInterval(() => {
    currentTimeMs.value = Date.now();
    if (
      emailCodeRequested.value &&
      emailCodeExpiresAtMs.value <= currentTimeMs.value
    ) {
      authNotice.value = "";
      authError.value = "This email code expired. Request a new one.";
      stopEmailCodeTimer();
    }
  }, 1000);
}

function stopEmailCodeTimer() {
  if (emailCodeTimer.value) {
    window.clearInterval(emailCodeTimer.value);
    emailCodeTimer.value = null;
  }
}

function startLoginPolling() {
  stopLoginPolling();
  schedulePhonePoll();
}

function schedulePhonePoll(delayMs = 0) {
  if (!workspaceMounted || !browserOnline.value || document.visibilityState !== "visible" ||
    !hasPendingPhoneLogin.value || Date.parse(loginExpiresAt.value) <= Date.now() || loginPollRequest || loginPollTimer !== null) return;
  loginPollTimer = window.setTimeout(() => {
    loginPollTimer = null;
    void pollPhoneLoginStatus();
  }, Math.max(delayMs, loginPollRetryAt - Date.now()));
}

function stopLoginPolling() {
  if (loginPollTimer !== null) window.clearTimeout(loginPollTimer);
  loginPollTimer = null;
  loginPollRequest?.abort();
  loginPollRequest = null;
}

async function pollPhoneLoginStatus() {
  if (!hasPendingPhoneLogin.value || Date.parse(loginExpiresAt.value) <= Date.now() || exchangeInProgress.value || loginPollRequest) return;
  const attempt = phoneLoginAttempt;
  const controller = new AbortController();
  loginPollRequest = controller;
  const intervalMs = loginPollingIntervalSeconds.value * 1000;
  try {
    const body = await readPublicAdmin<AdminLoginStatusResponse>(
      `/api/admin-auth/login-requests/${encodeURIComponent(loginRequestId.value)}`,
      {
        headers: { Accept: "application/json" },
      },
      controller,
    );
    if (attempt !== phoneLoginAttempt || exchangeInProgress.value) return;
    phonePollError.value = "";
    loginPollFailures = 0;
    loginPollRetryAt = 0;
    loginStatus.value = body.status;
    loginExpiresAt.value = body.expiresAt;
    if (body.status === "APPROVED") {
      stopLoginPolling();
      stopCountdown();
      await exchangeApprovedPhoneLogin();
    }
    if (
      body.status === "REJECTED" ||
      body.status === "EXPIRED" ||
      body.status === "CONSUMED"
    ) {
      stopPhoneLoginAttempt();
      authNotice.value = "";
      authError.value =
        body.status === "REJECTED"
          ? "This login request was rejected on the phone."
          : "This sign-in request is no longer active. Start a new sign-in.";
    }
  } catch (failure) {
    if (attempt === phoneLoginAttempt && !exchangeInProgress.value && loginPollRequest === controller) {
      phonePollError.value = () => displayAdminError(failure, w("We could not check the phone approval yet."));
      if (failure instanceof AdminRequestError && [401, 403, 404, 410].includes(failure.status ?? 0)) {
        loginStatus.value = "EXPIRED";
        stopPhoneLoginAttempt();
        authNotice.value = "";
        authError.value = "This sign-in request is no longer active. Start a new sign-in.";
        return;
      }
      loginPollFailures = Math.min(loginPollFailures + 1, 8);
      loginPollRetryAt = Date.now() + pollDelay(intervalMs, 30_000, loginPollFailures,
        failure instanceof AdminRequestError ? failure.retryAfterMs : undefined);
    }
  } finally {
    if (loginPollRequest === controller) {
      loginPollRequest = null;
      if (attempt === phoneLoginAttempt) schedulePhonePoll(intervalMs);
    }
  }
}

function startCountdown() {
  stopCountdown();
  currentTimeMs.value = Date.now();
  loginCountdownTimer.value = window.setInterval(() => {
    currentTimeMs.value = Date.now();
    if (
      loginExpiresAt.value &&
      new Date(loginExpiresAt.value).getTime() <= currentTimeMs.value
    ) {
      loginStatus.value =
        loginStatus.value === "PENDING" ? "EXPIRED" : loginStatus.value;
      authNotice.value = "";
      authError.value =
        "This sign-in request is no longer active. Start a new sign-in.";
      stopPhoneLoginAttempt();
    }
  }, 1000);
}

function stopCountdown() {
  if (loginCountdownTimer.value) {
    window.clearInterval(loginCountdownTimer.value);
    loginCountdownTimer.value = null;
  }
}

function stopPhoneLoginAttempt() {
  phoneLoginAttempt++;
  loginExchangeToken = undefined;
  loginCode.value = "";
  loginQrMatrix.value = undefined;
  manualApprovalCodeOpen.value = false;
  exchangeInProgress.value = false;
  stopLoginPolling();
  stopCountdown();
  loginPollFailures = 0;
  loginPollRetryAt = 0;
  phonePollError.value = "";
}

function resetPhoneLogin() {
  stopPhoneLoginAttempt();
  authError.value = "";
  authNotice.value = "";
  loginRequestId.value = "";
  loginStatus.value = "";
  loginExpiresAt.value = "";
}

async function exchangeApprovedPhoneLogin() {
  if (!loginRequestId.value || !loginCode.value || exchangeInProgress.value)
    return;
  const attempt = phoneLoginAttempt;
  const exchangeToken = loginExchangeToken;
  const code = loginCode.value;
  loginExchangeToken = undefined;
  loginCode.value = "";
  loginQrMatrix.value = undefined;
  manualApprovalCodeOpen.value = false;
  exchangeInProgress.value = true;
  authError.value = "";
  authNotice.value = "Approval received. Opening the workspace.";
  try {
    const body = await readPublicAdmin<AdminLoginExchangeResponse>(
      `/api/admin-auth/login-requests/${encodeURIComponent(loginRequestId.value)}/exchange`,
      {
        method: "POST",
        cache: "no-store",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          code,
          exchangeToken,
          deviceId,
          ...adminDeviceMetadata(),
        }),
      },
    );
    if (attempt !== phoneLoginAttempt) return;
    accessToken.value = body.accessToken;
    refreshToken.value = body.refreshToken;
    persistTokens();
    loginStatus.value = "CONSUMED";
    authNotice.value = "";
    await verifySession();
  } catch (failure) {
    if (attempt === phoneLoginAttempt) {
      authError.value = () => displayAdminError(failure, w("Approval was received, but the workspace could not open. Start a new sign-in."));
    }
  } finally {
    if (attempt === phoneLoginAttempt) stopPhoneLoginAttempt();
  }
}

function isCancelledRead(failure: unknown) {
  return failure instanceof DOMException && failure.name === "AbortError";
}

async function loadRead<T>(
  loading: Ref<boolean>,
  error: Ref<WorkspaceMessage>,
  read: () => Promise<T>,
  apply: (data: T) => void | boolean,
  failure: string,
) {
  if (!isAuthenticated.value || loading.value) return;
  const version = sessionVersion;
  loading.value = true;
  try {
    const data = await read();
    if (version === sessionVersion) {
      error.value = "";
      if (apply(data) !== false) lastUpdatedAt.value = new Date();
    }
  } catch (cause) {
    if (version === sessionVersion && !isCancelledRead(cause)) {
      error.value = () => displayAdminError(cause, w(failure));
    }
  } finally {
    if (version === sessionVersion) loading.value = false;
  }
}

function loadOrders() {
  return loadRead(
    ordersLoading,
    ordersError,
    () => readOrderQueue(apiRequest, { view: "all", page: 0 }),
    (page) => {
      dashboardOrders.value = page;
      overviewOrderDeadline.value = localDeadline(page.nextDeadlineAt, page.evaluatedAt);
      ordersLoaded.value = true;
    },
    "Could not load orders. Refresh to try again.",
  );
}

async function loadDirectory<T>(
  directory: keyof typeof directoryRequests,
  filters: DirectoryFilters,
  loading: Ref<boolean>,
  error: Ref<WorkspaceMessage>,
  apply: (data: AdminDirectoryPage<T>) => void,
) {
  if (!isAuthenticated.value) return;
  const version = sessionVersion;
  const request = ++directoryRequests[directory];
  const isCurrent = () => version === sessionVersion && request === directoryRequests[directory];
  loading.value = true;
  try {
    const data = await readAdminDirectory<T>(directory, filters, (path) => apiRequest(path));
    if (isCurrent()) {
      apply(data);
      directoryLoaded.value[directory] = true;
      error.value = "";
      lastUpdatedAt.value = new Date();
    }
  } catch (failure) {
    if (isCurrent() && !isCancelledRead(failure)) {
      error.value = () => displayAdminError(failure, w(directory === "users"
        ? "Could not load users. Refresh to try again."
        : "Could not load merchants. Refresh to try again."));
    }
  } finally {
    if (isCurrent()) loading.value = false;
  }
}

function loadMerchants(page = merchantPage.value) {
  return loadDirectory<MerchantShopSummary>("merchants", { query: merchantSearch.value, page },
    merchantsLoading, merchantsError, (data) => {
      if (!selectedMerchantId.value && data.page === merchantPage.value) selectedMerchantId.value = selectedMerchant.value?.id ?? "";
      adminMerchants.value = data.items;
      merchantPage.value = data.page;
      moreMerchants.value = data.hasNext;
    });
}

function loadUsers(page = userPage.value) {
  return loadDirectory<AdminUserRow>("users", {
    query: userSearch.value, page, role: userRoleFilter.value,
    group: userGroup.value, state: userStateFilter.value, includeCounts: true,
  }, usersLoading, usersError, (data) => {
    adminUsers.value = data.items;
    if (!data.items.some(user => user.id === selectedUserId.value)) selectedUserId.value = data.items[0]?.id ?? "";
    userCounts.value = data.counts;
    userPage.value = data.page;
    moreUsers.value = data.hasNext;
  });
}

watch([userSearch, userRoleFilter, userGroup, userStateFilter], ([query, , , state], [previousQuery, , , previousState], onCleanup) => {
  userPage.value = 0;
  if (query !== previousQuery || state !== previousState) userCounts.value = undefined;
  directoryRequests.users++;
  adminUsers.value = [];
  directoryLoaded.value.users = false;
  moreUsers.value = false;
  usersError.value = "";
  usersLoading.value = activeSection.value === "users" && isAuthenticated.value;
  if (!usersLoading.value) return;
  const timer = window.setTimeout(() => void loadUsers(0), 250);
  onCleanup(() => window.clearTimeout(timer));
});

watch(merchantSearch, (_, __, onCleanup) => {
  merchantPage.value = 0;
  directoryRequests.merchants++;
  adminMerchants.value = [];
  directoryLoaded.value.merchants = false;
  moreMerchants.value = false;
  merchantsError.value = "";
  merchantsLoading.value = activeSection.value === "merchants" && isAuthenticated.value;
  if (!merchantsLoading.value) return;
  const timer = window.setTimeout(() => void loadMerchants(0), 250);
  onCleanup(() => window.clearTimeout(timer));
});

function loadDashboard() {
  void loadOrders();
  return loadDashboardSummary();
}

function loadDashboardSummary() {
  return loadRead(
    dashboardLoading,
    dashboardError,
    () =>
      Promise.allSettled([
        apiRequest<AdminOverview>("/api/admin/web/overview"),
        apiRequest<AdminOperationsSnapshot>("/api/admin/monitoring/operations"),
      ]),
    ([overview, snapshot]) => {
      if (overview.status === "fulfilled") dashboardOverview.value = overview.value;
      if (snapshot.status === "fulfilled") applyOperationsSnapshot(snapshot.value);
      const errors: Array<() => string> = [];
      if (overview.status === "rejected" && !isCancelledRead(overview.reason)) errors.push(() => displayAdminError(overview.reason,
        t("Order totals are unavailable. Try refreshing.", "Les totaux des commandes sont indisponibles. Essayez d’actualiser.")));
      if (snapshot.status === "rejected" && !isCancelledRead(snapshot.reason)) errors.push(() => displayAdminError(snapshot.reason,
        t("The operations summary is unavailable. Try refreshing.", "Le récapitulatif opérationnel est indisponible. Essayez d’actualiser.")));
      dashboardError.value = errors.length ? () => [...new Set(errors.map(display => display()))].join(" ") : "";
      return overview.status === "fulfilled" || snapshot.status === "fulfilled";
    },
    "Could not load dashboard data. Refresh to try again.",
  );
}

function loadPreparationQueue() {
  return loadRead(
    dashboardLoading,
    dashboardError,
    () => apiRequest<AdminOperationsSnapshot>("/api/admin/monitoring/operations"),
    applyOperationsSnapshot,
    "Could not load the preparation queue. Refresh to try again.",
  );
}

function applyOperationsSnapshot(snapshot: AdminOperationsSnapshot) {
  dashboardSnapshot.value = snapshot;
  const count = snapshot.returnBottlenecks?.returnsAwaitingInspection;
  if (typeof count === "number" && Number.isSafeInteger(count) && count >= 0) {
    returnInspectionRequest++;
    returnInspectionCount.value = count;
  }
}

async function loadReturnInspectionCount() {
  const request = ++returnInspectionRequest;
  try {
    const { awaitingInspection } = await apiRequest<{ awaitingInspection: number }>("/api/admin/web/returns/inspection-count");
    if (request === returnInspectionRequest && Number.isSafeInteger(awaitingInspection) && awaitingInspection >= 0) {
      returnInspectionCount.value = awaitingInspection;
    }
  } catch {
    // Keep the last confirmed count during an unavailable read.
  }
}

async function loadSection(section: AdminReadSection) {
  const request = ++sectionRequest;
  if (loadedSection.value !== section) {
    loadedSection.value = null;
    sectionGroups.value = [];
    sectionError.value = "";
  }
  sectionLoading.value = true;
  try {
    const groups = await readAdminSection(section, apiRequest);
    if (request === sectionRequest) {
      loadedSection.value = section;
      sectionGroups.value = groups;
      sectionError.value = "";
    }
  } catch (failure) {
    if (request === sectionRequest && !isCancelledRead(failure)) {
      sectionError.value = () => displayAdminError(failure, w("Could not load this section. Refresh to try again."));
    }
  } finally {
    if (request === sectionRequest) sectionLoading.value = false;
  }
}

async function apiRequest<T>(
  path: string,
  retryAfterRefresh = true,
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE" = "GET",
  body?: unknown,
  decode: (response: Response) => Promise<T> = readAdminJson<T>,
  accept = "application/json",
): Promise<T> {
  const version = sessionVersion;
  const token = accessToken.value;
  if (!token.trim()) throw new AdminRequestError(401, "unauthenticated");
  const multipart = body instanceof FormData;
  const controller = new AbortController();
  const read = method === "GET";
  const retryBackgroundRead = read ? retryLiveRead : undefined;
  if (read) workspaceReads.add(controller);
  else workspaceWrites++;
  try {
    const result = await withAdminDeadline(async (signal) => {
      const response = await fetch(`${apiBaseUrl}${path}`, {
        method,
        signal,
        cache: "no-store",
        headers: {
          Accept: accept,
          Authorization: `Bearer ${token}`,
          ...(body === undefined || multipart ? {} : { "Content-Type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: multipart ? body as FormData : JSON.stringify(body) }),
      });
      if (version !== sessionVersion) throw new Error("session_changed");
      if (response.status === 401 && retryAfterRefresh && refreshToken.value) {
        const refreshed = token !== accessToken.value || (await refreshSession());
        signal.throwIfAborted();
        if (version !== sessionVersion) throw new Error("session_changed");
        if (refreshed) return apiRequest<T>(path, false, method, body, decode, accept);
      }
      if (response.status === 401) {
        clearSession();
        authError.value = "Your session ended. Please sign in again.";
      } else if (response.status === 403) {
        const diagnostic = await inspectForbiddenSession(async () => {
          const check = await fetch(`${apiBaseUrl}/api/auth/me`, {
            signal,
            cache: "no-store",
            headers: { Accept: "application/json", Authorization: `Bearer ${accessToken.value}` },
          });
          return { status: check.status, user: check.ok ? await check.json() : undefined };
        }, async () => token !== accessToken.value || await refreshSession(), retryAfterRefresh && Boolean(refreshToken.value));
        signal.throwIfAborted();
        if (version !== sessionVersion) throw new Error("session_changed");
        if (diagnostic === "retry") return apiRequest<T>(path, false, method, body, decode, accept);
        if (diagnostic === "unavailable") throw new AdminRequestError(undefined, undefined, responseRequestId(response));
        if (diagnostic === "ended" || diagnostic === "not_admin") {
          clearSession();
          authError.value = diagnostic === "ended"
            ? "Your session ended. Please sign in again."
            : "This account is not allowed to use SEQUO Admin.";
        }
      }
      const data = response.status === 204 ? (undefined as T) : await decode(response);
      signal.throwIfAborted();
      if (version !== sessionVersion) throw new Error("session_changed");
      return data;
    }, controller);
    if (read && version === sessionVersion && workspaceFailures && Date.now() >= workspaceRetryAt) resetWorkspaceBackoff();
    return result;
  } catch (failure) {
      if (read && version === sessionVersion && browserOnline.value && isTemporaryAdminFailure(failure)) {
      recordWorkspaceFailure(failure);
      retryBackgroundRead?.();
    }
    throw failure;
  } finally {
    if (read) workspaceReads.delete(controller);
    else workspaceWrites--;
  }
}

async function readProductLibraryPhoto(path: string): Promise<Blob> {
  return apiRequest<Blob>(path, true, 'GET', undefined, async response => {
    if (!response.ok) return readAdminJson<Blob>(response)
    if (response.headers.get('Content-Type')?.split(';')[0]?.trim() !== 'image/jpeg') {
      throw new AdminDisplayError('The photo is unavailable.', 'La photo est indisponible.')
    }
    const image = await response.blob()
    if (image.size < 1 || image.size > 8 * 1024 * 1024) {
      throw new AdminDisplayError('The photo is unavailable.', 'La photo est indisponible.')
    }
    return image
  }, 'image/jpeg')
}

async function requestDeliveryIncidentPhoto(missionId: string, photo: DeliveryIncidentPhotoEvidence): Promise<Blob> {
  if (!hasAdminAccess(currentUser.value?.roles ?? [])) throw new AdminRequestError(403);
  return apiRequest(deliveryIncidentPhotoUrl(missionId, photo.id), true, 'GET', undefined,
    response => readDeliveryIncidentPhoto(response, photo), 'image/jpeg');
}

async function fetchRiderReviewAttachment(applicationId: string, attachment: RiderReviewAttachment): Promise<Blob> {
  return apiRequest(riderReviewAttachmentUrl(applicationId, attachment.id), true, 'GET', undefined,
    response => readRiderReviewAttachment(response, attachment), attachment.contentType);
}

async function downloadPartnerEvidence(applicationId: string, attachment: RiderReviewAttachment): Promise<Blob> {
  if (!partnerReviewerId.value || (!partnerEntry.value && activeSection.value !== 'kyc-verification')) {
    throw new AdminRequestError(403);
  }
  return fetchRiderReviewAttachment(applicationId, attachment);
}

async function downloadPayoutIdentityPhoto(applicationId: string, attachment: RiderReviewAttachment): Promise<Blob> {
  if (!canManagePersonnel(currentUser.value?.roles ?? []) || attachment.photoKind !== 'IDENTITY_PHOTO') {
    throw new AdminRequestError(403);
  }
  return fetchRiderReviewAttachment(applicationId, attachment);
}

async function refreshSession(): Promise<boolean> {
  const version = sessionVersion;
  if (refreshInFlight) {
    const refreshed = await refreshInFlight;
    return version === sessionVersion && refreshed !== null;
  }
  const token = refreshToken.value;
  refreshInFlight = (async () => {
    try {
      const tokens = await withAdminDeadline(async (signal) => {
        const response = await fetch(`${apiBaseUrl}/api/auth/refresh`, {
          method: "POST",
          signal,
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ refreshToken: token, deviceId }),
        });
        if ([400, 401, 403].includes(response.status)) return null;
        const data = await readAdminJson<AuthTokens>(response);
        if (typeof data?.accessToken !== "string" || !data.accessToken ||
            typeof data.refreshToken !== "string" || !data.refreshToken) throw new AdminRequestError();
        return data;
      });
      if (tokens && version === sessionVersion) {
        accessToken.value = tokens.accessToken;
        refreshToken.value = tokens.refreshToken;
        persistTokens();
      }
      return tokens;
    } finally {
      if (version === sessionVersion) refreshInFlight = null;
    }
  })();
  const refreshed = await refreshInFlight;
  return version === sessionVersion && refreshed !== null;
}

async function signOut() {
  const savedToken = refreshToken.value;
  const pendingRefresh = refreshInFlight;
  clearSession();
  const version = sessionVersion;
  const signedOut = "You have signed out.";
  authNotice.value = signedOut;
  const tokenToRevoke = (await pendingRefresh?.catch(() => null))?.refreshToken ?? savedToken;
  if (tokenToRevoke) {
    const response = await withAdminDeadline((signal) => fetch(`${apiBaseUrl}/api/auth/logout`, {
      method: "POST",
      signal,
      keepalive: true,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ refreshToken: tokenToRevoke }),
    })).catch(() => undefined);
    if (!response?.ok && version === sessionVersion && authNotice.value === signedOut && !accessToken.value) {
      authNotice.value = "";
      authError.value = () => t(
        "You signed out of this tab. The server could not confirm that the session ended.",
        "Vous êtes déconnecté de cet onglet. Le serveur n’a pas pu confirmer la fin de la session.",
      );
    }
  }
}

function formatCount(value: number): string {
  return value.toLocaleString(t("en-US", "fr-FR"), { maximumFractionDigits: 0 });
}

function formatAmount(value: number, englishLocale?: string): string {
  return value.toLocaleString(t(englishLocale ?? "en-US", "fr-FR"));
}

function humanize(value?: string | null): string {
  if (!value) return w("Not available");
  const specialLabels: Record<string, string> = {
    ADMIN: "Operations (support included)",
    STAFF_MANAGER: "Staff manager",
    SUPER_ADMIN: "Owner",
    SUPPORT_AGENT: "Legacy support (read only)",
  };
  return Object.hasOwn(specialLabels, value)
    ? w(specialLabels[value]!)
    : formatAdminCode(value, adminLanguage.value);
}

function persistTokens() {
  sessionStorage.setItem("sequo_admin_access_token", accessToken.value);
  if (refreshToken.value) {
    sessionStorage.setItem("sequo_admin_refresh_token", refreshToken.value);
  } else {
    sessionStorage.removeItem("sequo_admin_refresh_token");
  }
}

function clearSession() {
  sessionVersion++;
  stopLiveFallback();
  stopSessionRenewal();
  stopWorkspaceReads();
  resetWorkspaceBackoff();
  dashboardQueue.value = null;
  localFixtureTarget.value = null;
  commandOpen.value = false;
  mobileNavOpen.value = false;
  lastUpdatedAt.value = null;
  sectionRequest++;
  loadedSection.value = null;
  refreshInFlight = null;
  dashboardOverview.value = null;
  dashboardSnapshot.value = null;
  returnInspectionRequest++;
  returnInspectionCount.value = undefined;
  adminUsers.value = [];
  selectedUserId.value = "";
  adminMerchants.value = [];
  userPage.value = 0;
  merchantPage.value = 0;
  moreUsers.value = false;
  moreMerchants.value = false;
  userSearch.value = "";
  userRoleFilter.value = "ALL";
  userGroup.value = "all";
  userStateFilter.value = "all";
  userCounts.value = undefined;
  merchantSearch.value = "";
  dashboardOrders.value = undefined;
  overviewOrderDeadline.value = undefined;
  overviewSelection.value = undefined;
  overviewRailTab.value = "attention";
  ordersLoaded.value = false;
  directoryLoaded.value = { users: false, merchants: false };
  selectedMerchantId.value = "";
  sectionGroups.value = [];
  workspaceLayer.value = null;
  workspaceReturnFocus = null;
  for (const loading of [
    dashboardLoading,
    usersLoading,
    merchantsLoading,
    ordersLoading,
    sectionLoading,
  ]) {
    loading.value = false;
  }
  for (const error of [
    dashboardError,
    usersError,
    merchantsError,
    ordersError,
    sectionError,
  ]) {
    error.value = "";
  }
  resetPhoneLogin();
  resetEmailFallback();
  accessToken.value = "";
  refreshToken.value = "";
  currentUser.value = null;
  sessionStorage.removeItem("sequo_admin_access_token");
  sessionStorage.removeItem("sequo_admin_refresh_token");
  sessionStorage.removeItem(deviceIdStorageKey);
  deviceId = getOrCreateDeviceId();
  Object.keys(sessionStorage)
    .filter(
      (key) =>
        key.startsWith("sequo_return_pending:") ||
        key.startsWith("sequo_commission_pending:") ||
        key.startsWith("sequo_admin_control_pending:") ||
        key.startsWith("sequo_catalog_options_pending:") ||
        key.startsWith("sequo_store_pending:") ||
        key.startsWith("sequo_admin_enrollment_pending:") ||
        key.startsWith("sequo_relay_admin_pending:") ||
        key.startsWith("sequo_cooperative_pending:"),
    )
    .forEach((key) => sessionStorage.removeItem(key));
}

function formatRemainingTime(remainingMs: number): string {
  if (remainingMs <= 0) return "";
  const totalSeconds = Math.ceil(remainingMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function getOrCreateDeviceId(): string {
  const existing = sessionStorage.getItem(deviceIdStorageKey);
  if (existing) return existing;
  // Only an existing tab session can still be bound to the old shared ID.
  const hasSavedTokens = Boolean(
    sessionStorage.getItem("sequo_admin_access_token")?.trim() ||
      sessionStorage.getItem("sequo_admin_refresh_token")?.trim(),
  );
  const legacy = hasSavedTokens ? localStorage.getItem(deviceIdStorageKey) : null;
  const id = legacy || `sequo-admin-web-${crypto.randomUUID()}`;
  sessionStorage.setItem(deviceIdStorageKey, id);
  return id;
}

function browserDeviceLabel(): string {
  const platform = navigator.platform || "computer";
  return `Admin web on ${platform}`.slice(0, 80);
}

function adminDeviceMetadata() {
  return {
    deviceLabel: browserDeviceLabel(),
    browserInfo: navigator.userAgent.slice(0, 180),
  };
}

// Workspace presentation state never grants API access.
const developmentAccess = ref(false);
const developmentLoading = ref(false);
const mobileNavOpen = ref(false);
const commandOpen = ref(false);
const commandQuery = ref("");
const commandSearchInput = ref<HTMLInputElement | null>(null);
const partnerOnboarding = ref<InstanceType<typeof PartnerOnboardingPanel> | null>(null);
const partnerSections: Partial<Record<SectionId, { kind: PartnerKind; label: string; icon: string }>> = {
  merchants: { kind: "VENDOR", label: "Add merchant", icon: "storefront" },
  riders: { kind: "RIDER", label: "Add rider", icon: "riders" },
  relay: { kind: "HUB", label: "Add hub", icon: "inventory_2" },
};
const partnerEntry = computed(() => partnerSections[activeSection.value]);
const canManagePartnerPersonnel = computed(() => Boolean(currentUser.value?.active && canManagePersonnel(currentUser.value.roles)));
const canEditPersonnelProfiles = computed(() => Boolean(currentUser.value?.active && isOwner(currentUser.value.roles)));
const partnerReviewerId = computed(() => canManagePartnerPersonnel.value ? currentUser.value?.id ?? null : null);
const pendingApplications = ref<Partial<Record<PartnerKind, number>>>({});
const partnerApplicationChangesAvailable = ref(false);
let pendingApplicationsRequest = 0;

function pendingApplicationCount(kind?: PartnerKind): number {
  const count = kind ? pendingApplications.value[kind] : undefined;
  return count !== undefined && Number.isSafeInteger(count) && count > 0 ? count : 0;
}

function pendingApplicationDescription(kind: PartnerKind, count: number): string {
  const formattedCount = formatCount(count);
  const kindLabel = kind === "HUB"
    ? t("hub", "point relais")
    : kind === "RIDER" ? t("rider", "livreur") : t("merchant", "commerçant");
  return t(
    `${formattedCount} pending ${kindLabel} ${count === 1 ? "application" : "applications"}`,
    `${formattedCount} ${count === 1 ? "candidature" : "candidatures"} de ${kindLabel} en attente`,
  );
}

async function loadPendingApplications() {
  const reviewerId = partnerReviewerId.value;
  if (!reviewerId) return;
  const request = ++pendingApplicationsRequest;
  try {
    const counts = await apiRequest<Record<PartnerKind, number> & { changesAvailable?: boolean }>(
      "/api/admin/web/partner-applications/pending-counts",
    );
    if (request !== pendingApplicationsRequest || reviewerId !== partnerReviewerId.value ||
        !partnerKinds.every(kind => Number.isSafeInteger(counts?.[kind]) && counts[kind] >= 0)) return;
    pendingApplications.value = counts;
    if (counts.changesAvailable === true && !partnerApplicationChangesAvailable.value) {
      partnerApplicationChangesAvailable.value = true;
      // The first read may finish before the subscription is in place.
      if (workspaceRealtime?.subscribeToPartnerApplications()) queuePartnerApplicationRefresh(partnerKinds);
    }
  } catch {
    // Keep the last server-confirmed count until the next refresh.
  }
}

watch([partnerReviewerId, partnerEntry], ([reviewerId, entry], [previousReviewer]) => {
  if (reviewerId !== previousReviewer) {
    pendingApplicationsRequest++;
    pendingApplications.value = {};
    partnerApplicationChangesAvailable.value = false;
    pendingPartnerApplicationKinds.clear();
  }
  if (reviewerId && (entry || reviewerId !== previousReviewer)) queuePartnerApplicationRefresh(partnerKinds);
});
const unreadNotifications = ref(0);
const orderAttentionCount = ref(0);
const orderAttentionDeadline = ref<string>();
const orderAttentionRefreshKey = ref(0);
let orderAttentionRequest = 0;
let orderAttentionLoaded = false;
const notificationBadgeCount = computed(() => unreadNotifications.value + orderAttentionCount.value);
const notificationDescriptions = computed(() => [
  unreadNotifications.value ? "unread-notifications" : "",
  orderAttentionCount.value ? "order-attention-notifications-count" : "",
].filter(Boolean).join(" ") || undefined);
const orderAttentionDescription = computed(() => {
  const count = orderAttentionCount.value;
  return t(
    `${formatCount(count)} ${count === 1 ? "order needs" : "orders need"} attention`,
    `${formatCount(count)} ${count === 1 ? "commande à traiter" : "commandes à traiter"}`,
  );
});

async function loadOrderAttentionCount() {
  const session = sessionVersion;
  const request = ++orderAttentionRequest;
  try {
    const status = await apiRequest<{ attentionCount: number; evaluatedAt: string; nextDeadlineAt: string | null }>(
      "/api/admin/web/orders/attention-count",
    );
    if (session !== sessionVersion || request !== orderAttentionRequest ||
        !Number.isSafeInteger(status?.attentionCount) || status.attentionCount < 0) return;
    orderAttentionLoaded = true;
    orderAttentionCount.value = status.attentionCount;
    orderAttentionDeadline.value = localDeadline(status.nextDeadlineAt, status.evaluatedAt);
  } catch {
    // Keep the last confirmed count until the next successful read.
  }
}
useVisibleDeadline(
  () => [orderAttentionDeadline.value],
  () => queueLiveWorkspaceRefresh(["ORDERS"]),
  () => isAuthenticated.value && browserOnline.value,
);
const notificationsAvailable = ref(false);
const testNotificationsEnabled = ref(false);
const sendingTestNotification = ref(false);
const testNotificationNotice = ref<WorkspaceMessage>("");
let unreadNotificationRequest = 0;

const unreadNotificationDescription = computed(() => {
  const count = unreadNotifications.value;
  return t(
    `${formatCount(count)} unread ${count === 1 ? "notification" : "notifications"}`,
    `${formatCount(count)} ${count === 1 ? "notification non lue" : "notifications non lues"}`,
  );
});

async function loadUnreadNotifications() {
  const session = sessionVersion;
  const request = ++unreadNotificationRequest;
  try {
    const status = await apiRequest<{ unreadCount: number; testEnabled: boolean }>("/api/admin/web/notifications/unread-count");
    if (session !== sessionVersion || request !== unreadNotificationRequest ||
        !Number.isSafeInteger(status?.unreadCount) || status.unreadCount < 0) return;
    unreadNotifications.value = status.unreadCount;
    testNotificationsEnabled.value = status.testEnabled === true;
    if (!notificationsAvailable.value) {
      notificationsAvailable.value = true;
      // Read once more if the inbox subscribed after the initial count request.
      if (workspaceRealtime?.subscribeToNotifications()) queueNotificationRefresh();
    }
  } catch {
    // Keep the last confirmed count until the next event or manual refresh.
  }
}

async function sendTestNotification() {
  if (!testNotificationsEnabled.value || !browserOnline.value || sendingTestNotification.value) return;
  const session = sessionVersion;
  sendingTestNotification.value = true;
  testNotificationNotice.value = "";
  try {
    await apiRequest<void>("/api/admin/web/notifications/test", true, "POST");
    if (session !== sessionVersion) return;
    testNotificationNotice.value = () => liveConnected.value
      ? t("Test notification sent to your inbox.", "Notification de test envoyée dans votre boîte de réception.")
      : t("Test notification sent. Use Refresh to check your inbox.",
        "Notification de test envoyée. Actualisez pour la voir dans votre boîte de réception.");
  } catch (failure) {
    if (session === sessionVersion) {
      testNotificationNotice.value = () => displayAdminError(failure,
        t("Could not send the test notification.", "Impossible d’envoyer la notification de test."));
    }
  } finally {
    if (session === sessionVersion) sendingTestNotification.value = false;
  }
}

const controlRefreshKey = ref(0);
const serviceControls = ref<InstanceType<typeof OperationsControlPanel> | null>(
  null,
);
const merchantLibraryOffer = ref<InstanceType<typeof MerchantSupportLibraryOffer>>();
const catalogRiderRecord = ref<InstanceType<typeof CatalogRiderRecord>>();
const catalogWorkspace = ref<InstanceType<typeof AdminCatalogWorkspace>>();
const groupedDeliveries = ref<InstanceType<typeof ConsolidationPanel>>();
const deliveryQueue = ref<InstanceType<typeof DeliveryQueue>>();
const liveFleetWorkspace = ref<InstanceType<typeof LiveFleetWorkspace>>();
const incidentQueueWorkspace = ref<InstanceType<typeof IncidentQueueWorkspace>>();
const kycWorkspace = ref<InstanceType<typeof KycVerificationWorkspace>>();
const riderRoster = ref<InstanceType<typeof RiderRoster>>();
const partnerApplicationsWorkspace = ref<InstanceType<typeof PartnerApplicationsWorkspace>>();
const riderSettlementWorkspace = ref<InstanceType<typeof RiderSettlementWorkspace>>();
const ordersWorkspace = ref<InstanceType<typeof AdminOrdersWorkspace>>();
const recordOperations = ref<InstanceType<typeof RecordOperationsWorkspace>>();
const commissionOverrides = ref<InstanceType<typeof CommissionOverridePanel>>();
const relayAdministration = ref<InstanceType<typeof RelayAdministrationPanel> | null>(null);
const workspaceWorking = computed(() => Boolean(
  serviceControls.value?.working || merchantLibraryOffer.value?.working || catalogRiderRecord.value?.working || groupedDeliveries.value?.busy || commissionOverrides.value?.busy ||
  relayAdministration.value?.handoffWorking,
));
const lastUpdatedAt = ref<Date | null>(null);
const lastSyncLabel = computed(() => {
  if (!lastUpdatedAt.value) return t("Waiting for updates", "En attente de données");
  const time = lastUpdatedAt.value.toLocaleTimeString(t("en-US", "fr-FR"), {
    hour: "2-digit", minute: "2-digit",
  });
  return t(`Last synced ${time}`, `Dernière actualisation à ${time}`);
});
const lastApiReadLabel = computed(() => lastUpdatedAt.value
  ? t(`API · ${lastSyncLabel.value}`, `API · ${lastSyncLabel.value}`)
  : t("Waiting for API data", "En attente des données de l’API"));
const LiveFallbackMs = 90_000;
const WorkspaceStaleAfterMs = 60_000;
let liveFallbackTimer: number | undefined;
let workspaceHiddenAt: number | undefined;
let sessionRenewalTimer: number | undefined;
let workspaceFailures = 0;
let workspaceRetryAt = 0;
let workspaceRetryAfterAt = 0;
const workspaceConnectionError = ref<WorkspaceMessage>("");
const LiveRefreshBatchMs = 160;
const liveAreas = new Set<AdminOperationsArea>(adminOperationsAreas);
const pendingLiveAreas = new Set<AdminOperationsArea>();
const pendingPartnerApplicationKinds = new Set<PartnerKind>();
let liveRefreshTimer: number | undefined;
let liveSubscriptionStarted = false;
let pendingWorkspaceCatchup = false;
let pendingNotificationRefresh = false;
let pendingReturnsBadge = false;
const liveConnected = ref(false);
const liveUrl = adminOperationsWebSocketUrl(apiBaseUrl, window.location.origin);
const workspaceRealtime = liveUrl ? createAdminOperationsRealtime({
  url: liveUrl,
  token: () => accessToken.value,
  isVisible: () => document.visibilityState === "visible",
  onSubscribed: () => {
    liveConnected.value = true;
    stopLiveFallback();
    if (liveSubscriptionStarted) {
      void refreshWorkspaceCapabilities();
      queueWorkspaceCatchup();
    } else {
      if (visibleOperationsRefresh(liveAreas)) queueLiveWorkspaceRefresh(liveAreas);
      queueNotificationRefresh();
      if (partnerApplicationChangesAvailable.value) queuePartnerApplicationRefresh(partnerKinds);
    }
    liveSubscriptionStarted = true;
  },
  onDisconnected: () => { liveConnected.value = false; },
  onAreas: queueLiveWorkspaceRefresh,
  notificationsAvailable: () => notificationsAvailable.value,
  onNotificationsChanged: queueNotificationRefresh,
  partnerApplicationChangesAvailable: () => Boolean(partnerReviewerId.value && partnerApplicationChangesAvailable.value),
  onPartnerApplicationsChanged: queuePartnerApplicationRefresh,
}) : null;
const liveAccount = computed(() => isAuthenticated.value ? currentUser.value?.id ?? "" : "");
const {
  loading: workspaceCapabilitiesLoading,
  refresh: refreshWorkspaceCapabilities,
  supports: supportsWorkspaceFeature,
} = useWorkspaceCapabilities(liveAccount, browserOnline, apiRequest);
const workspaceFeaturesBySection: Partial<Record<SectionId, WorkspaceFeature>> = {
  "live-map": "live-map",
  incidents: "incidents",
  "kyc-verification": "kyc-verification",
  settlements: "settlements",
};
function isWorkspaceFeatureAvailable(section: SectionId) {
  const feature = workspaceFeaturesBySection[section];
  return !feature || supportsWorkspaceFeature(feature);
}
watch([liveAccount, accessToken], ([account, token], [previousAccount, previousToken]) => {
  if (account !== previousAccount) {
    pauseWorkspaceRealtime();
    liveSubscriptionStarted = false;
    pendingLiveAreas.clear();
    pendingPartnerApplicationKinds.clear();
    pendingWorkspaceCatchup = false;
    pendingNotificationRefresh = Boolean(account);
    pendingReturnsBadge = Boolean(account);
    unreadNotificationRequest++;
    unreadNotifications.value = 0;
    orderAttentionRequest++;
    orderAttentionLoaded = false;
    orderAttentionCount.value = 0;
    orderAttentionDeadline.value = undefined;
    notificationsAvailable.value = false;
    testNotificationsEnabled.value = false;
    sendingTestNotification.value = false;
    testNotificationNotice.value = "";
    workspaceHiddenAt = undefined;
    stopLiveFallback();
  }
  if (!account || !workspaceMounted || !browserOnline.value) return;
  if (account === previousAccount && token !== previousToken) workspaceRealtime?.reconnect();
  else workspaceRealtime?.start();
  scheduleLiveWorkspaceRefresh();
}, { flush: "sync" });
watch([liveAccount, accessToken, refreshToken], () => scheduleSessionRenewal(), { flush: "post" });
watch([liveAccount, liveConnected, browserOnline, () => Boolean(visibleOperationsRefresh(liveAreas))],
  scheduleLiveFallback, { flush: "post" });
const visibleSections = computed(() => sections.filter(section =>
  isWorkspaceFeatureAvailable(section.id) &&
    (section.id !== "kyc-verification" || Boolean(partnerReviewerId.value)),
));
const navigationGroups = computed(() =>
  [
    {
      label: "Operations",
      ids: ["dashboard", "live-map", "orders", "deliveries", "relay", "returns", "incidents"],
    },
    {
      label: "Network",
      ids: ["merchants", "catalog", "riders", "users", "cooperatives"],
    },
    {
      label: "Commerce",
      ids: ["settlements", "payments", "commissions", "negotiations", "benefits"],
    },
    { label: "Administration", ids: ["notifications", "audit", "settings", "kyc-verification"] },
  ].map((group) => ({
    label: group.label,
    items: group.ids
      .map((id) => visibleSections.value.find((section) => section.id === id)!)
      .filter(Boolean),
  })),
);
const commandResults = computed(() =>
  visibleSections.value.filter((section) =>
    `${w(section.label)} ${w(section.description)} ${section.label} ${section.description}`
      .toLowerCase()
      .includes(commandQuery.value.trim().toLowerCase()),
  ),
);
const userInitials = computed(() =>
  (currentUser.value?.displayName || currentUser.value?.email || "SEQUO Admin")
    .split(/[\s@]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join(""),
);
const todayLabel = computed(() =>
  new Intl.DateTimeFormat(t("en-GB", "fr-FR"), {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date()),
);
const isLegacyDataSection = computed(() =>
  [
    "commissions",
  ].includes(activeSection.value),
);
const activeLoading = computed(() =>
  activeSection.value === "dashboard"
    ? dashboardLoading.value || ordersLoading.value
    : activeSection.value === "live-map"
      ? liveFleetWorkspace.value?.loading ?? false
      : activeSection.value === "orders"
        ? dashboardQueue.value === "merchant-preparation" ? dashboardLoading.value : ordersWorkspace.value?.loading ?? false
        : activeSection.value === "merchants"
          ? merchantsLoading.value
          : activeSection.value === "users"
            ? usersLoading.value
            : activeSection.value === "incidents"
              ? incidentQueueWorkspace.value?.loading ?? false
              : activeSection.value === "kyc-verification"
                ? kycWorkspace.value?.loading ?? false
                : activeSection.value === "settlements"
                  ? riderSettlementWorkspace.value?.loading ?? false
                  : sectionLoading.value,
);
const workspaceRefreshNotice = computed(() => {
  if (!browserOnline.value) return t(
    "You’re offline. Reconnect to load new data.",
    "Vous êtes hors ligne. Reconnectez-vous pour charger les nouvelles données.",
  );
  const section = activeSection.value;
  const layer = workspaceLayer.value?.kind;
  const staleSection = loadedSection.value === section && sectionError.value;
  const staleOrders = ordersLoaded.value && ordersError.value;
  const staleDashboard = (dashboardOverview.value || dashboardSnapshot.value) && dashboardError.value;
  const stale = layer === "reports" || layer === "merchant-payouts" ? staleSection
    : layer ? false
      : section === "dashboard" ? staleDashboard || staleOrders
        : section === "orders" ? (dashboardQueue.value === "merchant-preparation" ? staleDashboard : ordersWorkspace.value?.stale)
          : section === "users" ? directoryLoaded.value.users && usersError.value
            : section === "merchants" ? directoryLoaded.value.merchants && merchantsError.value
              : staleSection;
  return stale ? t("Couldn’t refresh. Showing the last loaded data.", "Actualisation impossible. Les dernières données chargées restent affichées.")
    : messageText(workspaceConnectionError.value);
});
const overviewKpis = computed(() => {
  const snapshot = dashboardSnapshot.value;
  return [
    {
      label: w("Total orders"), icon: "receipt_long",
      value: formatKnownCount(dashboardOverview.value?.totals?.orders),
      detail: w("Total orders visible to the admin team"),
    },
    {
      label: w("Active deliveries"), icon: "local_shipping",
      value: formatKnownCount(snapshot?.deliveryCapacity?.activeMissions),
      detail: t("Deliveries underway or needing attention", "Livraisons en cours ou à traiter"),
    },
    {
      label: w("Merchant packages waiting"), icon: "package_2",
      value: formatKnownCount(snapshot?.merchantFulfillment?.sellerBacklog),
      detail: `${formatKnownCount(snapshot?.merchantFulfillment?.readyForPickup)} ${t("ready for pickup", "prêts pour la collecte")}`,
    },
    {
      label: w("Returns awaiting handoff"), icon: "assignment_return",
      value: formatKnownCount(snapshot?.returnBottlenecks?.returnsAwaitingHandoff),
      detail: t("Drop-off, collection or receipt", "Dépôt, collecte ou réception"),
    },
  ];
});
const recentOrders = computed(() => adminOrders.value.slice(0, 6));
const overviewOrder = computed(() => {
  const selected = overviewSelection.value;
  return selected ? adminOrders.value.find(order => order.id === selected.id) ?? selected : undefined;
});
const overviewOrderSignals = computed(() =>
  describeOrderSignals(overviewOrder.value?.queueSignals, dashboardOrders.value?.evaluatedAt),
);
const oldestPreparationOrder = computed(() => dashboardSnapshot.value?.merchantFulfillment?.oldestSellerItems?.[0]?.orderId);
useVisibleDeadline(() => [overviewOrderDeadline.value], () => void loadOrders(),
  () => activeSection.value === "dashboard" && Boolean(overviewOrder.value) && browserOnline.value);

function previewOverviewOrder(order: OrderQueueRow, event: Event) {
  overviewSelection.value = order;
  overviewRailTab.value = "quick-view";
  void revealStackedRecord(event);
}

async function closeOverviewOrder() {
  const orderId = overviewSelection.value?.id;
  overviewSelection.value = undefined;
  overviewRailTab.value = "attention";
  await nextTick();
  if (activeSection.value !== "dashboard" || overviewSelection.value) return;
  const trigger = Array.from(overviewList.value?.querySelectorAll<HTMLButtonElement>(".overview-order-trigger") ?? [])
    .find(button => button.value === orderId);
  (trigger ?? viewAllOrders.value)?.focus();
}

const orderActivity = computed(() => {
  const days = Array.from({ length: 7 }, (_, index) => {
    const day = new Date();
    day.setHours(0, 0, 0, 0);
    day.setDate(day.getDate() - 6 + index);
    const end = new Date(day);
    end.setDate(end.getDate() + 1);
    return {
      key: day.toISOString(),
      label: day.toLocaleDateString(t("en-GB", "fr-FR"), { weekday: "short" }),
      count: adminOrders.value.filter(
        (order) =>
          order.createdAt &&
          Date.parse(order.createdAt) >= day.getTime() &&
          Date.parse(order.createdAt) < end.getTime(),
      ).length,
      height: 0,
    };
  });
  const maximum = Math.max(1, ...days.map((day) => day.count));
  return days.map((day) => ({ ...day, height: (day.count / maximum) * 92 }));
});
const chartTotal = computed(() =>
  orderActivity.value.reduce((total, day) => total + day.count, 0),
);
const sampledOrderActivity = computed(() => dashboardOrders.value !== undefined &&
  dashboardOrders.value.total > adminOrders.value.length);
const orderActivitySampleLabel = computed(() => t(`Based on the latest ${formatCount(adminOrders.value.length)} orders.`,
  `D’après les ${formatCount(adminOrders.value.length)} dernières commandes.`));
const activityChartLabel = computed(() => {
  const dailyCounts = orderActivity.value.map(dailyOrdersLabel).join(", ");
  return sampledOrderActivity.value ? `${orderActivitySampleLabel.value} ${dailyCounts}` : dailyCounts;
});
function dailyOrdersLabel(day: { label: string; count: number }): string {
  const orders = t(`${day.label}: ${day.count} ${day.count === 1 ? "order" : "orders"}`,
    `${day.label} : ${day.count} ${day.count === 1 ? "commande" : "commandes"}`);
  return sampledOrderActivity.value ? t(`${orders} in the sample`, `${orders} dans l’échantillon`) : orders;
}
const exportRows = computed<Record<string, unknown>[]>(() =>
  activeSection.value === "users"
    ? (usersLoading.value || usersError.value ? [] : adminUsers.value)
    : activeSection.value === "merchants"
      ? (merchantsLoading.value || merchantsError.value ? [] : adminMerchants.value)
      : activeSection.value === "orders"
        ? ordersWorkspace.value?.exportRows ?? []
        : activeSection.value === "returns"
          ? returnOperations.value?.exportRows ?? []
          : activeSection.value === "dashboard" ? adminOrders.value.map(({ queueSignals: _, ...order }) => order) : [],
);
const isLoopback = (hostname: string) =>
  ["localhost", "127.0.0.1", "[::1]", "::1"].includes(hostname.toLowerCase());
const localDevelopmentPage =
  import.meta.env.DEV &&
  isLoopback(window.location.hostname) &&
  (() => {
    try {
      return isLoopback(new URL(apiBaseUrl, location.origin).hostname);
    } catch {
      return false;
    }
  })();

watch(commandOpen, async (open) => {
  if (open) {
    commandQuery.value = "";
    await nextTick();
    commandSearchInput.value?.focus();
  }
});
function formatTimestamp(value?: string): string {
  return value && !Number.isNaN(Date.parse(value))
    ? new Date(value).toLocaleString(t("en-GB", "fr-FR"), {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : w("Time unavailable");
}
function statusTone(value: string): string {
  const status = value.toUpperCase();
  if (
    ["DELIVERED", "VALIDATED", "CONFIRMED", "SETTLED", "COMPLETED"].some(
      (item) => status.includes(item),
    )
  )
    return "positive";
  if (["REJECTED", "CANCELLED", "FAILED"].some((item) => status.includes(item)))
    return "negative";
  if (["PENDING", "PROBLEM", "AWAITING"].some((item) => status.includes(item)))
    return "warning";
  return "neutral";
}
async function openService(
  section: SectionId,
  controlId: string,
  values: Record<string, unknown>,
) {
  if (activeSection.value !== section) selectSection(section);
  await nextTick();
  if (activeSection.value !== section) return;
  await openWorkspaceControl(controlId, values);
  if (!layeredSections.has(section)) serviceControls.value?.$el?.scrollIntoView({ behavior: "smooth", block: "start" });
}
async function openWorkspaceControl(controlId: string, values: Record<string, unknown>) {
  if (controlId === "user-access-management" && typeof values.userId === "string") {
    openUserAccount(values.userId);
    return;
  }
  if (activeSection.value === "catalog" && typeof values.productId === "string") {
    showWorkspaceLayer({ kind: "catalog-rider-record", category: "catalog", id: values.productId, name: "",
      initialPane: controlId === "catalog-customizations" ? "options" : "details" });
    return;
  }
  if (activeSection.value === "riders" && typeof values.courierId === "string") {
    openCatalogRiderRecord({ id: values.courierId, userId: values.userId });
    return;
  }
  if (layeredSections.has(activeSection.value)) {
    if (activeSection.value === "deliveries" && controlId === "delivery-mission-detail" && typeof values.missionId === "string") {
      openDelivery(values.missionId);
    } else {
      showWorkspaceLayer({ kind: "controls", control: controlId, values });
    }
    return;
  }
  if (activeSection.value === "relay") {
    partnerApplicationsWorkspace.value?.showDirectory();
    await nextTick();
    if (activeSection.value !== "relay") return;
    if (controlId === "relay-logical-slots" && typeof values.relayPointId === "string") {
      relayAdministration.value?.openLockers(values.relayPointId);
      return;
    }
    relayAdministration.value?.showOperations(controlId);
    await nextTick();
    if (activeSection.value !== "relay") return;
  }
  await serviceControls.value?.openControl(controlId, values);
}

const workspaceToolsLabel = computed(() => {
  switch (activeSection.value) {
    case "deliveries": return t("Dispatch tools", "Outils de répartition");
    case "orders": return t("Order tools", "Outils de commande");
    case "merchants": return t("Merchant tools", "Outils commerçants");
    case "users": return t("Account tools", "Outils de gestion des comptes");
    case "payments": return t("Payment tools", "Outils de paiement");
    case "commissions": return t("Commission tools", "Outils de commission");
    default: return t("Return tools", "Outils de retour");
  }
});

const orderToolsLayer = computed(() => activeSection.value === "orders" && workspaceLayer.value?.kind === "controls");

function openOrderCancellationReview(operationId: string, orderId: string) {
  if (activeSection.value !== "orders" || workspaceLayer.value?.kind !== "controls" ||
      serviceControls.value?.activeControlId !== "order-detail") return;
  showWorkspaceLayer({
    kind: "controls", control: "merchant-cancellation-case", values: { operationId }, returnOrderId: orderId,
  });
}

const workspaceBackLabel = computed(() => {
  if (workspaceLayer.value?.kind === "controls" && workspaceLayer.value.returnOrderId)
    return t("Back to order", "Retour à la commande");
  if (workspaceLayer.value?.kind === "controls" && workspaceLayer.value.returnToAccountTools)
    return t("Back to account tools", "Retour aux outils de gestion des comptes");
  if (activeSection.value === "deliveries") return t("Back to deliveries", "Retour aux livraisons");
  return t(`Back to ${active.value.label.toLowerCase()}`, `Retour · ${w(active.value.label)}`);
});

const workspaceLayerTitle = computed(() => {
  const layer = workspaceLayer.value;
  if (layer?.kind === "user-account") return t("User account details", "Détails du compte utilisateur");
  if (accountAuditLayer.value) return t("Account activity history", "Historique des comptes");
  if (layer?.kind === "controls" && !layer.returnToAccountTools && layer.control === "merchant-memberships") return t("Merchant team", "Équipe du commerçant");
  if (layer?.kind === "merchant-support-offer") return layer.mode === "library"
    ? t("Add from the Sequo catalog", "Ajouter depuis le catalogue Sequo")
    : t("Create an offer", "Créer une offre");
  if (layer?.kind === "catalog-rider-record")
    return layer.name || (layer.category === "catalog" ? t("Product details", "Détails du produit") : t("Rider details", "Détails du livreur"));
  if (layer?.kind === "rider-directory") return t("Rider directory", "Répertoire des livreurs");
  if (layer?.kind === "controls" && activeSection.value === "notifications")
    return t("Notification processing queue", "File de traitement des notifications");
  if (layer?.kind === "controls" && activeSection.value === "audit") {
    const tool = activityTools.find(item => item.id === layer.control);
    if (tool) return t(tool.labels[0], tool.labels[1]);
  }
  if (layer?.kind === "grouped-deliveries") return t("Grouped deliveries", "Livraisons groupées");
  if (layer?.kind === "finance") return t("Finance records", "Dossiers financiers");
  if (layer?.kind === "merchant-payouts") return t("Merchant payouts", "Versements aux commerçants");
  if (layer?.kind === "commission-override") return t("Manage commission overrides", "Gérer les dérogations de commission");
  if (layer?.kind === "reports") return activeSection.value === "deliveries"
    ? t("Delivery reports", "Rapports de livraison") : t("Payment provider updates", "Mises à jour des prestataires de paiement");
  if (layer?.kind === "controls" && layer.control === "payment-providers")
    return t("Payment provider status", "État des prestataires de paiement");
  if (layer?.kind === "controls" && layer.deliveryMission) return t("Delivery details", "Détail de la livraison");
  if (layer?.kind === "controls") {
    const control = (orderToolsLayer.value && serviceControls.value?.activeControlId) || layer.control;
    if (control === "order-detail") return t("Order details", "Détail de la commande");
    if (control === "merchant-cancellation-case")
      return t("Merchant cancellation case", "Dossier d’annulation du commerçant");
  }
  if (layer?.kind === "controls" && layer.control === "delivery-price-management") return t("Manage delivery pricing", "Gérer les tarifs de livraison");
  return workspaceToolsLabel.value;
});

function showWorkspaceLayer(layer: WorkspaceLayer) {
  if (!isAuthenticated.value || workspaceWorking.value) return;
  if (!workspaceLayer.value)
    workspaceReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  workspaceLayer.value = layer;
  workspaceLayerKey.value++;
  if (layer.kind === "reports" && (activeSection.value === "deliveries" || activeSection.value === "payments"))
    void loadSection(activeSection.value);
  if (layer.kind === "merchant-payouts") void loadSection("payments");
  void nextTick(() => workspaceLayerHeading.value?.focus());
}

function openMerchantListings(shop: MerchantShopSummary) {
  if (workspaceWorking.value) return;
  selectSection("catalog");
  catalogShop.value = shop;
}

function openMerchantSupportOffer(shop: MerchantShopSummary, mode: "library" | "custom") {
  showWorkspaceLayer({
    kind: "merchant-support-offer",
    mode,
    shop: { ...shop, reference: shop.supportReference || referenceText(shop, "id", "") },
  });
}

function openWorkspaceTools() {
  if (activeSection.value === "users") {
    accountToolsGroup.value = "all";
    showWorkspaceLayer({ kind: "account-tools" });
  } else showWorkspaceLayer({ kind: "controls" });
}

function openAccountTool(controlId: string) {
  if (activeSection.value !== "users" || workspaceLayer.value?.kind !== "account-tools" || !currentUser.value) return;
  const tool = adminControlCatalog.find(item => item.id === controlId && (item.group === "users" || item.id === "activity-journal"));
  if (!tool?.supported || !permitsControlRole(tool, currentUser.value.roles)) return;
  showWorkspaceLayer({ kind: "controls", control: tool.id, returnToAccountTools: true });
}

function openCommissionSettings() {
  selectSection("commissions");
  showWorkspaceLayer({ kind: "commission-override" });
}

function openDelivery(missionId: string) {
  if (!missionId) return;
  showWorkspaceLayer({ kind: "controls", control: "delivery-mission-detail", values: { missionId }, deliveryMission: missionId });
}

function openUserAccount(userId: string) {
  if (!userId) return;
  showWorkspaceLayer({ kind: "user-account", userId, pane: "access" });
}

function switchUserAccountPane(pane: "access" | "profile") {
  const layer = workspaceLayer.value;
  if (layer?.kind !== "user-account" || layer.pane === pane || (pane === "profile" && !canEditPersonnelProfiles.value)) return;
  showWorkspaceLayer({ ...layer, pane });
}

function accountProvider(record: Record<string, unknown>): string | undefined {
  const identity = record.user as { id?: string; provider?: unknown } | undefined;
  return typeof identity?.provider === "string"
    ? identity.provider
    : adminUsers.value.find(user => user.id === identity?.id)?.provider ?? undefined;
}

function openCatalogRiderRecord(row: Record<string, unknown>, initialPane?: RiderRosterPane) {
  const category = activeSection.value === "live-map" || activeSection.value === "settlements"
    ? "riders" : activeSection.value;
  if ((category !== "catalog" && category !== "riders") || typeof row.id !== "string" || !row.id) return;
  const name = category === "catalog" ? row.name : row.displayName;
  showWorkspaceLayer({
    kind: "catalog-rider-record",
    category,
    id: row.id,
    name: typeof name === "string" ? name : "",
    userId: typeof row.userId === "string" ? row.userId : undefined,
    merchantName: category === "catalog" && typeof row.merchantName === "string" ? row.merchantName : undefined,
    initialPane,
  });
}

function openPaymentSession(checkoutId: string) {
  if (!checkoutId || activeSection.value !== "payments" || workspaceWorking.value) return;
  closeWorkspaceLayer();
  void paymentInvestigation.value?.openCheckout(checkoutId);
}

function closeWorkspaceLayer() {
  const layer = workspaceLayer.value;
  if (!layer || workspaceWorking.value) return;
  if (layer.kind === "controls" && layer.returnOrderId) {
    showWorkspaceLayer({ kind: "controls", control: "order-detail", values: { orderId: layer.returnOrderId } });
    return;
  }
  if (layer.kind === "controls" && layer.returnToAccountTools && activeSection.value === "users") {
    showWorkspaceLayer({ kind: "account-tools" });
    return;
  }
  const trigger = workspaceReturnFocus;
  const section = activeSection.value;
  workspaceLayer.value = null;
  workspaceReturnFocus = null;
  void nextTick(() => {
    if (workspaceLayer.value || section !== activeSection.value) return;
    if (trigger?.isConnected) trigger.focus();
    else if (layer.kind === "account-tools" && workspaceToolsButton.value) workspaceToolsButton.value.focus();
    else workspaceHeading.value?.focus();
    if (section !== "catalog") visibleOperationsRefresh(liveAreas)?.();
  });
}
async function openLocalFixtureScenario(
  category: SectionId,
  ids: Record<string, string>,
) {
  if (
    !localDevelopmentPage ||
    !developmentAccess.value ||
    !isAuthenticated.value
  )
    return;
  const section = ids.manifestId ? "deliveries" : category;
  localFixtureTarget.value = { category: section, ids };
  selectSection(section);
  await nextTick();
  if (ids.manifestId) {
    showWorkspaceLayer({ kind: "grouped-deliveries" });
    return;
  }
  if (
    (category === "returns" && ids.returnId) ||
    (category === "payments" && ids.checkoutId)
  )
    return;
  const controls: Partial<Record<SectionId, string>> = {
    users: "user-access-management",
    merchants: "merchant-store-settings",
    catalog: "catalog-customizations",
    orders: "order-detail",
    riders: "courier-detail",
    relay: ids.parcelId ? "relay-parcel-detail" : "relay-site-detail",
    deliveries: "delivery-mission-detail",
  };
  const control = controls[section];
  if (control) await openWorkspaceControl(control, ids);
}
function openOrder(order: OrderSummary) {
  void openService("orders", "order-detail", { orderId: order.id });
}
function stopWorkspaceReads(reason?: AdminNetworkError) {
  for (const controller of workspaceReads) controller.abort(reason);
}

function resetWorkspaceBackoff() {
  workspaceFailures = 0;
  workspaceRetryAt = 0;
  workspaceRetryAfterAt = 0;
  workspaceConnectionError.value = "";
}

function recordWorkspaceFailure(failure: unknown) {
  const now = Date.now();
  const retryAfter = failure instanceof AdminRequestError ? failure.retryAfterMs ?? 0 : 0;
  if (retryAfter) workspaceRetryAfterAt = Math.max(workspaceRetryAfterAt, now + retryAfter);
  if (now >= workspaceRetryAt) {
    workspaceRetryAt = now + pollDelay(5_000, 120_000, workspaceFailures, retryAfter);
    workspaceFailures = Math.min(workspaceFailures + 1, 5);
  } else {
    workspaceRetryAt = Math.max(workspaceRetryAt, workspaceRetryAfterAt);
  }
  workspaceConnectionError.value = () => displayAdminError(failure, t(
    "Sequo is temporarily unavailable. Refresh to try again.",
    "Sequo est temporairement indisponible. Actualisez pour réessayer.",
  ));
}

function canRefreshVisibleWorkspace() {
  return workspaceMounted && isAuthenticated.value && browserOnline.value && document.visibilityState === "visible";
}

function stopLiveFallback() {
  if (liveFallbackTimer !== undefined) window.clearTimeout(liveFallbackTimer);
  liveFallbackTimer = undefined;
}

function canUseLiveFallback() {
  return canRefreshVisibleWorkspace() && !liveConnected.value;
}

function scheduleLiveFallback() {
  if (!canUseLiveFallback()) {
    stopLiveFallback();
    return;
  }
  if (liveFallbackTimer !== undefined) return;
  liveFallbackTimer = window.setTimeout(() => {
    liveFallbackTimer = undefined;
    if (!canUseLiveFallback()) return;
    queueWorkspaceCatchup();
    scheduleLiveFallback();
  }, Math.max(LiveFallbackMs, workspaceRetryAt - Date.now()));
}

function stopSessionRenewal() {
  if (sessionRenewalTimer !== undefined) window.clearTimeout(sessionRenewalTimer);
  sessionRenewalTimer = undefined;
}

function scheduleSessionRenewal(retryMs?: number) {
  stopSessionRenewal();
  if (!canRefreshVisibleWorkspace() || !refreshToken.value) return;
  const token = accessToken.value;
  const renewAt = accessTokenRenewalTime(token);
  if (renewAt === undefined) return;
  // HTTP requests used to renew idle sessions on 401. Keep the subscribed socket authorized independently.
  const delay = retryMs ?? Math.max(0, renewAt - Date.now());
  sessionRenewalTimer = window.setTimeout(async () => {
    sessionRenewalTimer = undefined;
    if (!canRefreshVisibleWorkspace() || token !== accessToken.value) return;
    try {
      if (!(await refreshSession()) && token === accessToken.value && isAuthenticated.value) {
        clearSession();
        authError.value = "Your session ended. Please sign in again.";
      }
    } catch (failure) {
      if (token !== accessToken.value) return;
      const retryAfter = failure instanceof AdminRequestError ? failure.retryAfterMs ?? 0 : 0;
      scheduleSessionRenewal(Math.max(30_000, retryAfter));
    }
  }, Math.min(delay, 2_147_483_647));
}

function accessTokenRenewalTime(token: string): number | undefined {
  // The token is decoded only to schedule renewal. The API still verifies and authorizes it.
  try {
    const payload = token.split(".")[1];
    if (!payload) return;
    const { exp, iat } = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/")));
    if (typeof exp !== "number" || !Number.isFinite(exp) || exp <= 0) return;
    const lifetime = typeof iat === "number" && Number.isFinite(iat) && iat < exp ? (exp - iat) * 1_000 : Infinity;
    return exp * 1_000 - Math.min(30_000, lifetime / 10);
  } catch {
    // Opaque tokens are renewed through the existing HTTP session flow.
  }
}

function stopLiveWorkspaceRefresh() {
  if (liveRefreshTimer !== undefined) window.clearTimeout(liveRefreshTimer);
  liveRefreshTimer = undefined;
}

function pauseWorkspaceRealtime() {
  workspaceRealtime?.stop();
  liveConnected.value = false;
  stopLiveWorkspaceRefresh();
}

function queueLiveWorkspaceRefresh(areas: Iterable<AdminOperationsArea>) {
  for (const area of areas) pendingLiveAreas.add(area);
  scheduleLiveWorkspaceRefresh();
}

function queueWorkspaceCatchup() {
  pendingWorkspaceCatchup = true;
  scheduleLiveWorkspaceRefresh();
}

function queueNotificationRefresh() {
  pendingNotificationRefresh = true;
  scheduleLiveWorkspaceRefresh();
}

function queuePartnerApplicationRefresh(kinds: readonly PartnerKind[]) {
  if (!partnerReviewerId.value) return;
  for (const kind of kinds) pendingPartnerApplicationKinds.add(kind);
  scheduleLiveWorkspaceRefresh();
}

function scheduleLiveWorkspaceRefresh() {
  if (liveRefreshTimer !== undefined || !canRefreshVisibleWorkspace() ||
      (!pendingWorkspaceCatchup && !pendingLiveAreas.size && !pendingNotificationRefresh && !pendingReturnsBadge && !pendingPartnerApplicationKinds.size)) return;
  liveRefreshTimer = window.setTimeout(() => {
    liveRefreshTimer = undefined;
    if (!canRefreshVisibleWorkspace()) return;
    if (Date.now() < workspaceRetryAt || activeLoading.value || workspaceWorking.value || workspaceReads.size || workspaceWrites || refreshInFlight) {
      scheduleLiveWorkspaceRefresh();
      return;
    }
    const catchup = pendingWorkspaceCatchup;
    const updatedAreas = [...pendingLiveAreas];
    const updateNotifications = catchup || pendingNotificationRefresh;
    const updateReturnsBadge = catchup || pendingReturnsBadge || pendingLiveAreas.has("RETURNS");
    const orderAttentionChanged = updatedAreas.some(area =>
      area === "ORDERS" || area === "DELIVERIES" || area === "LOCKERS");
    const updateOrderAttention = catchup || orderAttentionChanged || (!orderAttentionLoaded && updateNotifications);
    const updateAttentionList = catchup || orderAttentionChanged || updatedAreas.includes("MERCHANTS");
    const refresh = visibleOperationsRefresh(catchup ? liveAreas : new Set(updatedAreas));
    const changedPartnerKinds = catchup ? partnerKinds : [...pendingPartnerApplicationKinds];
    pendingWorkspaceCatchup = false;
    pendingNotificationRefresh = false;
    pendingReturnsBadge = false;
    pendingLiveAreas.clear();
    pendingPartnerApplicationKinds.clear();
    const version = sessionVersion;
    retryLiveRead = () => {
      if (sessionVersion !== version) return;
      pendingWorkspaceCatchup ||= catchup;
      pendingNotificationRefresh ||= updateNotifications;
      pendingReturnsBadge ||= updateReturnsBadge;
      for (const area of updatedAreas) pendingLiveAreas.add(area);
      for (const kind of changedPartnerKinds) pendingPartnerApplicationKinds.add(kind);
      scheduleLiveWorkspaceRefresh();
    };
    try {
      refresh?.();
      if (updateReturnsBadge && (activeSection.value !== "dashboard" || !refresh)) void loadReturnInspectionCount();
      if (updateOrderAttention) void loadOrderAttentionCount();
      if (updateAttentionList && activeSection.value === "notifications" && !workspaceLayer.value) orderAttentionRefreshKey.value++;
      if (updateNotifications) {
        void loadUnreadNotifications();
        if (activeSection.value === "notifications" && !workspaceLayer.value) {
          void serviceControls.value?.refreshQuietly(["notification-inbox"]);
        }
      }
      if (changedPartnerKinds.length && partnerReviewerId.value) {
        void loadPendingApplications();
        void partnerOnboarding.value?.refreshVisibleApplications(changedPartnerKinds);
        void partnerApplicationsWorkspace.value?.refreshVisibleApplications(changedPartnerKinds);
        if (activeSection.value === "kyc-verification" && !refresh) {
          void kycWorkspace.value?.refreshVisibleApplications(changedPartnerKinds);
        }
      }
    } finally {
      retryLiveRead = undefined;
    }
  }, Math.max(LiveRefreshBatchMs, workspaceRetryAt - Date.now()));
}

function visibleOperationsRefresh(areas: ReadonlySet<AdminOperationsArea>): (() => void) | undefined {
  const section = activeSection.value;
  const layer = workspaceLayer.value;
  const changed = (...names: readonly AdminOperationsArea[]) => names.some(name => areas.has(name));
  const refreshControl = () => {
    const panel = serviceControls.value;
    const id = panel?.activeControlId;
    return panel && id && changed(...controlRefreshAreas(id)) ? () => { void panel.refreshQuietly([id]); } : undefined;
  };

  if (layer) {
    switch (layer.kind) {
      case "account-tools":
        if (changed("USERS", "AUDIT", "MERCHANTS")) return () => { accountToolsRefreshKey.value++; };
        return;
      case "controls":
      case "user-account":
      case "rider-directory":
        return refreshControl();
      case "reports":
        if (section === "deliveries" && changed("DELIVERIES")) return () => { void loadSection("deliveries"); };
        if (section === "payments" && changed("PAYMENTS", "RETURNS")) return () => { void loadSection("payments"); };
        return;
      case "merchant-payouts":
        if (changed("PAYMENTS", "RETURNS")) return () => { void loadSection("payments"); };
        return;
      case "grouped-deliveries":
        if (changed("DELIVERIES", "COOPERATIVES")) return () => { void groupedDeliveries.value?.refreshDeliveries(); };
        return;
      case "catalog-rider-record":
        if (catalogRiderRecord.value?.shouldRefresh(areas)) return () => { void catalogRiderRecord.value?.refreshVisible(areas); };
        return;
      case "finance":
        if (changed("PAYMENTS", "COMMISSIONS", "DELIVERIES", "ORDERS", "LOCKERS", "RETURNS")) {
          return () => { void financeLedger.value?.refreshQuietly(); };
        }
        return;
      case "commission-override":
        if (changed("COMMISSIONS")) return () => { void commissionOverrides.value?.refreshQuietly(); };
        return;
      case "merchant-support-offer":
        return;
    }
  }

  switch (section) {
    case "dashboard":
      if (changed("ORDERS", "DASHBOARD", "RETURNS", "PAYMENTS", "NOTIFICATION_OUTBOX")) return () => {
        if (changed("ORDERS")) void loadOrders();
        void loadDashboardSummary();
      };
      return;
    case "orders":
      if (changed("ORDERS", "DELIVERIES")) {
        return dashboardQueue.value === "merchant-preparation" ? loadPreparationQueue
          : () => { void ordersWorkspace.value?.refreshQuietly(); };
      }
      return;
    case "live-map":
      if (changed("DELIVERIES", "USERS", "LOCKERS", "ORDERS")) return () => { void liveFleetWorkspace.value?.refreshQuietly(); };
      return;
    case "incidents":
      if (changed("DELIVERIES", "USERS")) return () => { void incidentQueueWorkspace.value?.refreshQuietly(); };
      return;
    case "kyc-verification":
      if (partnerReviewerId.value && changed("USERS", "PAYMENTS")) {
        return () => { void kycWorkspace.value?.refreshQuietly(); };
      }
      return;
    case "deliveries":
      if (changed("DELIVERIES")) return () => { void deliveryQueue.value?.refreshQuietly(); };
      return;
    case "riders":
      if (changed("DELIVERIES", "USERS")) return () => { void riderRoster.value?.refreshQuietly(); };
      return;
    case "relay":
      if (changed("LOCKERS", "DELIVERIES", "RETURNS") && relayAdministration.value?.showingLiveView) return () => {
        const parcelView = relayAdministration.value?.refreshLive();
        if (parcelView === "parcel-summary") void loadSection("relay");
        if (parcelView === "parcel-controls") refreshControl()?.();
      };
      return;
    case "returns":
      if (changed("RETURNS", "LOCKERS", "PAYMENTS")) return () => { void returnOperations.value?.refreshQuietly(); };
      return;
    case "merchants":
      if (changed("MERCHANTS", "USERS", "COMMISSIONS")) return () => {
        controlRefreshKey.value++;
        void loadMerchants();
      };
      return;
    case "users":
      if (changed("USERS")) return loadUsers;
      return;
    case "catalog":
      if (catalogWorkspace.value?.shouldRefresh(areas)) return () => {
        if (catalogWorkspace.value?.library) controlRefreshKey.value++;
        else catalogWorkspace.value?.refreshVisible();
      };
      return;
    case "cooperatives":
      if (changed("DELIVERIES", "COOPERATIVES") && recordOperations.value?.showingGroupedDeliveries) {
        return () => { void recordOperations.value?.refreshDeliveries(); };
      }
      if (changed("COOPERATIVES", "MERCHANTS")) return () => recordOperations.value?.refreshVisible(areas);
      return;
    case "negotiations":
      if (changed("NEGOTIATIONS")) return () => recordOperations.value?.refreshVisible(areas);
      return;
    case "benefits":
      if (changed("BENEFITS")) return () => recordOperations.value?.refreshVisible(areas);
      return;
    case "settlements":
      if (changed("PAYMENTS", "DELIVERIES", "USERS")) return () => { void riderSettlementWorkspace.value?.refreshQuietly(); };
      return;
    case "payments":
      if (changed("PAYMENTS", "ORDERS", "RETURNS")) return () => { void paymentInvestigation.value?.refreshVisible(); };
      return;
    case "commissions":
      if (changed("COMMISSIONS", "MERCHANTS")) return () => { void loadSection("commissions"); };
      return;
    case "settings":
      if (changed("SETTINGS", "COMMISSIONS", "BENEFITS", "PAYMENTS")) return () => { void loadSection("settings"); };
      return;
    case "audit":
      return refreshControl();
    case "notifications":
      return;
  }
}

useVisibleDeadline(
  () => sectionGroups.value.map(group => group.nextEffectiveAt),
  () => queueLiveWorkspaceRefresh(["SETTINGS"]),
  () => activeSection.value === "settings" && !workspaceLayer.value && loadedSection.value === "settings",
);

function onConnectionChange() {
  browserOnline.value = browserIsOnline();
  if (!browserOnline.value) {
    pauseWorkspaceRealtime();
    stopLiveFallback();
    stopSessionRenewal();
    stopWorkspaceReads(new AdminNetworkError("offline"));
    stopLoginPolling();
    return;
  }
  if (isAuthenticated.value) workspaceRealtime?.start();
  if (document.visibilityState !== "visible") return;
  // The connection is back. Keep any server Retry-After window in effect.
  workspaceFailures = 0;
  workspaceRetryAt = workspaceRetryAfterAt;
  scheduleSessionRenewal();
  scheduleLiveFallback();
  if (isAuthenticated.value && !liveSubscriptionStarted) queueWorkspaceCatchup();
  scheduleLiveWorkspaceRefresh();
  schedulePhonePoll();
  if (!isAuthenticated.value && accessToken.value && !authLoading.value) void verifySession();
}

function onVisibilityChange() {
  if (document.visibilityState !== "visible") {
    workspaceHiddenAt ??= Date.now();
    stopLiveWorkspaceRefresh();
    stopLiveFallback();
    stopSessionRenewal();
    stopLoginPolling();
    stopCountdown();
    stopEmailCodeTimer();
    return;
  }
  workspaceRealtime?.resumeHeartbeat();
  currentTimeMs.value = Date.now();
  if (hasPendingPhoneLogin.value) {
    if (Date.parse(loginExpiresAt.value) <= currentTimeMs.value) {
      loginStatus.value = "EXPIRED";
      stopPhoneLoginAttempt();
      authNotice.value = "";
      authError.value = "This sign-in request is no longer active. Start a new sign-in.";
    } else {
      startCountdown();
      schedulePhonePoll();
    }
  }
  if (emailCodeRequested.value) {
    if (emailCodeExpiresAtMs.value > currentTimeMs.value) startEmailCodeTimer();
    else {
      authNotice.value = "";
      authError.value = "This email code expired. Request a new one.";
    }
  }
  const stale = workspaceHiddenAt !== undefined && Date.now() - workspaceHiddenAt >= WorkspaceStaleAfterMs;
  workspaceHiddenAt = undefined;
  if (stale && isAuthenticated.value) queueWorkspaceCatchup();
  scheduleSessionRenewal();
  scheduleLiveFallback();
  scheduleLiveWorkspaceRefresh();
  if (browserOnline.value && !isAuthenticated.value && accessToken.value && !authLoading.value) void verifySession();
}

function onWorkspacePageHide() {
  pauseWorkspaceRealtime();
  stopLiveFallback();
  stopSessionRenewal();
  stopWorkspaceReads();
  resetPhoneLogin();
  stopEmailCodeTimer();
}

function refreshWorkspace() {
  if (!isAuthenticated.value || !browserOnline.value) return;
  void refreshWorkspaceCapabilities();
  queueWorkspaceCatchup();
}

function openPartnerOnboarding() {
  partnerOnboarding.value?.open();
  queuePartnerApplicationRefresh(partnerKinds);
}

async function openMerchantOnboarding() {
  if (!partnerReviewerId.value) return;
  selectSection("merchants");
  await nextTick();
  if (activeSection.value === "merchants") openPartnerOnboarding();
}

function openPartnerApplication(application: PartnerApplication) {
  if (!partnerReviewerId.value || !browserOnline.value || partnerEntry.value?.kind !== application.kind) return;
  partnerOnboarding.value?.openApplication(application);
}

function onPartnerReviewUpdated(application: PartnerApplication) {
  void partnerApplicationsWorkspace.value?.refreshVisibleApplications([application.kind]);
}

function onPartnerOnboardingChanged(operation: PartnerOperation) {
  if (operation.action === "REJECT") queuePartnerApplicationRefresh([operation.kind]);
  else refreshWorkspace();
}

async function openPartnerSettings(operation: PartnerOperation, pane?: 'availability' | 'pay') {
  if (!operation.entityId || !partnerReviewerId.value || partnerEntry.value?.kind !== operation.kind) return;
  if (operation.kind === 'HUB') {
    partnerApplicationsWorkspace.value?.showDirectory();
    await nextTick();
    if (activeSection.value === 'relay') await relayAdministration.value?.openSite(operation.entityId, 'relay-site-detail');
  } else if (operation.kind === 'RIDER') openCatalogRiderRecord({
    id: operation.entityId, displayName: operation.details.displayName, userId: operation.userId,
  }, pane);
  else await openWorkspaceControl('merchant-store-settings', { merchantId: operation.entityId });
}
async function openKycPartnerSettings(operation: PartnerOperation, pane?: 'availability' | 'pay') {
  if (!partnerReviewerId.value || !operation.entityId) return;
  const section = operation.kind === 'RIDER' ? 'riders' : operation.kind === 'HUB' ? 'relay' : 'merchants';
  selectSection(section);
  await nextTick();
  if (activeSection.value === section) await openPartnerSettings(operation, pane);
}
function openKycAccounts() {
  if (!partnerReviewerId.value) return;
  selectSection("users");
  openWorkspaceTools();
}
function onControlChanged() {
  refreshWorkspace();
}
function exportVisibleRows() {
  if (!isAuthenticated.value || !exportRows.value.length) return;
  const columns = Object.keys(exportRows.value[0]!);
  const csvValue = (value: unknown) => {
    let text =
      value === null || value === undefined
        ? ""
        : typeof value === "object"
          ? JSON.stringify(value)
          : String(value);
    if (/^[\s]*[=+\-@]|^[\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replaceAll('"', '""')}"`;
  };
  const csv = [
    columns.map(csvValue).join(","),
    ...exportRows.value.map((row) =>
      columns.map((key) => csvValue(row[key])).join(","),
    ),
  ].join("\r\n");
  const url = URL.createObjectURL(
    new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `sequo-${activeSection.value}-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}
async function loadDevelopmentAccess() {
  if (!localDevelopmentPage) return;
  try {
    const data = await readPublicAdmin<{ enabled?: boolean; mode?: string }>(
      "/api/admin-auth/development-access",
      { cache: "no-store", headers: { Accept: "application/json" } },
    );
    developmentAccess.value =
      data?.enabled === true && data.mode === "LOCAL_DEVELOPMENT";
  } catch {
    developmentAccess.value = false;
  }
}
async function enterDevelopmentWorkspace() {
  if (
    !localDevelopmentPage ||
    !developmentAccess.value ||
    developmentLoading.value
  )
    return;
  const version = sessionVersion;
  developmentLoading.value = true;
  authError.value = "";
  authNotice.value = "";
  try {
    const tokens = await readPublicAdmin<AdminLoginExchangeResponse>(
      "/api/admin-auth/development-session",
      {
        method: "POST",
        cache: "no-store",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ deviceId, ...adminDeviceMetadata() }),
      },
    );
    if (version !== sessionVersion) return;
    if (!tokens.accessToken || !tokens.refreshToken)
      throw new Error("The server did not confirm a development session.");
    accessToken.value = tokens.accessToken;
    refreshToken.value = tokens.refreshToken;
    await verifySession();
  } catch (failure) {
    if (version === sessionVersion)
      authError.value = () => displayAdminError(failure, w("Could not open the local workspace. Start it and try again."));
  } finally {
    developmentLoading.value = false;
  }
}
function onWorkspaceKeydown(event: KeyboardEvent) {
  if (
    (event.metaKey || event.ctrlKey) &&
    event.key.toLowerCase() === "k" &&
    isAuthenticated.value
  ) {
    event.preventDefault();
    commandOpen.value = !commandOpen.value;
  }
  if (event.key === "Escape") {
    const navigationOpen = commandOpen.value || mobileNavOpen.value;
    commandOpen.value = false;
    mobileNavOpen.value = false;
    if (!navigationOpen && !event.defaultPrevented &&
        !(event.target instanceof Element && event.target.closest('[role="dialog"], dialog[open]')))
      closeWorkspaceLayer();
  }
}
function onWorkspacePageShow(event: PageTransitionEvent) {
  if (event.persisted) window.location.reload();
}
function onWorkspaceLocation() {
  const section = readWorkspaceSection(window.location);
  if (!section) return;
  const path = workspacePath(section);
  if (window.location.pathname !== path)
    window.history.replaceState(window.history.state, "", `${path}${window.location.search}`);
  selectSection(section, false);
}
</script>

<template>
  <main v-if="!isAuthenticated" class="auth-shell" :aria-label="w('Admin login')">
    <section class="auth-story">
      <div class="auth-brand">
        <span class="brand-lockup"><img class="brand-logo" src="/brand/sequo-logo-horizontal.svg" alt="SEQUO" /><span class="brand-caption">{{ w("OPERATIONS") }}</span></span>
      </div>
      <div class="auth-story-content">
        <span class="auth-kicker"
          ><span class="status-dot" /> {{ w("One connected workspace") }}</span
        >
        <h1>
          {{ w("Everything in view.") }}<br /><span>{{ w("Every handoff") }}<br />{{ w("in control.") }}</span>
        </h1>
        <p>
          {{ w("Your merchants, deliveries and everyday decisions.") }}<br
            class="desktop-only"
          />
          {{ w("Together in one clear workspace.") }}
        </p>
        <div class="network-art" aria-hidden="true">
          <div class="network-grid" />
          <svg viewBox="0 0 520 260" fill="none">
            <path
              d="M50 145H140Q165 145 165 120V90Q165 65 190 65H310Q340 65 340 95V155Q340 185 370 185H475"
              stroke="#76b99a"
              stroke-width="2"
              stroke-dasharray="5 6"
            />
            <path
              d="M180 220V190Q180 165 205 165H245Q270 165 270 140V85"
              stroke="#478c6f"
              stroke-width="1.5"
              stroke-dasharray="4 6"
            />
            <circle cx="50" cy="145" r="5" fill="#addec4" />
            <circle cx="475" cy="185" r="5" fill="#addec4" />
          </svg>
          <div class="network-node merchant-node">
            <AdminIcon name="storefront" :size="22" /><span
              >{{ w("Merchants") }}<small>{{ w("Ready for collection") }}</small></span
            ><span class="node-check"
              ><AdminIcon name="check" :size="13"
            /></span>
          </div>
          <div class="network-node delivery-node">
            <span class="node-icon"
              ><AdminIcon name="local_shipping" :size="24" /></span
            ><span
              >{{ w("Connected logistics") }}<small>{{ w("Every step, accounted for") }}</small></span
            >
          </div>
          <div class="network-node relay-node">
            <AdminIcon name="inventory_2" :size="21" /><span>{{ w("Relay points") }}</span>
          </div>
        </div>
      </div>
      <div class="auth-story-footer">
        <span>{{ w("Built for the SEQUO team.") }}</span>
      </div>
    </section>
    <section class="auth-form-panel">
      <div class="auth-topline">
        <span>{{ w("Administrator access") }}</span
        ><div class="auth-topline-controls">
          <span v-if="developmentAccess" class="environment-badge">{{ w("Local development") }}</span>
          <AdminLanguageSwitch />
        </div>
      </div>
      <div class="auth-form-wrap">
        <div class="auth-heading">
          <div class="auth-symbol"><AdminIcon name="shield" :size="25" /></div>
          <h2>{{ w("Welcome back") }}</h2>
          <p>{{ w("Sign in to your SEQUO workspace.") }}</p>
        </div>
        <div
          v-if="authLoading && accessToken && !currentUser"
          class="auth-restoring"
          role="status"
        >
          <span class="loader" />{{ w("Restoring your secure session…") }}
        </div>
        <div v-if="developmentAccess" class="development-entry">
          <div>
            <span class="development-icon"
              ><AdminIcon name="activity" :size="18"
            /></span>
            <div>
              <strong>{{ w("Your development workspace") }}</strong>
              <p>{{ w("Explore the controls with isolated local data.") }}</p>
            </div>
          </div>
          <button
            type="button"
            class="development-button"
            :disabled="developmentLoading || authLoading"
            @click="enterDevelopmentWorkspace"
          >
            <span v-if="developmentLoading" class="loader small" />{{
              w(developmentLoading
                ? "Opening workspace…"
                : "Enter development workspace")
            }}<AdminIcon name="arrow_forward" :size="17" /></button
          ><small>{{ w("No password needed. Production access stays protected.") }}</small>
        </div>
        <div v-if="developmentAccess" class="auth-divider">
          <span>{{ w("or use your staff account") }}</span>
        </div>
        <button
          v-if="googleLoginReady"
          class="google-login secondary"
          type="button"
          :disabled="Boolean(socialLoginLoading) || authLoading"
          @click="startGoogleLogin"
        >
          <span class="google-letter" aria-hidden="true">G</span
          >{{
            w(socialLoginLoading === "GOOGLE"
              ? "Opening Google…"
              : "Continue with Google")
          }}
        </button>
        <div v-if="googleLoginReady" class="auth-divider">
          <span>{{ w("or continue with email") }}</span>
        </div>
        <form class="staff-login-form" @submit.prevent="requestPhoneLogin">
          <label for="work-email"
            >{{ w("Work email") }}<input
              id="work-email"
              v-model="email"
              type="email"
              autocomplete="email"
              placeholder="you@sequo.com"
              required
              :disabled="authLoading || developmentLoading || hasPendingPhoneLogin || exchangeInProgress"
          /></label>
          <template v-if="hasPendingPhoneLogin">
            <AdminSignInQr
              v-if="loginQrMatrix && !manualApprovalCodeOpen"
              :matrix="loginQrMatrix"
              @unavailable="loginQrMatrix = undefined"
            />
            <div v-else-if="manualApprovalCodeOpen" class="approval-code-card">
              <AdminIcon name="phone" :size="24" />
              <div>
                <small>{{ w("Approval code") }}</small><strong>{{ loginCode }}</strong>
                <p>{{ w("In the Sequo app, open Settings → Admin login requests and enter this code.") }}</p>
              </div>
            </div>
            <p v-else class="notice-text" role="status">{{ w("QR sign-in is unavailable for this request. Use the manual code to continue.") }}</p>
            <button type="button" class="text-button" :aria-expanded="manualApprovalCodeOpen" @click="manualApprovalCodeOpen = !manualApprovalCodeOpen">
              {{ w(manualApprovalCodeOpen
                ? loginQrMatrix ? "Back to QR code" : "Hide manual code"
                : "Show manual code") }}
            </button>
          </template>
          <div v-if="loginRequestId" class="approval-status">
            <span class="status-pill">{{ loginStatusLabel }}</span
            ><span v-if="hasPendingPhoneLogin && loginCountdownLabel"
              >{{ w("Expires in") }} {{ loginCountdownLabel }}</span
            >
          </div>
          <button
            type="submit"
            :class="hasPendingPhoneLogin ? 'secondary' : 'auth-submit'"
            :disabled="!canRequestPhoneLogin || developmentLoading"
          >
            <span v-if="authLoading" class="loader small" />{{
              w(authLoading
                ? "Requesting…"
                : hasPendingPhoneLogin
                  ? "Start a new sign-in"
                  : "Continue with the Sequo app")
            }}<AdminIcon name="arrow_forward" :size="17" />
          </button>
        </form>
        <p v-if="authNotice" class="notice-text" role="status">
          {{ w(authNotice) }}
        </p>
        <p v-if="authError" class="error-text" role="alert">{{ messageText(authError) }}</p>
        <p v-if="!browserOnline && !authError" class="notice-text" role="status">
          {{ t("You’re offline. Reconnect to continue signing in.", "Vous êtes hors ligne. Reconnectez-vous pour poursuivre la connexion.") }}
        </p>
        <p v-else-if="phonePollError && !authError" class="notice-text" role="status">{{ messageText(phonePollError) }}</p>
        <button
          v-if="accessToken && !currentUser && !authLoading && authError"
          type="button"
          class="text-button"
          :disabled="!browserOnline"
          @click="verifySession"
        >{{ w("Try again") }}</button>
        <div class="auth-alternatives">
          <button
            v-if="!emailFallbackOpen"
            class="text-button"
            type="button"
            @click="openEmailFallback"
          >
            {{ w("I cannot access my phone") }}</button
          ><button
            v-if="loginRequestId"
            class="text-button"
            type="button"
            @click="resetPhoneLogin"
          >
            {{ w("Use another email") }}
          </button>
        </div>
        <form v-if="emailFallbackOpen" class="email-fallback-card" @submit.prevent="verifyEmailCode">
          <h3>{{ w("Email verification") }}</h3>
          <p>{{ w("Receive a one-time code at your staff email.") }}</p>
          <button
            type="button"
            class="secondary"
            :disabled="!canRequestEmailCode"
            @click="requestEmailCode"
          >
            {{
              w(emailCodeLoading && !emailCodeRequested
                ? "Sending…"
                : emailCodeRequested
                  ? "Send new code"
                  : "Send email code")
            }}</button
          ><small
            v-if="
              emailCodeRequested && !canRequestEmailCode && emailCodeRetryLabel
            "
            >{{ w("Resend in") }} {{ emailCodeRetryLabel }}</small
          ><label v-if="emailCodeRequested"
            >{{ w("Email code") }}<input
              v-model="emailCode"
              autocomplete="one-time-code"
              inputmode="text"
              placeholder="ABC-DEF"
              maxlength="16"
              @paste="pasteEmailCode"
              @input="sanitizeEmailCodeInput" /></label
          ><span
            v-if="emailCodeRequested && emailCodeCountdownLabel"
            class="subtle"
            >{{ w("Expires in") }} {{ emailCodeCountdownLabel }}</span
          ><button
            v-if="emailCodeRequested"
            type="submit"
            :disabled="!canVerifyEmailCode"
          >
            {{
              w(emailCodeLoading ? "Checking…" : "Verify and open workspace")
            }}</button
          ><button
            class="text-button"
            type="button"
            @click="resetEmailFallback"
          >
            {{ w("Back to phone approval") }}
          </button>
        </form>
        <p class="auth-help">
          <AdminIcon name="lock" :size="14" />{{ w("Access is restricted to authorized SEQUO staff.") }}
        </p>
      </div>
      <footer class="auth-bottom">
        <span>© {{ new Date().getFullYear() }} SEQUO</span
        ><span>{{ w("Commerce. Connected.") }}</span>
      </footer>
    </section>
  </main>

  <main
    v-else
    class="admin-shell"
    :class="{ 'mobile-navigation-open': mobileNavOpen }"
  >
    <button
      v-if="mobileNavOpen"
      class="nav-scrim"
      type="button"
      :aria-label="w('Close navigation')"
      @click="mobileNavOpen = false"
    />
    <aside class="sidebar">
      <div class="brand">
        <span class="brand-lockup"><img class="brand-logo" src="/brand/sequo-logo-light.svg" alt="SEQUO" /><small class="brand-caption">{{ w("ADMIN WORKSPACE") }}</small></span><button
          type="button"
          class="icon-button sidebar-close"
          :aria-label="w('Close navigation')"
          @click="mobileNavOpen = false"
        >
          <AdminIcon name="close" />
        </button>
      </div>
      <nav class="nav-list" :aria-label="w('Admin sections')">
        <div
          v-for="group in navigationGroups"
          :key="group.label"
          class="nav-group"
        >
          <p class="nav-group-label">{{ w(group.label) }}</p>
          <a
            v-for="section in group.items"
            :key="section.id"
            class="nav-button"
            :class="{ active: activeSection === section.id }"
            :aria-current="activeSection === section.id ? 'page' : undefined"
            :aria-describedby="section.id === 'notifications' ? notificationDescriptions :
              pendingApplicationCount(partnerSections[section.id]?.kind) ? `partner-pending-${partnerSections[section.id]?.kind}` : undefined"
            :href="workspacePath(section.id)"
            @click="navigateWorkspace($event, section.id)"
          >
            <AdminIcon :name="section.icon" :size="19" /><span class="nav-copy"
              ><strong>{{ w(section.label) }}</strong></span
            ><span
              v-if="
                section.id === 'returns' && returnInspectionCount
              "
              class="nav-count"
              >{{ formatCount(returnInspectionCount) }}</span
            >
            <span
              v-if="pendingApplicationCount(partnerSections[section.id]?.kind)"
              class="partner-count"
              aria-hidden="true"
            >{{ formatCount(pendingApplicationCount(partnerSections[section.id]?.kind)) }}</span>
            <span v-if="section.id === 'notifications' && notificationBadgeCount" class="partner-count" aria-hidden="true">
              {{ formatCount(notificationBadgeCount) }}
            </span>
          </a>
        </div>
      </nav>
    </aside>
    <span
      v-for="kind in partnerKinds"
      :id="`partner-pending-${kind}`"
      :key="kind"
      hidden
    >{{ pendingApplicationDescription(kind, pendingApplicationCount(kind)) }}</span>
    <span v-if="unreadNotifications" id="unread-notifications" hidden>{{ unreadNotificationDescription }}</span>
    <span v-if="orderAttentionCount" id="order-attention-notifications-count" hidden>{{ orderAttentionDescription }}</span>
    <section class="workspace">
      <header class="topbar">
        <div class="topbar-breadcrumb">
          <button
            class="icon-button mobile-menu"
            type="button"
            :aria-label="w('Open navigation')"
            :aria-expanded="mobileNavOpen"
            @click="mobileNavOpen = true"
          >
            <AdminIcon name="menu" /></button
          ><span>{{ w("Workspace") }}</span
          ><AdminIcon name="chevron_right" :size="14" /><strong>{{
            w(active.label)
          }}</strong>
        </div>
        <div class="topbar-actions">
          <button
            class="workspace-search"
            type="button"
            :aria-label="w('Search workspace')"
            @click="commandOpen = true"
          >
            <AdminIcon name="search" :size="17" /><span>{{ w("Search workspace") }}</span
            ><kbd>⌘ K</kbd></button
          ><span v-if="developmentAccess" class="environment-badge"
            >{{ w("Development") }}</span
          ><button
            class="icon-button notifications-button"
            type="button"
            :aria-label="w('Open notifications')"
            :aria-describedby="notificationDescriptions"
            @click="selectSection('notifications')"
          >
            <AdminIcon name="notifications" />
            <span v-if="notificationBadgeCount" class="partner-count" aria-hidden="true">
              {{ notificationBadgeCount > 99 ? "99+" : formatCount(notificationBadgeCount) }}
            </span>
          </button>
          <AdminLanguageSwitch />
          <AdminProfileMenu v-if="currentUser" :key="currentUser.id" :account="currentUser"
            :initials="userInitials" @sign-out="signOut">
            <template v-if="releaseId && releaseEnvironment" #release>
              <details class="release-identity">
                <summary>{{ t("Technical details", "Détails techniques") }}</summary>
                <div>{{ w(releaseEnvironmentLabel) }}</div>
                <span class="build-id" :title="releaseId">{{ releaseId }}</span>
              </details>
            </template>
            <template v-if="currentUser.active && isOwner(currentUser.roles)" #actions>
              <OwnerAppleLinkDialog :request="() => apiRequest('/api/admin-auth/apple-link', true, 'POST')" />
            </template>
          </AdminProfileMenu>
        </div>
      </header>
      <div class="workspace-content"
        :class="{
          'dispatch-overview': active.id === 'dashboard',
          'sticky-record-workspace': stickyRecordSections.has(active.id),
          'workspace-content--compact': compactWorkspaceSections.has(active.id),
        }"
        :style="{ '--workspace-heading-height': `${pageHeadingHeight}px` }">
        <div v-if="!workspaceLayer && !(active.id === 'cooperatives' && recordOperations?.showingCooperativeCreate)"
          ref="pageHeadingBar" class="page-heading"
          :class="{ 'sticky-workspace-heading': stickyRecordSections.has(active.id) }">
          <div class="workspace-heading-copy">
            <span v-if="partnerEntry" class="workspace-sticker" :data-kind="partnerEntry.kind" aria-hidden="true">
              <AdminIcon :name="partnerEntry.icon" :size="26" />
            </span>
            <span v-else-if="active.id === 'live-map'" class="workspace-sticker" data-kind="RIDER" aria-hidden="true">
              <AdminIcon name="map" :size="26" />
            </span>
            <span v-else-if="active.id === 'incidents'" class="workspace-sticker" data-kind="INCIDENT" aria-hidden="true">
              <AdminIcon name="warning" :size="26" />
            </span>
            <span v-else-if="active.id === 'kyc-verification'" class="workspace-sticker" data-kind="KYC" aria-hidden="true">
              <AdminIcon name="badge" :size="26" />
            </span>
            <span v-else-if="active.id === 'settlements'" class="workspace-sticker" data-kind="SETTLEMENTS" aria-hidden="true">
              <AdminIcon name="account_balance_wallet" :size="26" />
            </span>
            <div>
              <h1 ref="workspaceHeading" tabindex="-1">{{ w(active.id === "dashboard" ? "Operations overview" : active.title ?? active.label) }}</h1>
              <p>{{ w(active.description) }}</p>
              <div v-if="active.id === 'dashboard'" class="overview-toolbar">
                <AdminIcon name="calendar" :size="15" />
                <span>{{ todayLabel }}</span>
                <span aria-hidden="true">·</span>
                <span>{{ lastSyncLabel }}</span>
              </div>
            </div>
          </div>
          <div class="page-actions">
            <button v-if="layeredSections.has(active.id) && active.id !== 'notifications' && active.id !== 'audit' && active.id !== 'returns' && active.id !== 'payments'"
              ref="workspaceToolsButton" type="button" class="secondary" @click="openWorkspaceTools">
              {{ workspaceToolsLabel }}
              <AdminIcon v-if="active.id === 'users'" name="expand_more" :size="14" />
            </button>
            <template v-if="active.id === 'notifications'">
              <button v-if="testNotificationsEnabled" type="button" class="secondary"
                :aria-disabled="sendingTestNotification || !browserOnline" @click="sendTestNotification">
                {{ sendingTestNotification ? t("Sending…", "Envoi…") : t("Send me a test notification", "M’envoyer une notification de test") }}
              </button>
              <button type="button" class="secondary" @click="openWorkspaceControl('notification-outbox', {})">
                {{ t("Processing queue", "File de traitement") }}
              </button>
              <button type="button" class="secondary" @click="selectSection('audit')">
                {{ t("Activity history", "Historique des activités") }}
              </button>
            </template>
            <details v-if="active.id === 'audit'" class="workspace-history-menu">
              <summary class="secondary">{{ t("Related history", "Historiques associés") }}</summary>
              <div class="workspace-history-links">
                <button v-for="tool in activityTools" :key="tool.id" type="button" class="text-button"
                  @click="openWorkspaceControl(tool.id, {})">
                  {{ t(tool.labels[0], tool.labels[1]) }}<AdminIcon name="chevron_right" :size="15" />
                </button>
              </div>
            </details>
            <button v-if="active.id === 'deliveries'" type="button" class="secondary" @click="showWorkspaceLayer({ kind: 'grouped-deliveries' })">
              {{ t('Grouped deliveries', 'Livraisons groupées') }}
            </button>
            <button v-if="active.id === 'deliveries' || active.id === 'payments'" type="button" class="secondary" @click="showWorkspaceLayer({ kind: 'reports' })">
              {{ active.id === 'deliveries' ? t('Delivery reports', 'Rapports de livraison') : t('Provider updates', 'Mises à jour des prestataires') }}
            </button>
            <template v-if="active.id === 'payments'">
              <button type="button" class="secondary" @click="showWorkspaceLayer({ kind: 'merchant-payouts', candidatesOnly: false })">
                {{ t('Merchant payouts', 'Versements aux commerçants') }}
              </button>
              <button type="button" class="secondary" @click="openWorkspaceControl('payment-providers', {})">
                {{ t('Payment provider status', 'État des prestataires de paiement') }}
              </button>
            </template>
            <button v-if="active.id === 'payments' || active.id === 'commissions'" type="button" class="secondary" @click="showWorkspaceLayer({ kind: 'finance' })">
              {{ t('Finance records', 'Dossiers financiers') }}
            </button>
            <button v-if="active.id === 'commissions'" type="button" class="secondary" @click="showWorkspaceLayer({ kind: 'commission-override' })">
              {{ t('Manage commission overrides', 'Gérer les dérogations de commission') }}
            </button>
            <button
              v-if="partnerReviewerId && partnerEntry"
              type="button"
              class="add-partner"
              :class="{ secondary: partnerEntry.kind === 'HUB' }"
              @click="openPartnerOnboarding"
            >
              <span class="partner-plus" aria-hidden="true">+</span> {{ w(partnerEntry.label) }}
            </button>
            <button
              v-if="exportRows.length"
              class="secondary"
              type="button"
              @click="exportVisibleRows"
            >
              <AdminIcon name="download" :size="16" />{{ active.id === 'returns' || active.id === 'users' ? t('Export CSV', 'Exporter en CSV') : w("Export") }}
            </button>
            <template v-if="active.id === 'returns'">
              <button v-if="!returnOperations?.showingCase" type="button" class="secondary"
                :disabled="!returnOperations || returnOperations.busy || !browserOnline" @click="returnOperations?.refresh()">
                <AdminIcon name="refresh" :size="16" :class="{ spinning: returnOperations?.busy }" />
                {{ t('Refresh returns', 'Actualiser les retours') }}
              </button>
            </template>
            <button
              v-else-if="active.id !== 'kyc-verification' || partnerReviewerId"
              type="button"
              class="secondary"
              :class="{ 'icon-button': active.id !== 'dashboard' }"
              :aria-label="w('Refresh workspace')"
              :aria-disabled="activeLoading || !browserOnline"
              @click="!activeLoading && refreshWorkspace()"
            >
              <AdminIcon
                name="refresh"
                :class="{ spinning: activeLoading }"
                :size="17"
              />
              <template v-if="active.id === 'dashboard'">{{ w("Refresh") }}</template>
            </button>
          </div>
        </div>

        <div class="workspace-refresh-status" role="status">
          <p v-if="workspaceRefreshNotice" class="notice-text">{{ workspaceRefreshNotice }}</p>
          <p v-if="active.id === 'notifications' && !workspaceLayer && testNotificationNotice" class="notice-text">
            {{ messageText(testNotificationNotice) }}
          </p>
        </div>
        <AdminErrorBoundary :reset-key="activeSection" @retry="refreshWorkspace">
        <template v-if="active.id === 'dashboard'">
          <p v-if="dashboardError && !dashboardOverview && !dashboardSnapshot" class="error-text" role="alert">
            {{ messageText(dashboardError) }}
          </p>
          <div class="overview-layout record-split-view">
            <div class="overview-main">
              <section class="metrics-grid" :aria-label="w('Admin dashboard cards')">
                <article v-for="card in overviewKpis" :key="card.label" class="metric-card">
                  <div class="metric-label">
                    <span>{{ card.label }}</span>
                    <AdminIcon :name="card.icon" :size="17" />
                  </div>
                  <strong :class="{ skeleton: dashboardLoading && !dashboardOverview && !dashboardSnapshot }">{{ card.value }}</strong>
                  <p>{{ card.detail }}</p>
                </article>
              </section>
              <section class="panel recent-orders" aria-labelledby="recent-orders-title"
                :style="{ '--recent-orders-heading-height': `${recentOrdersHeadingHeight}px` }">
                <div ref="recentOrdersHeading" class="panel-heading recent-orders-heading">
                  <div>
                    <h2 id="recent-orders-title">{{ w("Recent orders") }}</h2>
                    <p>{{ w("A live view of your latest customer orders.") }}</p>
                  </div>
                  <button
                    ref="viewAllOrders" type="button"
                    class="secondary compact-button"
                    @click="selectSection('orders')"
                  >
                    {{ w("View all orders") }}<AdminIcon name="arrow_forward" :size="15" />
                  </button>
                </div>
                <div
                  v-if="ordersLoading && !ordersLoaded"
                  class="empty-state compact-empty"
                  role="status"
                >
                  <span class="loader" />{{ w("Loading orders…") }}
                </div>
                <p v-else-if="ordersError && !ordersLoaded" class="error-text" role="alert">{{ messageText(ordersError) }}</p>
                <div v-else-if="!recentOrders.length" class="empty-state">
                  <span class="empty-icon"
                    ><AdminIcon name="receipt_long" :size="27"
                  /></span>
                  <h3>{{ w("No orders yet") }}</h3>
                  <p>{{ w("New orders will appear here as your operation gets moving.") }}</p>
                </div>
                <div v-else ref="overviewList" class="resource-table-wrap" tabindex="0" role="region" :aria-label="t('Order table', 'Tableau des commandes')">
                  <table class="resource-table">
                    <thead>
                      <tr>
                        <th scope="col">{{ w("Order") }}</th>
                        <th scope="col">{{ w("Delivery") }}</th>
                        <th scope="col">{{ w("Amount") }}</th>
                        <th scope="col">{{ w("Payment") }}</th>
                        <th scope="col">{{ w("Status") }}</th>
                        <th scope="col" class="overview-order-action">{{ t("Action", "Action") }}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="order in recentOrders" :key="order.id" :class="{ 'row-selected': overviewOrder?.id === order.id }"
                        @click="previewOverviewOrder(order, $event)">
                        <td>
                          <strong class="record-id">{{ referenceText(order) }}</strong
                          ><small>{{ formatTimestamp(order.createdAt) }}</small>
                        </td>
                        <td>
                          {{ formatAdminCode(order.route, adminLanguage)
                          }}<small>{{ formatAdminCode(order.serviceLevel, adminLanguage) }}</small>
                        </td>
                        <td class="money-cell">
                          {{ formatAmount(order.totalCfa) }} CFA
                        </td>
                        <td>
                          <span
                            class="status-pill"
                            :class="statusTone(order.paymentStatus)"
                            >{{ formatAdminCode(order.paymentStatus, adminLanguage) }}</span
                          >
                        </td>
                        <td>
                          <span
                            class="status-pill"
                            :class="statusTone(order.orderStatus)"
                            >{{ formatAdminCode(order.orderStatus, adminLanguage) }}</span
                          >
                        </td>
                        <td class="overview-order-action">
                          <button type="button" class="icon-button overview-order-trigger" :value="order.id"
                            :aria-label="t(`Preview order ${referenceText(order)}`, `Aperçu de la commande ${referenceText(order)}`)"
                            :aria-expanded="overviewRailTab === 'quick-view' && overviewOrder?.id === order.id"
                            :aria-controls="overviewQuickViewId"
                            @click.stop="previewOverviewOrder(order, $event)"
                          >
                            <AdminIcon name="arrow_forward" :size="16" />
                          </button>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
            <AdminOverviewRail v-model:tab="overviewRailTab" :quick-view-id="overviewQuickViewId"
              :order="overviewOrder" :signals="overviewOrderSignals" :request="apiRequest"
              :items="priorityActions" :has-oldest-order="Boolean(oldestPreparationOrder)"
              :can-add-merchant="Boolean(partnerReviewerId)" :online="browserOnline" :live="liveConnected"
              :last-sync="lastApiReadLabel" :api-refresh-incomplete="Boolean(dashboardError || ordersError || workspaceConnectionError)"
              @open-order="openOrder" @close-order="closeOverviewOrder" @queue="openDashboardQueue"
              @open-oldest="oldestPreparationOrder && openService('orders', 'order-detail', { orderId: oldestPreparationOrder })"
              @dispatch="selectSection('deliveries')" @add-merchant="openMerchantOnboarding" />
            <article class="panel activity-panel">
              <div class="panel-heading">
                <div>
                  <h2>{{ w("Order activity") }}</h2>
                  <p v-if="sampledOrderActivity">{{ orderActivitySampleLabel }}</p>
                  <p v-else>{{ t("Orders from the last seven days", "Commandes des sept derniers jours") }}</p>
                </div>
                <span class="period-chip">{{ w("Last 7 days") }}</span>
              </div>
              <div
                v-if="ordersLoading && !ordersLoaded"
                class="empty-state chart-empty"
                role="status"
              >
                <span class="loader" />{{ w("Loading order activity…") }}
              </div>
              <div v-else-if="ordersError && !ordersLoaded" class="empty-state chart-empty" role="alert">
                <AdminIcon name="warning" :size="24" />
                <p>{{ messageText(ordersError) }}</p>
                <button class="text-button" type="button" @click="loadOrders">
                  {{ w("Try again") }}
                </button>
              </div>
              <template v-else
                ><div class="chart-summary">
                  <strong>{{ formatCount(chartTotal) }}</strong
                  ><span>{{ sampledOrderActivity ? t("orders in the sample", "commandes dans l’échantillon") : w("orders in this period") }}</span>
                </div>
                <div
                  class="activity-chart"
                  role="img"
                  :aria-label="activityChartLabel"
                >
                  <div class="chart-grid-lines">
                    <span /><span /><span /><span />
                  </div>
                  <div
                    v-for="day in orderActivity"
                    :key="day.key"
                    class="chart-column"
                  >
                    <div class="chart-column-space">
                      <span
                        class="chart-bar"
                        :style="{ height: `${day.height}%` }"
                        :title="dailyOrdersLabel(day)"
                        ><small v-if="day.count">{{ day.count }}</small></span
                      >
                    </div>
                    <span class="chart-day">{{ day.label }}</span>
                  </div>
                  <div v-if="chartTotal === 0" class="chart-no-data">
                    {{ w("No orders recorded in this period") }}
                  </div>
                </div></template
              >
            </article>
          </div>
          <LocalFixtureGuide
            v-if="localDevelopmentPage && developmentAccess && currentUser"
            :actor-id="currentUser.id"
            :request="apiRequest"
            @navigate="openLocalFixtureScenario"
          />
        </template>
        <template v-else>
          <div v-show="!workspaceLayer" class="workspace-primary">
          <!-- Existing guarded domain workflows and live record tables. -->
          <section
            v-if="!isWorkspaceFeatureAvailable(active.id) && (active.id !== 'kyc-verification' || partnerReviewerId)"
            class="panel" :aria-busy="workspaceCapabilitiesLoading"
          >
            <p role="status">
              {{ workspaceCapabilitiesLoading
                ? t('Checking workspace availability…', 'Vérification de la disponibilité de cet espace…')
                : t('This workspace is unavailable on the current API release.', 'Cet espace est indisponible avec la version actuelle de l’API.') }}
            </p>
            <button type="button" class="secondary" :disabled="!browserOnline || workspaceCapabilitiesLoading"
              @click="refreshWorkspaceCapabilities">
              {{ t('Check availability again', 'Vérifier de nouveau la disponibilité') }}
            </button>
          </section>
          <LiveFleetWorkspace
            v-else-if="active.id === 'live-map' && currentUser"
            ref="liveFleetWorkspace"
            :key="currentUser.id"
            :request="apiRequest"
            :active="!workspaceLayer"
            :online="browserOnline"
            :live="liveConnected"
            @open-delivery="openDelivery"
            @open-rider="openCatalogRiderRecord({ id: $event })"
          />
          <IncidentQueueWorkspace
            v-else-if="active.id === 'incidents' && currentUser"
            ref="incidentQueueWorkspace"
            :key="currentUser.id"
            :request="apiRequest"
            :active="!workspaceLayer"
            :online="browserOnline"
            :live="liveConnected"
            :request-incident-photo="requestDeliveryIncidentPhoto"
            @open-delivery="openDelivery"
          />
          <template v-else-if="active.id === 'kyc-verification'">
            <KycVerificationWorkspace v-if="partnerReviewerId" ref="kycWorkspace" :key="partnerReviewerId"
              :request="apiRequest" :actor-id="partnerReviewerId" :online="browserOnline"
              :download-evidence="downloadPartnerEvidence"
              :payout-accounts-available="supportsWorkspaceFeature('rider-payout-accounts')"
              @changed="onPartnerOnboardingChanged" @manage="openKycPartnerSettings" @open-accounts="openKycAccounts" />
            <AdminPermissionNotice v-else>
              {{ t('Only staff managers and owners can review verification applications.',
                'Seuls les responsables du personnel et les propriétaires peuvent examiner les dossiers de vérification.') }}
            </AdminPermissionNotice>
          </template>
          <DeliveryQueue
            v-else-if="active.id === 'deliveries'"
            ref="deliveryQueue"
            :key="currentUser?.id"
            :request="apiRequest"
            @open-delivery="openDelivery"
          />
          <RiderSettlementWorkspace
            v-else-if="active.id === 'settlements' && currentUser"
            ref="riderSettlementWorkspace"
            :key="currentUser.id"
            :request="apiRequest"
            :online="browserOnline"
            :active="!workspaceLayer"
            :live="liveConnected"
            :can-review-accounts="canManagePartnerPersonnel && supportsWorkspaceFeature('rider-payout-accounts')"
            @open-rider="openCatalogRiderRecord({ id: $event.id, displayName: $event.displayName }, 'pay')"
            @open-finance="showWorkspaceLayer({ kind: 'finance' })"
          />
          <PaymentInvestigationPanel
            v-else-if="active.id === 'payments'"
            ref="paymentInvestigation"
            :key="currentUser?.id"
            :request="apiRequest"
            :initial-checkout-id="localFixtureTarget?.ids.checkoutId"
            @open-order="openService('orders', 'order-detail', { orderId: $event })"
          />
          <AdminUsersDirectory
            v-else-if="active.id === 'users'"
            v-model:query="userSearch"
            v-model:role="userRoleFilter"
            v-model:group="userGroup"
            v-model:state="userStateFilter"
            v-model:selected-id="selectedUserId"
            :users="adminUsers" :counts="userCounts"
            :loading="usersLoading" :loaded="directoryLoaded.users" :error="messageText(usersError)"
            :page="userPage" :has-next="moreUsers"
            @change-page="loadUsers" @open-details="openUserAccount"
          />

          <PartnerApplicationsWorkspace
            v-else-if="active.id === 'merchants'"
            ref="partnerApplicationsWorkspace"
            :key="currentUser?.id"
            :active="!workspaceLayer"
            :request="apiRequest"
            :reviewer-id="partnerReviewerId"
            kind="VENDOR"
            :pending-count="pendingApplications.VENDOR"
            :online="browserOnline"
            @open-application="openPartnerApplication"
          >
            <template #directory>
              <article class="panel">
                <div class="panel-heading">
                  <div>
                    <p class="eyebrow">{{ w("Commerce operations") }}</p>
                    <h2>{{ w("Merchants") }}</h2>
                  </div>
                  <div class="merchant-heading-actions">
                    <MerchantReportsPanel v-if="currentUser?.active" :request="apiRequest" @changed="loadMerchants(merchantPage)" />
                    <button
                      class="secondary"
                      type="button"
                      :aria-disabled="merchantsLoading"
                      @click="!merchantsLoading && refreshWorkspace()"
                    >
                      <AdminIcon name="refresh" :size="16" :class="{ spinning: merchantsLoading }" />
                      {{ w("Refresh") }}
                    </button>
                  </div>
                </div>
                <p v-if="merchantsError && !directoryLoaded.merchants" class="error-text" role="alert">
                  {{ messageText(merchantsError) }}
                </p>
                <p v-else-if="merchantsLoading && !directoryLoaded.merchants" role="status">{{ w("Loading merchants…") }}</p>
                <p v-else-if="!adminMerchants.length" role="status">
                  {{ w("No merchants match this search.") }}
                </p>
                <input
                  v-model="merchantSearch"
                  type="search"
                  maxlength="160"
                  :aria-label="w('Search all merchants')"
                  :placeholder="t('Search by shop, owner or reference', 'Rechercher par boutique, propriétaire ou référence')"
                />
                <nav v-if="merchantPage || moreMerchants" class="filters directory-pages" :aria-label="w('Merchant pages')">
                  <button type="button" class="secondary" :disabled="merchantPage === 0" :aria-disabled="merchantsLoading" @click="!merchantsLoading && loadMerchants(merchantPage - 1)">{{ w("Previous") }}</button>
                  <span aria-live="polite">{{ w("Page") }} {{ merchantPage + 1 }}</span>
                  <button type="button" class="secondary" :disabled="!moreMerchants" :aria-disabled="merchantsLoading" @click="!merchantsLoading && loadMerchants(merchantPage + 1)">{{ w("Next") }}</button>
                </nav>
                <div
                  v-if="adminMerchants.length"
                  class="split-panel merchants-split-panel record-split-view"
                >
                  <div class="table" role="table" :aria-label="w('Merchant list')">
                    <div class="table-row merchant-row table-head" role="row">
                      <span role="columnheader">{{ w("Merchant") }}</span>
                      <span role="columnheader">{{ t("Commission", "Commission") }}</span>
                      <span role="columnheader">{{ w("Status") }}</span>
                    </div>
                    <button
                      v-for="merchant in adminMerchants"
                      :key="merchant.id"
                      class="table-row merchant-row selectable-row"
                      :class="{ 'row-selected': selectedMerchant?.id === merchant.id }"
                      :aria-current="selectedMerchant?.id === merchant.id ? 'true' : undefined"
                      type="button"
                      @click="selectedMerchantId = merchant.id; revealStackedRecord($event)"
                    >
                      <span>
                        <strong>{{ merchant.name }}</strong>
                        <small>{{ merchant.supportReference || referenceText(merchant) }}</small>
                      </span>
                      <span>{{ (merchant.commissionRateBps / 10_000).toLocaleString(t("en-US", "fr-FR"), {
                        style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2,
                      }) }}</span>
                      <span>{{ humanize(merchant.status) }}</span>
                    </button>
                  </div>
                  <MerchantShopDetails v-if="selectedMerchant"
                    :merchant="selectedMerchant" :request="apiRequest"
                    :refresh-key="controlRefreshKey" :can-manage-team="canManagePartnerPersonnel"
                    :can-assist="Boolean(currentUser?.active && hasAdminRole(currentUser.roles, 'ADMIN'))"
                    @open-listings="openMerchantListings(selectedMerchant)"
                    @open-store="openService('merchants', 'merchant-store-settings', { merchantId: selectedMerchant.id })"
                    @open-team="openService('users', 'merchant-memberships', { merchantId: selectedMerchant.id })"
                    @open-owner="openUserAccount"
                    @assist="mode => selectedMerchant && openMerchantSupportOffer(selectedMerchant, mode)" />
                </div>
              </article>
            </template>
          </PartnerApplicationsWorkspace>

          <article v-else-if="active.id === 'orders' && dashboardQueue === 'merchant-preparation'" class="panel">
            <header class="panel-heading">
              <div>
                <h2>{{ t("Merchant preparation queue", "File de préparation des commerçants") }}</h2>
                <p>{{ t("Up to 20 oldest merchant order parts still waiting to be prepared.", "Jusqu’à 20 commandes commerçants parmi les plus anciennes en attente de préparation.") }}</p>
              </div>
              <button type="button" class="secondary" @click="dashboardQueue = null">
                {{ t("All orders", "Toutes les commandes") }}
              </button>
            </header>
            <div v-if="dashboardError && !dashboardSnapshot">
              <p class="error-text" role="alert">{{ messageText(dashboardError) }}</p>
              <button type="button" class="text-button" :disabled="!browserOnline" @click="loadPreparationQueue">{{ w("Try again") }}</button>
            </div>
            <p v-if="dashboardLoading && !dashboardSnapshot" role="status">{{ t("Loading the preparation queue…", "Chargement de la file de préparation…") }}</p>
            <p v-else-if="dashboardSnapshot && !dashboardSnapshot.merchantFulfillment?.oldestSellerItems?.length" role="status">
              {{ t("No merchant orders are waiting for preparation.", "Aucune commande commerçant n’est en attente de préparation.") }}
            </p>
            <div v-if="dashboardSnapshot?.merchantFulfillment?.oldestSellerItems?.length" class="resource-table-wrap">
              <table class="resource-table" :aria-label="t('Merchant preparation queue', 'File de préparation des commerçants')">
                <thead>
                  <tr>
                    <th scope="col">{{ w("Order") }}</th>
                    <th scope="col">{{ w("Status") }}</th>
                    <th scope="col">{{ t("Last update", "Dernière mise à jour") }}</th>
                    <th scope="col"><span class="sr-only">{{ t("Open", "Ouvrir") }}</span></th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="item in dashboardSnapshot.merchantFulfillment.oldestSellerItems" :key="item.subOrderId">
                    <td>{{ referenceText(adminOrders.find(order => order.id === item.orderId), "id", t("Reference unavailable", "Référence indisponible")) }}</td>
                    <td>{{ formatAdminCode(item.status, adminLanguage) }}</td>
                    <td>{{ formatTimestamp(item.updatedAt) }}</td>
                    <td><button type="button" class="text-button" @click="openWorkspaceControl('merchant-order-detail', { subOrderId: item.subOrderId })">
                      {{ t("Open merchant order", "Ouvrir la commande commerçant") }}
                      <AdminIcon name="chevron_right" :size="15" />
                    </button></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </article>
          <AdminOrdersWorkspace
            v-else-if="active.id === 'orders'"
            ref="ordersWorkspace"
            :key="currentUser?.id"
            :request="apiRequest"
            :active="!workspaceLayer"
            :online="browserOnline"
            @open-order="openOrder"
          />

          <PartnerApplicationsWorkspace
            v-else-if="active.id === 'relay' && currentUser"
            ref="partnerApplicationsWorkspace"
            :key="currentUser.id"
            :active="!workspaceLayer"
            :request="apiRequest"
            :reviewer-id="partnerReviewerId"
            kind="HUB"
            :pending-count="pendingApplications.HUB"
            :online="browserOnline"
            @open-application="openPartnerApplication"
          >
            <template #directory>
              <RelayAdministrationPanel
                ref="relayAdministration"
                :key="currentUser.id"
                :managed-onboarding="Boolean(partnerReviewerId)"
                :request="apiRequest"
                :actor-id="currentUser.id"
                :roles="currentUser.roles"
                :operations-working="workspaceWorking"
                @changed="onControlChanged"
                @live-read-ready="queueLiveWorkspaceRefresh(['LOCKERS'])"
                @open-control="openWorkspaceControl"
                @open-account="openUserAccount"
              >
                <template #parcels>
                  <article class="panel relay-parcel-panel">
                    <p v-if="sectionLoading && loadedSection !== 'relay'" role="status">{{ w("Loading") }}…</p>
                    <p v-else-if="sectionError && loadedSection !== 'relay'" class="error-text" role="alert">{{ messageText(sectionError) }}</p>
                    <AdminSummaryTables v-else :groups="sectionGroups" />
                  </article>
                </template>
                <template #operator-link>
                  <a :href="relayOperationsUrl"
                    :target="localDevelopmentPage && developmentAccess ? undefined : '_blank'"
                    rel="noopener noreferrer"
                  >{{ t("Relay operator portal", "Portail des opérateurs relais") }}</a>
                </template>
                <template #operations="{ siteId, controlIds }">
                  <OperationsControlPanel
                    ref="serviceControls"
                    category="relay"
                    :request="apiRequest"
                    :actor-id="currentUser.id"
                    :roles="currentUser.roles"
                    :control-ids="controlIds"
                    :record-values="siteId ? { relayPointId: siteId } : undefined"
                    tool-layer
                    @changed="onControlChanged"
                  />
                </template>
              </RelayAdministrationPanel>
            </template>
          </PartnerApplicationsWorkspace>

          <ReturnOperationsPanel
            v-else-if="active.id === 'returns' && currentUser"
            ref="returnOperations"
            :key="currentUser.id"
            :initial-return-id="localFixtureTarget?.ids.returnId"
            :initial-queue="dashboardQueue === 'return-inspection' ? 'inspection' : undefined"
            :actor-id="currentUser.id"
            :roles="currentUser.roles"
            :request="apiRequest"
          />

          <RecordOperationsWorkspace
            v-else-if="currentUser && (active.id === 'cooperatives' || active.id === 'negotiations' || active.id === 'benefits')"
            ref="recordOperations"
            :key="`${currentUser.id}:${active.id}`"
            :category="active.id"
            :actor-id="currentUser.id"
            :roles="currentUser.roles"
            :request="apiRequest"
            @changed="onControlChanged"
          />

          <article v-else-if="active.id === 'settings'" class="panel">
            <div class="panel-heading">
              <h2>{{ t("Current settings", "Paramètres en vigueur") }}</h2>
              <button class="secondary" type="button" :aria-disabled="sectionLoading" @click="!sectionLoading && refreshWorkspace()">
                <AdminIcon name="refresh" :size="16" :class="{ spinning: sectionLoading }" />{{ w("Refresh") }}
              </button>
            </div>
            <p v-if="sectionLoading && loadedSection !== 'settings'" role="status">{{ w("Loading") }}…</p>
            <p v-else-if="sectionError && loadedSection !== 'settings'" class="error-text" role="alert">{{ messageText(sectionError) }}</p>
            <template v-else>
              <AdminSummaryTables :groups="sectionGroups.filter(group => !group.policyKey)" />
              <BusinessPolicyRows
                :groups="sectionGroups.filter(group => group.policyKey)"
                :allow-edits="hasAdminRole(currentUser?.roles ?? [], 'ADMIN')"
                @edit-pricing="showWorkspaceLayer({ kind: 'controls', control: 'delivery-price-management' })"
                @edit-commission="openCommissionSettings"
              />
            </template>
          </article>

          <article v-else-if="isLegacyDataSection" class="panel">
            <div class="panel-heading">
              <div>
                <p class="eyebrow">
                  {{
                    w(active.id === "commissions"
                      ? "Operations"
                      : "Read only")
                  }}
                </p>
                <h2>{{ w(active.label) }}</h2>
              </div>
              <button
                class="secondary"
                type="button"
                :aria-disabled="sectionLoading"
                @click="!sectionLoading && refreshWorkspace()"
              >
                <AdminIcon name="refresh" :size="16" :class="{ spinning: sectionLoading }" />
                {{ w("Refresh") }}
              </button>
            </div>
            <p v-if="sectionLoading && loadedSection !== active.id" role="status">
              {{ w("Loading") }} {{ w(active.label).toLowerCase() }}…
            </p>
            <p v-else-if="sectionError && loadedSection !== active.id" class="error-text" role="alert">
              {{ messageText(sectionError) }}
            </p>
            <AdminSummaryTables v-else :groups="sectionGroups" />
          </article>

          <PartnerOnboardingPanel
            v-if="partnerReviewerId && partnerEntry"
            ref="partnerOnboarding"
            :key="`${partnerReviewerId}:${partnerEntry.kind}`"
            :kind="partnerEntry.kind"
            :pending-count="pendingApplicationCount(partnerEntry.kind)"
            :kyc-queue-available="isWorkspaceFeatureAvailable('kyc-verification')"
            :request="apiRequest"
            :actor-id="partnerReviewerId"
            :download-evidence="downloadPartnerEvidence"
            @changed="onPartnerOnboardingChanged"
            @review-updated="onPartnerReviewUpdated"
            @manage="openPartnerSettings"
          />
          <AdminCatalogWorkspace
            ref="catalogWorkspace"
            v-if="currentUser && active.id === 'catalog'"
            :key="`${currentUser.id}:catalog:${catalogShop?.id ?? ''}`"
            :request="apiRequest"
            :request-library-photo="readProductLibraryPhoto"
            :roles="currentUser.roles"
            :refresh-key="controlRefreshKey"
            :active="!workspaceLayer"
            :initial-shop="catalogShop"
            :can-add-shop="Boolean(partnerReviewerId)"
            @add-shop="openMerchantOnboarding"
            @open-product="openCatalogRiderRecord"
          />
          <PartnerApplicationsWorkspace
            v-if="currentUser && active.id === 'riders'"
            ref="partnerApplicationsWorkspace"
            :active="!workspaceLayer"
            :key="currentUser.id"
            :request="apiRequest"
            :reviewer-id="partnerReviewerId"
            kind="RIDER"
            :pending-count="pendingApplications.RIDER"
            :online="browserOnline"
            @open-application="openPartnerApplication"
          >
            <template #directory="{ visible }">
              <RiderRoster
                ref="riderRoster"
                :active="!workspaceLayer && visible"
                :request="apiRequest"
                :monitoring-available="supportsWorkspaceFeature('rider-monitor')"
                @open-rider="openCatalogRiderRecord"
                @open-mission="openDelivery"
                @open-directory="showWorkspaceLayer({ kind: 'rider-directory' })"
              />
            </template>
          </PartnerApplicationsWorkspace>
          <AdminOrderAttentionNotifications v-if="!workspaceLayer && active.id === 'notifications' && currentUser"
            :key="currentUser.id" :request="apiRequest" :online="browserOnline" :refresh-key="orderAttentionRefreshKey"
            @open-order="openService('orders', 'order-detail', { orderId: $event })" />
          <OperationsControlPanel
            v-if="!workspaceLayer && (active.id === 'notifications' || active.id === 'audit')"
            ref="serviceControls"
            :key="`${currentUser?.id}:${activeSection}:primary`"
            :category="activeSection"
            :request="apiRequest"
            :actor-id="currentUser?.id || ''"
            :roles="currentUser?.roles || []"
            :control-ids="[active.id === 'notifications' ? 'notification-inbox' : 'activity-journal']"
            tool-layer
            @changed="active.id === 'notifications' ? queueNotificationRefresh() : onControlChanged()"
          />
          <OperationsControlPanel
            v-if="!['live-map', 'incidents', 'kyc-verification', 'settlements', 'relay', 'catalog', 'riders', 'cooperatives', 'negotiations', 'benefits', 'settings'].includes(active.id) && !layeredSections.has(active.id)"
            ref="serviceControls"
            :key="`${currentUser?.id}:${activeSection}`"
            :category="activeSection"
            :request="apiRequest"
            :actor-id="currentUser?.id || ''"
            :roles="currentUser?.roles || []"
            @changed="onControlChanged"
          />
          </div>

          <section v-if="workspaceLayer" class="workspace-layer" aria-labelledby="workspace-layer-title">
            <header v-if="!orderToolsLayer" class="workspace-layer-header"
              :class="{ 'account-tools-back-row': workspaceLayer.kind === 'account-tools' }">
              <button type="button" class="secondary" :disabled="workspaceWorking" @click="closeWorkspaceLayer">
                <AdminIcon class="workspace-back-icon" name="chevron_right" :size="16" />{{ workspaceBackLabel }}
              </button>
              <h1 v-if="workspaceLayer.kind !== 'account-tools'" id="workspace-layer-title" ref="workspaceLayerHeading" tabindex="-1">{{ workspaceLayerTitle }}</h1>
            </header>
            <h1 v-else id="workspace-layer-title" ref="workspaceLayerHeading" class="sr-only" tabindex="-1">{{ workspaceLayerTitle }}</h1>
            <AdminErrorBoundary :reset-key="workspaceLayerKey" @retry="refreshWorkspace">
            <template v-if="orderToolsLayer" #error-actions>
              <button type="button" class="secondary" :disabled="workspaceWorking" @click="closeWorkspaceLayer">
                <AdminIcon class="workspace-back-icon" name="chevron_right" :size="16" />{{ workspaceBackLabel }}
              </button>
            </template>
            <OperationsControlPanel
              v-if="workspaceLayer.kind === 'controls'"
              ref="serviceControls"
              :key="workspaceLayerKey"
              :category="accountAuditLayer ? 'audit' : workspaceLayer.deliveryMission ? 'deliveries' : activeSection"
              :request="apiRequest"
              :actor-id="currentUser?.id || ''"
              :roles="currentUser?.roles || []"
              :initial-control="workspaceLayer.control"
              :initial-values="workspaceLayer.values"
              :control-ids="(accountAuditLayer || active.id === 'notifications' || active.id === 'audit' || active.id === 'settings') && workspaceLayer.control ? [workspaceLayer.control] : undefined"
              :record-values="accountAuditLayer ? accountAuditScope : undefined"
              :delivery-mission="workspaceLayer.deliveryMission"
              :request-delivery-incident-photo="requestDeliveryIncidentPhoto"
              tool-layer
              @changed="onControlChanged"
              @order-cancellation-opened="openOrderCancellationReview"
            >
              <template v-if="orderToolsLayer" #order-navigation>
                <button type="button" class="secondary order-workspace-back" :disabled="workspaceWorking" @click="closeWorkspaceLayer">
                  <AdminIcon class="workspace-back-icon" name="chevron_right" :size="16" />{{ workspaceBackLabel }}
                </button>
              </template>
            </OperationsControlPanel>
            <AdminAccountTools v-else-if="workspaceLayer.kind === 'account-tools' && currentUser"
              :roles="currentUser.roles" :actor-id="currentUser.id" :request="apiRequest"
              :online="browserOnline" :refresh-key="accountToolsRefreshKey"
              v-model:group="accountToolsGroup" @open="openAccountTool"
            >
              <template #heading>
                <h1 id="workspace-layer-title" ref="workspaceLayerHeading" tabindex="-1">{{ workspaceLayerTitle }}</h1>
              </template>
            </AdminAccountTools>
            <template v-else-if="workspaceLayer.kind === 'merchant-support-offer' && currentUser">
              <MerchantSupportLibraryOffer v-if="workspaceLayer.mode === 'library'"
                ref="merchantLibraryOffer" :key="workspaceLayerKey" :shop="workspaceLayer.shop"
                :api-base-url="apiBaseUrl" :request="apiRequest"
                @changed="onControlChanged"
                @open-listings="openMerchantListings(workspaceLayer.shop)" />
              <template v-else>
                <p class="subtle">
                  {{ t("Shop", "Boutique") }} · <strong>{{ workspaceLayer.shop.name }}</strong>
                  <template v-if="workspaceLayer.shop.reference"> · {{ workspaceLayer.shop.reference }}</template>
                </p>
                <OperationsControlPanel
                  ref="serviceControls"
                  :key="workspaceLayerKey"
                  category="catalog"
                  :request="apiRequest"
                  :actor-id="currentUser.id"
                  :roles="currentUser.roles"
                  :control-ids="['merchant-support-offer']"
                  initial-control="merchant-support-offer"
                  initial-action="create"
                  :record-values="{ merchantId: workspaceLayer.shop.id }"
                  action-only
                  tool-layer
                  @changed="onControlChanged"
                />
              </template>
            </template>
            <CatalogRiderRecord
              v-else-if="workspaceLayer.kind === 'catalog-rider-record' && currentUser"
              ref="catalogRiderRecord"
              :key="workspaceLayerKey"
              :category="workspaceLayer.category"
              :record-id="workspaceLayer.id"
              :linked-user-id="workspaceLayer.userId"
              :merchant-name="workspaceLayer.merchantName"
              :initial-pane="workspaceLayer.initialPane"
              :request="apiRequest"
              :download-payout-identity-photo="downloadPayoutIdentityPhoto"
              :payout-accounts-available="supportsWorkspaceFeature('rider-payout-accounts')"
              :actor-id="currentUser.id"
              :roles="currentUser.roles"
              @changed="onControlChanged"
              @open-mission="openDelivery"
              @open-account="openUserAccount"
            />
            <template v-else-if="workspaceLayer.kind === 'user-account' && currentUser">
              <nav v-if="canEditPersonnelProfiles" class="user-account-tabs" :aria-label="t('User account tools', 'Outils du compte utilisateur')">
                <button type="button" class="secondary" :aria-current="workspaceLayer.pane === 'access' ? 'page' : undefined"
                  :disabled="workspaceWorking" @click="switchUserAccountPane('access')">
                  {{ t("Access and roles", "Accès et rôles") }}
                </button>
                <button type="button" class="secondary" :aria-current="workspaceLayer.pane === 'profile' ? 'page' : undefined"
                  :disabled="workspaceWorking" @click="switchUserAccountPane('profile')">
                  {{ t("Edit profile", "Modifier le profil") }}
                </button>
              </nav>
              <OperationsControlPanel
                ref="serviceControls"
                :key="workspaceLayerKey"
                category="users"
                :request="apiRequest"
                :actor-id="currentUser.id"
                :roles="currentUser.roles"
                :control-ids="[workspaceLayer.pane === 'profile' && canEditPersonnelProfiles ? 'owner-accounts' : 'user-access-management']"
                :record-id="workspaceLayer.userId"
                :record-values="{ userId: workspaceLayer.userId }"
                tool-layer
                @changed="onControlChanged"
              >
                <template v-if="workspaceLayer.pane === 'access' || !canEditPersonnelProfiles" #record-context="{ record }">
                  <AccountProviderCard :provider="accountProvider(record)" />
                </template>
              </OperationsControlPanel>
            </template>
            <OperationsControlPanel
              v-else-if="workspaceLayer.kind === 'rider-directory' && currentUser"
              ref="serviceControls"
              category="riders"
              :request="apiRequest"
              :actor-id="currentUser.id"
              :roles="currentUser.roles"
              :control-ids="['couriers']"
              :action-ids="[]"
              open-records
              tool-layer
              @record-opened="openCatalogRiderRecord"
            />
            <ConsolidationPanel
              v-else-if="workspaceLayer.kind === 'grouped-deliveries'"
              ref="groupedDeliveries"
              :initial-manifest-id="localFixtureTarget?.ids.manifestId"
              :request="apiRequest"
            />
            <FinanceLedgerPanel v-else-if="workspaceLayer.kind === 'finance'" ref="financeLedger" :request="apiRequest" />
            <article v-else-if="workspaceLayer.kind === 'merchant-payouts'" class="panel">
              <div class="panel-heading">
                <label>
                  <input v-model="workspaceLayer.candidatesOnly" type="checkbox" />
                  {{ t('Payout candidates only', 'Versements à examiner uniquement') }}
                </label>
                <div class="page-actions">
                  <button type="button" class="secondary" @click="openWorkspaceControl('merchant-payouts', {})">
                    {{ t('Merchant settlement history', 'Historique des règlements par commerçant') }}
                  </button>
                  <button type="button" class="secondary" @click="openWorkspaceControl('payout-eligibility', {})">
                    {{ t('Evaluate payout eligibility', 'Évaluer l’éligibilité au versement') }}
                  </button>
                  <button type="button" class="secondary" :aria-disabled="sectionLoading" @click="!sectionLoading && loadSection('payments')">
                    {{ t('Refresh', 'Actualiser') }}
                  </button>
                </div>
              </div>
              <p>{{ t('Showing up to 50 records. Open merchant settlement history for more.', 'Jusqu’à 50 dossiers affichés. Consultez l’historique des règlements pour en voir davantage.') }}</p>
              <p v-if="sectionLoading && loadedSection !== 'payments'" role="status">{{ t('Loading payouts…', 'Chargement des versements…') }}</p>
              <p v-else-if="sectionError && loadedSection !== 'payments'" class="error-text" role="alert">{{ messageText(sectionError) }}</p>
              <AdminSummaryTables v-else :groups="paymentReportGroups(sectionGroups, 'merchant-payouts', workspaceLayer.candidatesOnly)" />
            </article>
            <CommissionOverridePanel
              v-else-if="workspaceLayer.kind === 'commission-override' && currentUser"
              ref="commissionOverrides"
              :actor-id="currentUser.id"
              :request="apiRequest"
              @changed="loadSection('commissions')"
            />
            <article v-else-if="workspaceLayer.kind === 'reports'" class="panel">
              <template v-if="active.id === 'payments'">
                <p v-if="sectionLoading && loadedSection !== 'payments'" role="status">{{ t('Loading payment updates…', 'Chargement des mises à jour des paiements…') }}</p>
                <div v-else-if="sectionError && loadedSection !== 'payments'" role="alert">
                  <p class="error-text">{{ messageText(sectionError) }}</p>
                  <button type="button" class="secondary" :disabled="sectionLoading" @click="loadSection('payments')">{{ t('Retry', 'Réessayer') }}</button>
                </div>
                <PaymentProviderUpdates v-if="paymentUpdatesReport" :report="paymentUpdatesReport" @open-payment="openPaymentSession" />
              </template>
              <template v-else>
                <p v-if="sectionLoading && loadedSection !== active.id" role="status">{{ t('Loading reports…', 'Chargement des rapports…') }}</p>
                <p v-else-if="sectionError && loadedSection !== active.id" class="error-text" role="alert">{{ messageText(sectionError) }}</p>
                <AdminSummaryTables v-else :groups="sectionGroups" />
              </template>
            </article>
            </AdminErrorBoundary>
          </section>
        </template>
        </AdminErrorBoundary>
      </div>
    </section>
    <div
      v-if="commandOpen"
      class="modal-backdrop command-backdrop"
      @click.self="commandOpen = false"
    >
      <section
        class="command-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="command-title"
      >
        <div class="command-search">
          <AdminIcon name="search" /><input
            ref="commandSearchInput"
            v-model="commandQuery"
            :placeholder="w('Find a workspace…')"
            :aria-label="w('Find a workspace')"
          /><button
            type="button"
            class="key-button"
            :aria-label="t('Close search', 'Fermer la recherche')"
            @click="commandOpen = false"
          >
            {{ t("Esc", "Échap") }}
          </button>
        </div>
        <p id="command-title" class="nav-group-label">{{ w("Navigate to") }}</p>
        <div class="command-results">
          <button
            v-for="section in commandResults"
            :key="section.id"
            type="button"
            @click="
              selectSection(section.id);
              commandOpen = false;
            "
          >
            <AdminIcon :name="section.icon" :size="18" /><span
              ><strong>{{ w(section.label) }}</strong
              ><small>{{ w(section.description) }}</small></span
            ><AdminIcon name="arrow_forward" :size="15" />
          </button>
          <p v-if="!commandResults.length" class="empty-state compact-empty">
            {{ w("No matching workspace.") }}
          </p>
        </div>
        <footer>
          {{ w("Search pages here. Use each workspace's filters to find records.") }}
        </footer>
      </section>
    </div>
  </main>
</template>

<style scoped>
.merchant-heading-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}
.merchant-heading-actions :deep(button) {
  min-height: 31px;
  font-size: 12px;
}
button[aria-disabled="true"] {
  opacity: 0.5;
  cursor: not-allowed;
}
.workspace-refresh-status {
  position: fixed;
  inset-inline-end: 1rem;
  inset-block-end: 1rem;
  z-index: 45;
  max-inline-size: min(28rem, calc(100vw - 2rem));
  pointer-events: none;
}
.workspace-refresh-status .notice-text {
  margin: 0;
  box-shadow: var(--shadow);
}
</style>
