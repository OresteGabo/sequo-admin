import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { adminPublicEnv } from '../vite.config.ts'
import { workspaceSections } from '../src/workspaceRoutes.ts'

test('Admin builds expose only validated public configuration', () => {
  const publicId = '123456789-testclientid.apps.googleusercontent.com'
  assert.deepEqual(adminPublicEnv({
    VITE_DATABASE_PASSWORD: 'private-test-marker',
    VITE_GOOGLE_WEB_CLIENT_ID: publicId,
    VITE_SEQUO_RELEASE_ID: 'published-release',
    VITE_SEQUO_RELEASE_ENVIRONMENT: 'production',
  }, true, true), {
    VITE_SEQUO_API_BASE_URL: 'https://api.sequoservice.com',
    VITE_GOOGLE_WEB_CLIENT_ID: publicId,
    VITE_SEQUO_RELEASE_ID: 'published-release',
    VITE_SEQUO_RELEASE_ENVIRONMENT: 'PRODUCTION',
  })
  assert.throws(() => adminPublicEnv({ VITE_GOOGLE_WEB_CLIENT_ID: 'private-test-marker' }, true), /public Google web client ID/)
})

test('hosted Admin refuses private and CSP-incompatible API origins', () => {
  for (const api of ['', 'http://api.sequoservice.com', 'https://127.0.0.1', 'https://[::1]',
    'https://10.0.0.12', 'https://private-box', 'https://api.sequo.internal/', 'https://user:pass@sequo.tg', 'https://sequo.tg?token=test']) {
    assert.throws(() => adminPublicEnv({ VITE_SEQUO_API_BASE_URL: api }, true), /public HTTPS origin/)
  }
  assert.throws(() => adminPublicEnv({ VITE_SEQUO_API_BASE_URL: 'https://staging.sequo.tg/' }, true, true), /connect-src/)
  assert.equal(adminPublicEnv({ VITE_SEQUO_API_BASE_URL: 'https://staging.sequo.tg/' }, true).VITE_SEQUO_API_BASE_URL, 'https://staging.sequo.tg')
})

test('the local fixture and dev server retain explicit local API configuration', () => {
  const fixture = { VITE_SEQUO_RELEASE_ENVIRONMENT: 'LOCAL_FIXTURE', VITE_SEQUO_API_BASE_URL: '' }
  assert.equal(adminPublicEnv(fixture, true).VITE_SEQUO_API_BASE_URL, '')
  assert.throws(() => adminPublicEnv(fixture, true, true), /only run locally/)
  assert.equal(adminPublicEnv({ VITE_SEQUO_API_BASE_URL: 'http://127.0.0.1:55840' }, false).VITE_SEQUO_API_BASE_URL, 'http://127.0.0.1:55840')
})

test('Vercel headers restrict scripts and framing and preserve the Google and camera workflows', () => {
  const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'))
  const rule = config.headers.find(rule => rule.source === '/(.*)')
  const headers = Object.fromEntries(rule.headers.map(({ key, value }) => [key, value]))
  const csp = new Map(headers['Content-Security-Policy'].split(';').map(directive => {
    const [name, ...sources] = directive.trim().split(/\s+/)
    return [name, sources]
  }))
  assert.equal(headers['Strict-Transport-Security'], 'max-age=63072000')
  assert.equal(headers['X-Content-Type-Options'], 'nosniff')
  assert.equal(headers['X-Frame-Options'], 'DENY')
  assert.equal(headers['Referrer-Policy'], 'strict-origin-when-cross-origin')
  assert.match(headers['Permissions-Policy'], /camera=\(self\)/)
  assert.deepEqual(csp.get('script-src'), ["'self'", 'https://accounts.google.com/gsi/client'])
  assert.deepEqual(csp.get('frame-ancestors'), ["'none'"])
  assert.deepEqual(csp.get('frame-src'), ['https://accounts.google.com/gsi/'])
  assert.ok(csp.get('connect-src').includes('https://api.sequoservice.com'))
  assert.deepEqual(csp.get('connect-src').filter(source => /^(?:wss?:|\*)/.test(source)), ['wss://api.sequoservice.com'])
  assert.ok(csp.get('img-src').includes('blob:'))
  assert.ok(csp.get('img-src').includes('data:'))
})

test('Vercel serves the Admin shell for each workspace path and leaves other paths alone', () => {
  const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'))
  const shellRewrites = config.rewrites.filter(rule => rule.destination === '/index.html')
  const sections = [...workspaceSections].sort().join('|')
  assert.deepEqual(shellRewrites, [{ source: `/(${sections})(/?)`, destination: '/index.html' }])
})
