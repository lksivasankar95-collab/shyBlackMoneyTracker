import { registerPlugin } from '@capacitor/core'
import { BILLING_URL, FIREBASE_API_KEY } from '../config/account'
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

async function request(url, body, token) {
  let res
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout?.(20000),
    })
  } catch {
    throw new AccountError('offline')
  }
  const data = await res.json().catch(() => ({}))
  if (res.ok) return data
  const reason = String(data.error?.message || '')
  if (res.status === 429 || reason.startsWith('TOO_MANY_ATTEMPTS')) throw new AccountError('too_many')
  if (['already_on', 'no_device'].includes(reason)) throw new AccountError(reason)
  const err = new AccountError(res.status === 401 ? 'signed_out' : 'server')
  err.status = res.status
  throw err
}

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
    data = await request(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=${FIREBASE_API_KEY}`, {
      postBody: new URLSearchParams({ id_token: idToken, providerId: 'google.com', nonce }).toString(),
      requestUri: 'http://localhost',
      returnSecureToken: true,
    })
  } catch (err) {
    throw [400, 401, 403].includes(err.status) ? new AccountError('google') : err
  }
  write({ session: {
    accessToken: data.idToken,
    refreshToken: data.refreshToken,
    expiresAt: Date.now() + (Number(data.expiresIn) || 3600) * 1000,
    email: data.email || '',
  } })
}

async function deviceId() {
  if (!isAndroidNative()) return undefined
  try { return (await GoogleLogin.getDeviceId()).id } catch { return undefined }
}

export function forgetSession() {
  try { localStorage.removeItem(STORE) } catch { /* nothing to remove */ }
}

export async function signOut() {
  forgetSession()
  if (isAndroidNative()) await GoogleLogin.signOut().catch(() => {})
}

let refreshing = null
async function accessToken() {
  const session = getSession()
  if (!session) throw new AccountError('signed_out')
  if (session.expiresAt - Date.now() > 60000 && session.expiresAt - Date.now() < 7 * 86400000) return session.accessToken
  refreshing ||= request(`https://securetoken.googleapis.com/v1/token?key=${FIREBASE_API_KEY}`, {
    grant_type: 'refresh_token', refresh_token: session.refreshToken,
  })
    .then((data) => {
      const next = { ...session, accessToken: data.id_token, refreshToken: data.refresh_token, expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000 }
      patch({ session: next })
      return next.accessToken
    })
    // A refused refresh means the sign-in ended. No network must never sign anyone out.
    .catch((err) => { throw [400, 401, 403].includes(err.status) ? new AccountError('signed_out') : err })
    .finally(() => { refreshing = null })
  return refreshing
}

async function billing(action, extra) {
  const { result } = await request(BILLING_URL, { data: { action, device: await deviceId(), ...extra } }, await accessToken())
  return result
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
