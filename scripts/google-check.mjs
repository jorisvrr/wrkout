// Checks the Google client in .env.local without connecting an account: `npm run google:check [https://address-of-wrkout]`.
// Prints only whether something is right. The keys themselves are never shown.
import { loadEnvFile } from 'node:process'
loadEnvFile('.env.local')
const { GOOGLE_CLIENT_ID: id, GOOGLE_CLIENT_SECRET: secret, HEALTH_TOKEN_KEY: key, APP_URL } = process.env
const redirect = `${(process.argv[2] ?? APP_URL ?? 'http://localhost:3200').replace(/\/$/, '')}/api/v1/health/callback`
const say = (ok, good, bad) => { console.log(`${ok ? '✓' : '✗'} ${ok ? good : bad}`); if (!ok) process.exitCode = 1 }
if (!id || !secret) { say(false, '', 'GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET is missing in .env.local'); process.exit() }
say(Buffer.from(key ?? '', 'base64').length === 32, 'HEALTH_TOKEN_KEY is a valid key', 'HEALTH_TOKEN_KEY has to be the output of: openssl rand -base64 32')

// A made-up code: Google first checks the client, and only then the code.
const token = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ client_id: id, client_secret: secret, code: 'made-up', grant_type: 'authorization_code', redirect_uri: redirect }), signal: AbortSignal.timeout(15_000) })
const { error } = await token.json()
say(error !== 'invalid_client' && error !== 'unauthorized_client', 'Google recognises the client ID and secret', `Google does not recognise the client ID and secret (${error})`)

const scopes = ['activity_and_fitness', 'health_metrics_and_measurements', 'sleep', 'settings'].map((s) => `https://www.googleapis.com/auth/googlehealth.${s}.readonly`)
let url = `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: id, redirect_uri: redirect, response_type: 'code', scope: scopes.join(' '), access_type: 'offline', prompt: 'consent' })}`
let problem = null
for (let i = 0; i < 6 && url && !problem; i++) {
  const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15_000) }), next = res.headers.get('location'), at = new URL(next ? new URL(next, url) : url)
  await res.body?.cancel()
  const coded = at.searchParams.get('authError')
  if (coded) problem = Buffer.from(coded, 'base64').toString('latin1').match(/redirect_uri_mismatch|invalid_scope|invalid_client|deleted_client|invalid_request|org_internal|access_denied|disabled_client/)?.[0] ?? 'refused'
  url = next ? String(at) : null
}
say(!problem, `Google accepts the redirect address ${redirect}`, problem === 'redirect_uri_mismatch' ? `This redirect address is not registered in Google Cloud yet: ${redirect}` : `Google refuses the sign-in page: ${problem}`)
process.exit() // open connections would otherwise keep this running
