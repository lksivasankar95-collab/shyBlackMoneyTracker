import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createHash } from 'node:crypto'

const google = vi.hoisted(() => ({ signIn: vi.fn(), signOut: vi.fn(async () => {}), getDeviceId: vi.fn(async () => ({ id: 'phone-1234' })) }))
vi.mock('@capacitor/core', async (original) => ({ ...(await original()), registerPlugin: () => google }))
vi.mock('../utils/downloadService', () => ({ isAndroidNative: () => true }))

// The rules for trial, price and paid time are tested with the server code, in the
// ride app repository: functions/test/expense.test.ts
const DAY = 86400000
const T0 = Date.parse('2026-12-25T06:00:00Z')

describe('account on the phone', () => {
  const store = {}
  let account
  beforeEach(async () => {
    Object.keys(store).forEach((k) => delete store[k])
    globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v }, removeItem: (k) => { delete store[k] } }
    vi.useFakeTimers({ now: T0, toFake: ['Date'] })
    account = await import('../utils/account')
  })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
  const session = (over) => ({ accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 3600000, email: 'x@y.in', ...over })
  const respond = (status, body) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })))

  it('keeps working offline until the time ends, and turning the clock back does not help', async () => {
    store.et_account_v1 = JSON.stringify({ session: session() })
    respond(200, { result: { state: 'trial', until: T0 + 2 * DAY, ends: T0 + 2 * DAY, now: T0 } })
    const access = await account.fetchAccess()
    vi.setSystemTime(T0 + 1.5 * DAY)
    expect(account.currentState(access)).toBe('trial')
    vi.setSystemTime(T0 + 3 * DAY)
    expect(account.currentState(access)).toBe('expired')
    vi.setSystemTime(T0)
    expect(account.currentState(access)).toBe('expired')
  })

  it('a phone with a wrong clock still gets its full time', async () => {
    store.et_account_v1 = JSON.stringify({ session: session() })
    respond(200, { result: { state: 'paid', until: T0 - 100 * DAY + 30 * DAY, now: T0 - 100 * DAY } })
    expect(account.currentState(await account.fetchAccess())).toBe('paid')
  })

  it('no internet never signs out; a refused session does', async () => {
    store.et_account_v1 = JSON.stringify({ session: session({ expiresAt: T0 - 1 }) })
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('net') }))
    await expect(account.fetchAccess()).rejects.toMatchObject({ code: 'offline' })
    respond(400, { error: { message: 'TOKEN_EXPIRED' } })
    await expect(account.fetchAccess()).rejects.toMatchObject({ code: 'signed_out' })
    respond(503, {})
    await expect(account.fetchAccess()).rejects.toMatchObject({ code: 'server' })
  })

  it('signs in with Google: Google gets the hash, our server gets the original', async () => {
    respond(200, { idToken: 'a', refreshToken: 'r', expiresIn: '3600', email: 'x@y.in' })
    google.signIn.mockResolvedValue({ idToken: 'tok' })
    await account.signInWithGoogle()
    const [url, options] = fetch.mock.calls[0]
    const sent = Object.fromEntries(new URLSearchParams(JSON.parse(options.body).postBody))
    expect(url).toContain('accounts:signInWithIdp')
    expect(sent).toMatchObject({ providerId: 'google.com', id_token: 'tok' })
    expect(google.signIn.mock.calls[0][0].nonce).toBe(createHash('sha256').update(sent.nonce).digest('hex'))
    expect(account.getSession().email).toBe('x@y.in')
  })

  it('explains why Google login failed', async () => {
    google.signIn.mockRejectedValue(Object.assign(new Error('x'), { code: 'not_configured' }))
    await expect(account.signInWithGoogle()).rejects.toMatchObject({ code: 'not_configured' })
    google.signIn.mockResolvedValue({ idToken: 'tok' })
    respond(400, { error: { message: 'INVALID_IDP_RESPONSE' } })
    await expect(account.signInWithGoogle()).rejects.toMatchObject({ code: 'google' })
    respond(429, {})
    await expect(account.signInWithGoogle()).rejects.toMatchObject({ code: 'too_many' })
    expect(account.getSession()).toBeNull()
  })

  it('sends the phone id with every question', async () => {
    store.et_account_v1 = JSON.stringify({ session: session() })
    respond(200, { result: { state: 'trial', until: T0 + DAY, ends: T0 + DAY, now: T0 } })
    await account.fetchAccess()
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ data: { action: 'status', device: 'phone-1234' } })
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer a')
  })

  it('renews an old sign-in before asking', async () => {
    store.et_account_v1 = JSON.stringify({ session: session({ expiresAt: T0 - 1 }) })
    respond(200, { id_token: 'new', refresh_token: 'r2', expires_in: '3600', result: { state: 'trial', until: T0 + DAY, ends: T0 + DAY, now: T0 } })
    await account.fetchAccess()
    expect(fetch.mock.calls[1][1].headers.Authorization).toBe('Bearer new')
    expect(account.getSession()).toMatchObject({ refreshToken: 'r2', email: 'x@y.in' })
  })

  it('says when autopay is already on', async () => {
    store.et_account_v1 = JSON.stringify({ session: session() })
    respond(400, { error: { status: 'FAILED_PRECONDITION', message: 'already_on' } })
    await expect(account.createCheckout('monthly')).rejects.toMatchObject({ code: 'already_on' })
  })
})
