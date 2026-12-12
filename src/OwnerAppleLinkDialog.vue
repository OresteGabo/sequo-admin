<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref } from "vue";

const props = defineProps<{
  request: () => Promise<{ linkToken: string; expiresAt: string }>;
}>();

const dialog = ref<HTMLDialogElement | null>(null);
const copyButton = ref<HTMLButtonElement | null>(null);
const linkToken = ref("");
const expiryLabel = ref("");
const status = ref("");
const error = ref("");
const pending = ref(false);
let expiresAt = 0;
let expiryTimer: number | undefined;
let generation = 0;

function clearKey() {
  window.clearTimeout(expiryTimer);
  expiryTimer = undefined;
  expiresAt = 0;
  linkToken.value = "";
  expiryLabel.value = "";
}

function reset() {
  generation++;
  clearKey();
  status.value = "";
  error.value = "";
  pending.value = false;
}

function closeDialog() {
  reset();
  dialog.value?.close();
}

function expireKey() {
  clearKey();
  status.value = "This linking key expired. Generate a new one to try again.";
}

async function generateKey() {
  if (!dialog.value?.open || pending.value || linkToken.value) return;
  const requestGeneration = ++generation;
  error.value = "";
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
    expiresAt = expiry;
    linkToken.value = result.linkToken;
    expiryLabel.value = new Date(expiry).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    expiryTimer = window.setTimeout(expireKey, expiry - Date.now());
    await nextTick();
    if (requestGeneration === generation) copyButton.value?.focus();
  } catch (failure) {
    if (requestGeneration === generation) {
      const needsOwnerSignIn = failure instanceof Error && "code" in failure &&
        failure.code === "apple_link_admin_session_required";
      error.value = needsOwnerSignIn
        ? "Sign out, then sign in again as Owner using an email code or phone approval before generating a key."
        : "Could not generate an Apple linking key. Try again.";
    }
  } finally {
    if (requestGeneration === generation) pending.value = false;
  }
}

async function copyKey() {
  if (!linkToken.value) return;
  if (Date.now() >= expiresAt) {
    expireKey();
    return;
  }
  const requestGeneration = generation;
  try {
    await navigator.clipboard.writeText(linkToken.value);
    if (requestGeneration === generation && linkToken.value) status.value = "Linking key copied.";
  } catch {
    if (requestGeneration === generation && linkToken.value) status.value = "Select the linking key and copy it manually.";
  }
}

onBeforeUnmount(reset);
</script>

<template>
  <button class="text-button apple-link-trigger" type="button" @click="dialog?.showModal()">
    Link Apple to Owner account
  </button>
  <dialog
    ref="dialog"
    class="confirm-dialog apple-link-dialog"
    aria-labelledby="apple-link-title"
    aria-describedby="apple-link-instructions"
    @cancel.prevent="closeDialog"
    @keydown.stop
  >
    <h2 id="apple-link-title">Link Apple to Owner account</h2>
    <p id="apple-link-instructions">
      On the Sequo Customer sign-in screen on iPhone, open <strong>… More sign-in options</strong>
      and select <strong>Link Apple to Owner account</strong>. Paste the key, then choose
      <strong>Share My Email</strong> with your Owner address.
      If you’re already signed in, go to <strong>Settings → Switch account</strong> first.
    </p>
    <p>The key works once and expires in 5 minutes.</p>
    <div v-if="linkToken" class="apple-link-key">
      <label for="owner-apple-link-key">One-time linking key</label>
      <div>
        <input id="owner-apple-link-key" :value="linkToken" readonly autocomplete="off" :spellcheck="false" />
        <button ref="copyButton" class="secondary" type="button" @click="copyKey">Copy key</button>
      </div>
      <small>Expires at {{ expiryLabel }}</small>
    </div>
    <p v-if="status" class="notice-text" role="status">{{ status }}</p>
    <p v-if="error" class="error-text" role="alert">{{ error }}</p>
    <div class="dialog-actions">
      <button class="secondary" type="button" @click="closeDialog">Close</button>
      <button v-if="!linkToken" type="button" :disabled="pending" autofocus @click="generateKey">
        {{ pending ? "Generating…" : "Generate key" }}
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
