import './assets/main.css'
import './assets/dispatch.css'

import { createApp, h, onBeforeUnmount, onMounted, ref } from 'vue'
import AdminErrorBoundary from './AdminErrorBoundary.vue'
import App from './App.vue'
import { appendRequestId } from './adminErrors'
import { t } from './adminLocale'

const notice = ref('')
function showUnexpectedError(cause: unknown) {
  notice.value = appendRequestId(t(
    'An action could not finish. Refresh the affected view before trying again.',
    'Une action n’a pas pu se terminer. Actualisez la vue concernée avant de réessayer.',
  ), cause)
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
        h('button', { type: 'button', class: 'secondary', onClick: () => { notice.value = '' } },
          t('Dismiss', 'Fermer')),
      ]) : null,
    ]
  },
})
app.config.errorHandler = showUnexpectedError
app.mount('#app')
