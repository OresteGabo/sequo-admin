<script setup lang="ts">
import { AdminRequestError, displayAdminError } from './adminErrors'
import { adminLanguage, t } from "./adminLocale";
import { computed, nextTick, onBeforeUnmount, ref } from "vue";

const props = defineProps<{
  request: () => Promise<{ linkToken: string; expiresAt: string }>;
}>();

const dialog = ref<HTMLDialogElement | null>(null);
const copyButton = ref<HTMLButtonElement | null>(null);
const linkToken = ref("");
const messages = {
  expired: ["This linking key expired. Generate a new one to try again.", "Cette clé d’association a expiré. Générez-en une nouvelle pour réessayer."],
  signInRequired: ["Sign out, then sign in again as Owner using an email code or phone approval before generating a key.", "Déconnectez-vous, puis reconnectez-vous en tant que propriétaire avec un code par e-mail ou une approbation sur téléphone avant de générer une clé."],
  generationFailed: ["Could not generate an Apple linking key. Try again.", "Impossible de générer une clé d’association Apple. Réessayez."],
  copied: ["Linking key copied.", "Clé d’association copiée."],
  manualCopy: ["Select the linking key and copy it manually.", "Sélectionnez la clé d’association et copiez-la manuellement."],
} as const;
function displayMessage(key: keyof typeof messages): string {
  const [english, french] = messages[key];
  return t(english, french);
}
const status = ref<keyof typeof messages | "">("");
const error = ref<{ key: "signInRequired" | "generationFailed"; cause: unknown }>();
const errorLabel = computed(() => {
  if (!error.value) return "";
  const fallback = displayMessage(error.value.key);
  return error.value.key === "signInRequired" ? fallback : displayAdminError(error.value.cause, fallback);
});
const pending = ref(false);
const expiresAt = ref(0);
const expiryLabel = computed(() => new Date(expiresAt.value).toLocaleTimeString(
  t('en-US', 'fr-FR'),
  { hour: 'numeric', minute: '2-digit' },
));
let expiryTimer: number | undefined;
let generation = 0;

function clearKey() {
  window.clearTimeout(expiryTimer);
  expiryTimer = undefined;
  expiresAt.value = 0;
  linkToken.value = "";
}

function reset() {
  generation++;
  clearKey();
  status.value = "";
  error.value = undefined;
  pending.value = false;
}

function closeDialog() {
  reset();
  dialog.value?.close();
}

function expireKey() {
  clearKey();
  status.value = "expired";
}

async function generateKey() {
  if (!dialog.value?.open || pending.value || linkToken.value) return;
  const requestGeneration = ++generation;
  error.value = undefined;
  status.value = "";
  pending.value = true;
  try {
    const result = await props.request();
    if (requestGeneration !== generation) return;
    const expiry = Date.parse(result.expiresAt);
    if (typeof result.linkToken !== "string" || !result.linkToken.trim() || !Number.isFinite(expiry)) {
      throw new Error("invalid_link_response");
    }
    if (expiry <= Date.now()) {
      expireKey();
      return;
    }
    expiresAt.value = expiry;
    linkToken.value = result.linkToken;
    expiryTimer = window.setTimeout(expireKey, expiry - Date.now());
    await nextTick();
    if (requestGeneration === generation) copyButton.value?.focus();
  } catch (failure) {
    if (requestGeneration === generation) {
      const needsOwnerSignIn = failure instanceof AdminRequestError && failure.code === "apple_link_admin_session_required";
      error.value = { key: needsOwnerSignIn ? "signInRequired" : "generationFailed", cause: failure };
    }
  } finally {
    if (requestGeneration === generation) pending.value = false;
  }
}

async function copyKey() {
  if (!linkToken.value) return;
  if (Date.now() >= expiresAt.value) {
    expireKey();
    return;
  }
  const requestGeneration = generation;
  try {
    await navigator.clipboard.writeText(linkToken.value);
    if (requestGeneration === generation && linkToken.value) status.value = "copied";
  } catch {
    if (requestGeneration === generation && linkToken.value) status.value = "manualCopy";
  }
}

