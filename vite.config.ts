import { readFileSync } from 'node:fs'
import { isIP } from 'node:net'
import { fileURLToPath, URL } from 'node:url'

import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueDevTools from 'vite-plugin-vue-devtools'

const productionApiOrigin = 'https://api.sequoservice.com'
const publicKeys = [
  'VITE_SEQUO_API_BASE_URL',
  'VITE_SEQUO_RELEASE_ID',
  'VITE_SEQUO_RELEASE_ENVIRONMENT',
  'VITE_GOOGLE_WEB_CLIENT_ID',
] as const
const nonPublicSuffixes = ['localhost', 'local', 'lan', 'internal', 'intranet', 'home.arpa', 'test', 'invalid', 'example', 'example.com', 'example.org', 'example.net']

type HeadersConfig = { headers: { headers: { key: string; value: string }[] }[] }
const hosting = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8')) as HeadersConfig
const securityHeaders = Object.fromEntries(hosting.headers[0]!.headers.map(({ key, value }) => [key, value]))

function publicApiOrigin(value: string) {
  let url: URL
  try { url = new URL(value) } catch { throw new Error('VITE_SEQUO_API_BASE_URL must use a public HTTPS origin.') }
  const host = url.hostname.toLowerCase().replace(/\.$/, '').replace(/^\[|\]$/g, '')
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
      url.pathname !== '/' || isIP(host) || !host.includes('.') ||
      nonPublicSuffixes.some(suffix => host === suffix || host.endsWith(`.${suffix}`))) {
    throw new Error('VITE_SEQUO_API_BASE_URL must use a public HTTPS origin without credentials or a path.')
  }
  return url.origin
}

export function adminPublicEnv(env: Record<string, string | undefined>, build: boolean, hosted = false) {
  const releaseId = env.VITE_SEQUO_RELEASE_ID?.trim() ?? ''
  const releaseEnvironment = env.VITE_SEQUO_RELEASE_ENVIRONMENT?.trim().toUpperCase() ?? ''
  const googleClientId = env.VITE_GOOGLE_WEB_CLIENT_ID?.trim() ?? ''
  if (releaseId && !/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(releaseId)) {
    throw new Error('VITE_SEQUO_RELEASE_ID must be a public release label.')
  }
  if (releaseEnvironment && !['LOCAL_FIXTURE', 'STAGING', 'PRODUCTION'].includes(releaseEnvironment)) {
    throw new Error('VITE_SEQUO_RELEASE_ENVIRONMENT must be LOCAL_FIXTURE, STAGING, or PRODUCTION.')
  }
  if (googleClientId && !/^\d+-[a-z0-9-]+\.apps\.googleusercontent\.com$/i.test(googleClientId)) {
    throw new Error('VITE_GOOGLE_WEB_CLIENT_ID must be a public Google web client ID.')
  }
  let api = env.VITE_SEQUO_API_BASE_URL?.trim() ?? (build ? productionApiOrigin : 'http://localhost:8080')
  if (build && releaseEnvironment === 'LOCAL_FIXTURE') {
    if (hosted || api !== '') throw new Error('LOCAL_FIXTURE builds require an explicit same-origin API and can only run locally.')
  } else if (build) {
    api = publicApiOrigin(api)
    if (hosted) {
      const connect = securityHeaders['Content-Security-Policy']?.split(';')
        .find(directive => directive.trim().startsWith('connect-src '))?.trim().split(/\s+/)
      if (!connect?.includes(api)) throw new Error('Add the hosted API origin to connect-src in vercel.json before building.')
      const websocket = new URL(api)
      websocket.protocol = 'wss:'
      if (!connect.includes(websocket.origin)) throw new Error('Add the hosted API WebSocket origin to connect-src in vercel.json before building.')
    }
  }
  return {
    VITE_SEQUO_API_BASE_URL: api,
    VITE_SEQUO_RELEASE_ID: releaseId,
    VITE_SEQUO_RELEASE_ENVIRONMENT: releaseEnvironment,
    VITE_GOOGLE_WEB_CLIENT_ID: googleClientId,
  }
}

export default defineConfig(({ command, mode, isPreview }) => {
  const build = command === 'build'
  const root = fileURLToPath(new URL('.', import.meta.url))
  const env = loadEnv(mode, root, [...publicKeys])
  if (build && (process.env.NODE_ENV !== 'production' || process.env.VITE_USER_NODE_ENV === 'development')) {
    throw new Error('Admin build requires NODE_ENV=production. Use the dev server for development.')
  }
  const publishedEnv = adminPublicEnv(env, build, process.env.VERCEL === '1')
  return {
    plugins: [
      vue(),
      ...(command === 'serve' && mode === 'development' && !isPreview && process.env.SEQUO_ADMIN_DEVTOOLS === 'true' ? [vueDevTools()] : []),
    ],
    envDir: false,
    envPrefix: [],
    define: Object.fromEntries(Object.entries(publishedEnv).map(([key, value]) => [`import.meta.env.${key}`, JSON.stringify(value)])),
    build: { sourcemap: false },
    preview: { headers: securityHeaders },
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
  }
})
