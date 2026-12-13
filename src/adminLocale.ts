import { readonly, ref } from 'vue'

export type AdminLanguage = 'en' | 'fr'

const preferenceKey = 'sequo_admin_language'

function savedLanguage(): AdminLanguage {
  try {
    return window.localStorage.getItem(preferenceKey) === 'fr' ? 'fr' : 'en'
  } catch {
    return 'en'
  }
}

const language = ref<AdminLanguage>(savedLanguage())
export const adminLanguage = readonly(language)

function updateDocumentLanguage() {
  if (typeof document !== 'undefined') document.documentElement.lang = language.value
}

updateDocumentLanguage()

export function setAdminLanguage(value: AdminLanguage) {
  language.value = value
  updateDocumentLanguage()
  try {
    window.localStorage.setItem(preferenceKey, value)
  } catch {
    // The preference still applies for this visit when storage is disabled.
  }
}

export function t(english: string, french: string): string {
  return language.value === 'fr' ? french : english
}

export function formatAdminDateTime(value: string | number | Date): string {
  return new Date(value).toLocaleString(language.value === 'fr' ? 'fr-FR' : undefined)
}