onBeforeUnmount(reset);
</script>

<template>
  <button class="text-button apple-link-trigger" type="button" @click="dialog?.showModal()">
    {{ t('Link Apple to Owner account', 'Associer Apple au compte Propriétaire') }}
  </button>
  <dialog
    ref="dialog"
    class="confirm-dialog apple-link-dialog"
    aria-labelledby="apple-link-title"
    aria-describedby="apple-link-instructions"
    @cancel.prevent="closeDialog"
    @keydown.stop
  >
    <h2 id="apple-link-title">{{ t('Link Apple to Owner account', 'Associer Apple au compte Propriétaire') }}</h2>
    <p v-if="adminLanguage === 'fr'" id="apple-link-instructions">
      Sur l’écran de connexion de l’application Sequo sur iPhone, ouvrez <strong>… Autres options</strong>
      et choisissez <strong>Associer Apple au compte Propriétaire</strong>. Collez la clé, puis sélectionnez
      <strong>Partager mon adresse e-mail</strong> en utilisant l’adresse de votre compte propriétaire.
      Si vous êtes déjà connecté, allez d’abord dans <strong>Réglages → Changer de compte</strong>.
    </p>
    <p v-else id="apple-link-instructions">
      On the Sequo Customer sign-in screen on iPhone, open <strong>… More sign-in options</strong>
      and select <strong>Link Apple to Owner account</strong>. Paste the key, then choose
      <strong>Share My Email</strong> with your Owner address.
      If you’re already signed in, go to <strong>Settings → Switch account</strong> first.
    </p>
    <p>{{ t('The key works once and expires in 5 minutes.', 'La clé est à usage unique et expire après 5 minutes.') }}</p>
    <div v-if="linkToken" class="apple-link-key">
      <label for="owner-apple-link-key">{{ t('One-time linking key', 'Clé d’association à usage unique') }}</label>
      <div>
        <input id="owner-apple-link-key" :value="linkToken" readonly autocomplete="off" :spellcheck="false" />
        <button ref="copyButton" class="secondary" type="button" @click="copyKey">{{ t('Copy key', 'Copier la clé') }}</button>
      </div>
      <small>{{ t('Expires at', 'Expire à') }} {{ expiryLabel }}</small>
    </div>
    <p v-if="status" class="notice-text" role="status">{{ displayMessage(status) }}</p>
    <p v-if="error" class="error-text" role="alert">{{ errorLabel }}</p>
    <div class="dialog-actions">
      <button class="secondary" type="button" @click="closeDialog">{{ t('Close', 'Fermer') }}</button>
      <button v-if="!linkToken" type="button" :disabled="pending" autofocus @click="generateKey">
        {{ pending ? t('Generating…', 'Génération…') : t('Generate key', 'Générer une clé') }}
      </button>
    </div>
  </dialog>
</template>

<style scoped>
.apple-link-trigger {
  margin-left: 5px;
}
.apple-link-dialog {
  width: min(490px, calc(100% - 32px));
  margin: auto;
  border: 1px solid var(--line);
  color: var(--ink);
}
.apple-link-dialog::backdrop {
  background: #0e251e55;
  backdrop-filter: blur(3px);
}
.apple-link-dialog > p:not([role]) {
  color: var(--ink-soft);
}
.apple-link-dialog > p + p,
.apple-link-key,
.apple-link-dialog > [role] {
  margin-top: 12px;
}
.apple-link-key {
  display: grid;
  gap: 5px;
}
.apple-link-key > div {
  display: flex;
  gap: 8px;
}
.apple-link-key input {
  flex: 1;
  min-width: 0;
  font-family: monospace;
}
.apple-link-key button {
  flex: none;
}
</style>
