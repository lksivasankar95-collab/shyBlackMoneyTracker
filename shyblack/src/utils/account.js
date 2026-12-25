import { SUPABASE_KEY, SUPABASE_URL } from '../config/account'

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
  if (/otp_expired|invalid_grant|otp/.test(String(code))) throw new AccountError('bad_code')
  if (/email_address_invalid|validation_failed/.test(String(code))) throw new AccountError('bad_email')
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
export const isEmail = (text) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(text).trim())

export const sendCode = (email) => request('/auth/v1/otp', { body: { email: email.trim(), create_user: true } })

export async function verifyCode(email, code) {
  const data = await request('/auth/v1/verify', { body: { type: 'email', email: email.trim(), token: code.trim() } })
  write({ session: toSession(data) })
}

export function forgetSession() {
  try { localStorage.removeItem(STORE) } catch { /* nothing to remove */ }
}

export async function signOut() {
  const session = getSession()
  forgetSession()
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
    .catch((err) => { throw err.code === 'bad_code' || [400, 401, 403].includes(err.status) ? new AccountError('signed_out') : err })
    .finally(() => { refreshing = null })
  return refreshing
}

async function billing(action, extra) {
  return request('/functions/v1/billing', { body: { action, ...extra }, token: await accessToken() })
}

/** Asks the server; `sync` also asks Razorpay about links that are still open. */
export async function fetchAccess({ sync = false } = {}) {
  const data = await billing(sync ? 'sync' : 'status')
  const now = Date.now()
  // Kept in this phone's clock, so a phone with a wrong clock is not locked early.
  const access = { ...data, until: now + (data.until - data.now), checkedAt: now }
  patch({ access, lastSeen: now })
  return access
}
export const createCheckout = async (plan) => (await billing('checkout', { plan })).url
export async function deleteAccount() {
  await billing('delete_account')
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
export const daysLeft = (access) => Math.max(0, Math.ceil((access.until - Date.now()) / 86400000))
