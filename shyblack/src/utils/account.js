import { registerPlugin } from '@capacitor/core'
import { SUPABASE_KEY, SUPABASE_URL } from '../config/account'
import { isAndroidNative } from './downloadService'

const GoogleLogin = registerPlugin('GoogleLogin')

// Kept apart from the app's own data, so sign-in tokens never end up in a backup
// file, and clearing or switching wallets does not sign anyone out.
const STORE = 'et_account_v1'

const read = () => { try { return JSON.parse(localStorage.getItem(STORE)) || {} } catch { return {} } }
const write = (data) => { try { localStorage.setItem(STORE, JSON.stringify(data)) } catch { /* storage full */ } }
const patch = (data) => write({ ...read(), ...data })

export class AccountError extends Error {
  constructor(code) { super(code); this.code = code }
}

async function request(path, { method = 'POST', body, token } = {}) {
  let res
  try {
    res = await fetch(`${SUPABASE_URL}${path}`, {
      method,
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout?.(20000),
    })
  } catch {
    throw new AccountError('offline')
  }
  const data = await res.json().catch(() => ({}))
  if (res.ok) return data
  const code = data.error_code || data.error || ''
  if (res.status === 429) throw new AccountError('too_many')
  if (['already_on', 'no_device', 'not_configured'].includes(code)) throw new AccountError(code)
  const err = new AccountError(res.status === 401 || res.status === 403 ? 'signed_out' : 'server')
  err.status = res.status
  throw err
}

const toSession = (d) => ({
  accessToken: d.access_token,
  refreshToken: d.refresh_token,
  expiresAt: Date.now() + (d.expires_in || 3600) * 1000,
  email: d.user?.email || read().session?.email || '',
})

export const getSession = () => read().session || null
const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')

/** Shows the phone's Google account picker, then signs in to our server with it. */
export async function signInWithGoogle() {
  if (!isAndroidNative()) throw new AccountError('google_phone_only')
  // Google puts the hash in its token and only we know the original, so a token
  // copied from somewhere else cannot be used to sign in.
  const nonce = hex(crypto.getRandomValues(new Uint8Array(32)))
  const hashed = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(nonce))))
  let idToken
  try {
    idToken = (await GoogleLogin.signIn({ nonce: hashed })).idToken
  } catch (err) {
    const known = ['cancelled', 'not_configured', 'no_google']
    throw new AccountError(known.includes(err?.code) ? err.code : 'google')
  }
  let data
  try {
    data = await request('/auth/v1/token?grant_type=id_token', { body: { provider: 'google', id_token: idToken, nonce } })
  } catch (err) {
    throw [400, 401, 403].includes(err.status) ? new AccountError('google') : err
  }
  write({ session: toSession(data) })
}

async function deviceId() {
  if (!isAndroidNative()) return undefined
  try { return (await GoogleLogin.getDeviceId()).id } catch { return undefined }
}

export function forgetSession() {
  try { localStorage.removeItem(STORE) } catch { /* nothing to remove */ }
}

export async function signOut() {
  const session = getSession()
  forgetSession()
  if (isAndroidNative()) await GoogleLogin.signOut().catch(() => {})
  if (session) await request('/auth/v1/logout?scope=local', { token: session.accessToken }).catch(() => {})
}

let refreshing = null
async function accessToken() {
  const session = getSession()
  if (!session) throw new AccountError('signed_out')
  if (session.expiresAt - Date.now() > 60000 && session.expiresAt - Date.now() < 7 * 86400000) return session.accessToken
  refreshing ||= request('/auth/v1/token?grant_type=refresh_token', { body: { refresh_token: session.refreshToken } })
    .then((data) => { const next = toSession(data); patch({ session: next }); return next.accessToken })
    // A refused refresh means the sign-in ended. No network must never sign anyone out.
    .catch((err) => { throw [400, 401, 403].includes(err.status) ? new AccountError('signed_out') : err })
    .finally(() => { refreshing = null })
  return refreshing
}

async function billing(action, extra) {
  return request('/functions/v1/billing', { body: { action, device: await deviceId(), ...extra }, token: await accessToken() })
}

function remember(data) {
  const now = Date.now()
  // Kept in this phone's clock, so a phone with a wrong clock is not locked early.
  const here = (time) => now + (time - data.now)
  const access = { ...data, until: here(data.until), ends: here(data.ends), checkedAt: now }
  patch({ access, lastSeen: now })
  return access
}

/** Asks the server; `sync` also asks Razorpay about payments it has not told us about yet. */
export async function fetchAccess({ sync = false } = {}) {
  return remember(await billing(sync ? 'sync' : 'status'))
}
export const createCheckout = async (plan) => (await billing('checkout', { plan })).url
export const cancelAutopay = async () => remember(await billing('cancel_autopay'))
export async function deleteAccount() {
  await billing('delete_account')
  if (isAndroidNative()) await GoogleLogin.signOut().catch(() => {})
  forgetSession()
}

export const getCachedAccess = () => read().access || null

/** Works offline until the paid or free time ends. Turning the clock back does not add time. */
export function currentState(access = getCachedAccess()) {
  if (!access) return 'unknown'
  const now = Math.max(Date.now(), read().lastSeen || 0)
  if (now > (read().lastSeen || 0) + 60000) patch({ lastSeen: now })
  return access.until > now ? access.state : 'expired'
}
export const daysLeft = (access) => Math.max(0, Math.ceil((access.ends - Date.now()) / 86400000))
