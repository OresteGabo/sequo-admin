import './assets/main.css'
import './assets/dispatch.css'

import { computed, createApp, h, onBeforeUnmount, onMounted, shallowRef } from 'vue'
import AdminErrorBoundary from './AdminErrorBoundary.vue'
import App from './App.vue'
import { displayAdminError } from './adminErrors'
import { t } from './adminLocale'

const failure = shallowRef<{ cause: unknown }>()
const notice = computed(() => failure.value ? displayAdminError(failure.value.cause, t(
  'An action could not finish. Refresh the affected view before trying again.',
  'Une action n’a pas pu se terminer. Actualisez la vue concernée avant de réessayer.',
)) : '')

function showUnexpectedError(cause: unknown) {
  failure.value = { cause }
}

function onBrowserError(event: ErrorEvent) {
  if (event.error == null) return
  event.preventDefault()
  showUnexpectedError(event.error)
}

function onUnhandledRejection(event: PromiseRejectionEvent) {
  event.preventDefault()
  showUnexpectedError(event.reason)
}

const app = createApp({
  setup() {
    onMounted(() => {
      window.addEventListener('error', onBrowserError)
      window.addEventListener('unhandledrejection', onUnhandledRejection)
    })
    onBeforeUnmount(() => {
      window.removeEventListener('error', onBrowserError)
      window.removeEventListener('unhandledrejection', onUnhandledRejection)
    })
    return () => [
      h(AdminErrorBoundary, { page: true }, { default: () => h(App) }),
      notice.value ? h('aside', { class: 'app-error-notice error-text' }, [
        h('p', { role: 'alert' }, notice.value),
        h('button', { type: 'button', class: 'secondary', onClick: () => { failure.value = undefined } },
          t('Dismiss', 'Fermer')),
      ]) : null,
    ]
  },
})
app.config.errorHandler = showUnexpectedError
app.mount('#app')
