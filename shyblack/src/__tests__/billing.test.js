import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createHash, createHmac } from 'node:crypto'
import { deviceHash, emailHash, handleBilling, handleWebhook, normalizeEmail } from '../../supabase/functions/_shared/core.js'

const google = vi.hoisted(() => ({ signIn: vi.fn(), signOut: vi.fn(async () => {}), getDeviceId: vi.fn(async () => ({ id: 'phone-1234' })) }))
vi.mock('@capacitor/core', async (original) => ({ ...(await original()), registerPlugin: () => google }))
vi.mock('../utils/downloadService', () => ({ isAndroidNative: () => true }))

const DAY = 86400000
const T0 = Date.parse('2026-12-25T06:00:00Z')
const iso = (ms) => new Date(ms).toISOString()
const CLOSED = ['cancelled', 'completed', 'expired']

// Same rules as supabase/migrations/20261225120000_google_autopay.sql
function fakeDb(clock) {
  const rows = {}
  const devices = {}
  const subs = []
  return {
    rows, subs,
    openAccess: async (hash, user, device) => {
      if (rows[hash]) { if (device) devices[device] ||= hash; return rows[hash] }
      if (!device) return null
      devices[device] ||= hash
      const free = devices[device] === hash
      rows[hash] = { email_hash: hash, trial_ends_at: iso(clock.now + (free ? 7 * DAY : 0)), paid_until: null, plan: null, trial_blocked: !free, is_admin: false }
      return rows[hash]
    },
    openSubscriptions: async (hash) => subs.filter((s) => s.email_hash === hash && !CLOSED.includes(s.status)).map((s) => ({ ...s })),
    findSubscription: async (id, mode) => subs.find((s) => s.id === id && s.mode === mode),
    addSubscription: async (s) => { subs.push({ status: 'created', paid_count: 0, cancel_at_end: false, created_at: iso(clock.now), ...s }) },
    markCancelAtEnd: async (id) => { subs.find((s) => s.id === id).cancel_at_end = true },
    applySubscription: async ({ id, mode, status, paidCount, paidUntil }) => {
      const s = subs.find((x) => x.id === id && x.mode === mode)
      const row = rows[s.email_hash]
      if (!CLOSED.includes(s.status)) s.status = status
      if (paidUntil && paidCount > s.paid_count) {
        if (!row.paid_until || Date.parse(paidUntil) > Date.parse(row.paid_until)) row.paid_until = paidUntil
        row.plan = s.plan
      }
      s.paid_count = Math.max(s.paid_count, paidCount)
      return row
    },
    deleteUser: vi.fn(async () => {}),
  }
}

const PRICE = { monthly: 9900, yearly: 99900 }
function fakeRazorpay() {
  const remote = {}
  return {
    remote,
    planId: (mode, plan) => `plan_${mode}_${plan}`,
    getPlan: vi.fn(async (mode, id) => { const period = id.split('_')[2]; return { period, interval: 1, item: { amount: PRICE[period], currency: 'INR' } } }),
    createSubscription: vi.fn(async (mode, b) => {
      const id = `sub_${Object.keys(remote).length}`
      remote[id] = { id, mode, status: 'created', paid_count: 0, current_start: null, current_end: null, ...b }
      return { id, short_url: `https://rzp.io/i/${id}` }
    }),
    getSubscription: vi.fn(async (mode, id) => { if (remote[id].mode !== mode) throw new Error('wrong keys'); return remote[id] }),
    cancelSubscription: vi.fn(async (mode, id, atEnd) => { if (!atEnd) remote[id].status = 'cancelled' }),
  }
}

describe('server billing rules', () => {
  const user = { id: 'u1', email: 'ravi.kumar@gmail.com' }
  const PHONE = 'a1b2c3d4e5f60718'
  let clock, db, razorpay, ask
  beforeEach(() => {
    clock = { now: T0 }
    db = fakeDb(clock)
    razorpay = fakeRazorpay()
    ask = (body, who = user) => handleBilling({ device: PHONE, ...body }, who, { db, razorpay, now: () => clock.now })
  })
  const charge = (id, from, to, count = 1) => Object.assign(razorpay.remote[id], { status: 'active', paid_count: count, current_start: from / 1000, current_end: to / 1000 })
  const lapse = async () => { await ask({ action: 'status' }); clock.now += 8 * DAY }

  it('gives 7 days, then locks', async () => {
    expect((await ask({ action: 'status' })).state).toBe('trial')
    clock.now += 7 * DAY - 1000
    expect((await ask({ action: 'status' })).state).toBe('trial')
    clock.now += 2000
    expect((await ask({ action: 'status' })).state).toBe('expired')
  })

  it('one inbox gets one trial, however the address is written', async () => {
    await lapse()
    for (const email of ['RaviKumar@gmail.com', 'ravi.kumar+new@googlemail.com', 'r.a.v.i.kumar@gmail.com']) {
      expect((await ask({ action: 'status', device: 'another-phone-1' }, { id: 'u2', email })).state).toBe('expired')
    }
    expect(normalizeEmail('a.b+x@yahoo.com')).toBe('a.b@yahoo.com')
    expect(await emailHash('a@b.com')).toMatch(/^[0-9a-f]{64}$/)
  })

  it('one phone gets one trial, whichever email is used', async () => {
    await ask({ action: 'status' })
    const second = await ask({ action: 'status' }, { id: 'u2', email: 'new@gmail.com' })
    expect(second).toMatchObject({ state: 'expired', trialBlocked: true })
    const elsewhere = await ask({ action: 'status', device: 'another-phone-1' }, { id: 'u3', email: 'third@gmail.com' })
    expect(elsewhere).toMatchObject({ state: 'trial', trialBlocked: false })
  })

  it('a new email without a phone id gets no trial, and can still get one later', async () => {
    await expect(ask({ action: 'status', device: undefined })).rejects.toMatchObject({ code: 'no_device' })
    expect((await ask({ action: 'status' })).state).toBe('trial')
    expect(await deviceHash('x')).toBeNull()
    expect(await deviceHash(PHONE)).not.toContain(PHONE)
  })

  it.each([['monthly', 120], ['yearly', 10]])('%s autopay uses the plan and price set on the server', async (plan, cycles) => {
    await lapse()
    const { url } = await ask({ action: 'checkout', plan, amount: 1 })
    expect(url).toContain('https://rzp.io/')
    expect(razorpay.createSubscription).toHaveBeenCalledWith('live', expect.objectContaining({ plan_id: `plan_live_${plan}`, total_count: cycles }))
    expect(razorpay.createSubscription.mock.calls[0][1]).not.toHaveProperty('start_at')
    await expect(ask({ action: 'checkout', plan: 'toString' })).rejects.toMatchObject({ code: 'bad_plan' })
  })

  it('refuses to sell when the Razorpay plan has another price', async () => {
    razorpay.getPlan.mockResolvedValueOnce({ period: 'monthly', interval: 1, item: { amount: 100, currency: 'INR' } })
    await expect(ask({ action: 'checkout', plan: 'monthly' })).rejects.toMatchObject({ code: 'plan_mismatch' })
    expect(razorpay.createSubscription).not.toHaveBeenCalled()
  })

  it('opens only after Razorpay has charged', async () => {
    await lapse()
    await ask({ action: 'checkout', plan: 'monthly' })
    expect((await ask({ action: 'sync' })).state).toBe('expired')
    razorpay.remote.sub_0.status = 'authenticated'
    expect((await ask({ action: 'sync' })).state).toBe('expired')
    charge('sub_0', clock.now, clock.now + 30 * DAY)
    expect(await ask({ action: 'sync' })).toMatchObject({ state: 'paid', autopay: true, plan: 'monthly', ends: clock.now + 30 * DAY })
  })

  it('paying during the trial keeps the free days', async () => {
    await ask({ action: 'status' })
    await ask({ action: 'checkout', plan: 'yearly' })
    expect(razorpay.remote.sub_0.start_at).toBe((T0 + 7 * DAY) / 1000)
    razorpay.remote.sub_0.status = 'authenticated'
    expect(await ask({ action: 'sync' })).toMatchObject({ state: 'trial', autopay: true, ends: T0 + 7 * DAY })
  })

  it('a renewal extends once, and a late one gets a few days', async () => {
    await lapse()
    await ask({ action: 'checkout', plan: 'monthly' })
    const start = clock.now
    charge('sub_0', start, start + 30 * DAY)
    await ask({ action: 'sync' })
    clock.now = start + 31 * DAY
    Object.assign(razorpay.remote.sub_0, { status: 'pending', current_start: (start + 30 * DAY) / 1000, current_end: (start + 60 * DAY) / 1000 })
    expect(await ask({ action: 'sync' })).toMatchObject({ state: 'paid', paymentFailed: true, ends: start + 30 * DAY })
    clock.now = start + 34 * DAY
    expect((await ask({ action: 'sync' })).state).toBe('expired')
    charge('sub_0', start + 30 * DAY, start + 60 * DAY, 2)
    await ask({ action: 'sync' })
    expect(await ask({ action: 'sync' })).toMatchObject({ state: 'paid', ends: start + 60 * DAY })
  })

  it('never makes two approvals', async () => {
    await lapse()
    const a = await ask({ action: 'checkout', plan: 'yearly' })
    expect(await ask({ action: 'checkout', plan: 'yearly' })).toEqual(a)
    expect(razorpay.createSubscription).toHaveBeenCalledTimes(1)
    expect(razorpay.remote.sub_0.expire_by).toBe(clock.now / 1000 + 3600)
    await ask({ action: 'checkout', plan: 'monthly' })
    expect(razorpay.remote.sub_0.status).toBe('cancelled')
    charge('sub_1', clock.now, clock.now + 30 * DAY)
    await expect(ask({ action: 'checkout', plan: 'yearly' })).rejects.toMatchObject({ code: 'already_on' })
  })

  it('makes a new page when the old one is about to stop working', async () => {
    await lapse()
    await ask({ action: 'checkout', plan: 'yearly' })
    clock.now += 45 * 60 * 1000
    expect((await ask({ action: 'checkout', plan: 'yearly' })).url).toContain('sub_1')
    expect(razorpay.remote.sub_0.status).toBe('cancelled')
  })

  it('cancelling keeps the paid days, then locks', async () => {
    await lapse()
    await ask({ action: 'checkout', plan: 'monthly' })
    const start = clock.now
    charge('sub_0', start, start + 30 * DAY)
    expect(await ask({ action: 'cancel_autopay' })).toMatchObject({ state: 'paid', autopay: false, until: start + 30 * DAY })
    expect(razorpay.cancelSubscription).toHaveBeenCalledWith('live', 'sub_0', true)
    clock.now = start + 30 * DAY + 1000
    expect((await ask({ action: 'status' })).state).toBe('expired')
  })

  it('cancelling before the first payment keeps the free days', async () => {
    await ask({ action: 'checkout', plan: 'monthly' })
    razorpay.remote.sub_0.status = 'authenticated'
    expect(await ask({ action: 'cancel_autopay' })).toMatchObject({ state: 'trial', autopay: false })
    expect(razorpay.cancelSubscription).toHaveBeenCalledWith('live', 'sub_0', false)
  })

  it('deleting the account stops autopay first, or does not delete', async () => {
    await lapse()
    await ask({ action: 'checkout', plan: 'monthly' })
    charge('sub_0', clock.now, clock.now + 30 * DAY)
    razorpay.cancelSubscription.mockRejectedValueOnce(new Error('razorpay down'))
    await expect(ask({ action: 'delete_account' })).rejects.toThrow('razorpay down')
    expect(db.deleteUser).not.toHaveBeenCalled()
    await ask({ action: 'delete_account' })
    expect(razorpay.remote.sub_0.status).toBe('cancelled')
    expect(db.deleteUser).toHaveBeenCalledWith('u1')
  })

  it('everyone pays for real; only the database can make an admin', async () => {
    const claims = { ...user, is_admin: true, user_metadata: { is_admin: true } }
    expect((await ask({ action: 'status', is_admin: true, mode: 'test' }, claims)).test).toBe(false)
    await ask({ action: 'checkout', plan: 'monthly', mode: 'test' }, claims)
    expect(razorpay.createSubscription.mock.calls[0][0]).toBe('live')
    db.rows[await emailHash(user.email)].is_admin = true
    expect((await ask({ action: 'status' })).test).toBe(true)
    await ask({ action: 'checkout', plan: 'monthly' })
    expect(razorpay.createSubscription.mock.calls[1][0]).toBe('test')
  })

  it('accepts only webhooks signed by Razorpay, and test events never touch real payments', async () => {
    await lapse()
    await ask({ action: 'checkout', plan: 'monthly' })
    charge('sub_0', clock.now, clock.now + 30 * DAY)
    const secrets = { live: 'L', test: 'T' }
    const body = (id) => JSON.stringify({ event: 'subscription.charged', payload: { subscription: { entity: { id } } } })
    const send = (id, secret, using = secrets) => handleWebhook(body(id), createHmac('sha256', secret).update(body(id)).digest('hex'), using, { db, razorpay })
    await expect(send('sub_0', 'wrong')).rejects.toMatchObject({ status: 401 })
    await expect(send('sub_0', 'x', { live: '', test: undefined })).rejects.toMatchObject({ status: 401 })
    expect(await send('sub_0', 'T')).toEqual({ ignored: true })
    expect(await send('other', 'L')).toEqual({ ignored: true })
    expect((await ask({ action: 'status' })).state).toBe('expired')
    expect(await send('sub_0', 'L')).toEqual({ ok: true })
    expect((await ask({ action: 'status' })).state).toBe('paid')
  })
})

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
    respond(200, { state: 'trial', until: T0 + 2 * DAY, ends: T0 + 2 * DAY, now: T0 })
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
    respond(200, { state: 'paid', until: T0 - 100 * DAY + 30 * DAY, now: T0 - 100 * DAY })
    expect(account.currentState(await account.fetchAccess())).toBe('paid')
  })

  it('no internet never signs out; a refused session does', async () => {
    store.et_account_v1 = JSON.stringify({ session: session({ expiresAt: T0 - 1 }) })
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('net') }))
    await expect(account.fetchAccess()).rejects.toMatchObject({ code: 'offline' })
    respond(400, { error_code: 'refresh_token_not_found' })
    await expect(account.fetchAccess()).rejects.toMatchObject({ code: 'signed_out' })
    respond(503, {})
    await expect(account.fetchAccess()).rejects.toMatchObject({ code: 'server' })
  })

  it('signs in with Google: Google gets the hash, our server gets the original', async () => {
    respond(200, { access_token: 'a', refresh_token: 'r', expires_in: 3600, user: { email: 'x@y.in' } })
    google.signIn.mockResolvedValue({ idToken: 'tok' })
    await account.signInWithGoogle()
    const [url, options] = fetch.mock.calls[0]
    const sent = JSON.parse(options.body)
    expect(url).toContain('/auth/v1/token?grant_type=id_token')
    expect(sent).toMatchObject({ provider: 'google', id_token: 'tok' })
    expect(google.signIn.mock.calls[0][0].nonce).toBe(createHash('sha256').update(sent.nonce).digest('hex'))
    expect(account.getSession().email).toBe('x@y.in')
  })

  it('explains why Google login failed', async () => {
    google.signIn.mockRejectedValue(Object.assign(new Error('x'), { code: 'not_configured' }))
    await expect(account.signInWithGoogle()).rejects.toMatchObject({ code: 'not_configured' })
    google.signIn.mockResolvedValue({ idToken: 'tok' })
    respond(400, { error_code: 'bad_jwt' })
    await expect(account.signInWithGoogle()).rejects.toMatchObject({ code: 'google' })
    respond(429, {})
    await expect(account.signInWithGoogle()).rejects.toMatchObject({ code: 'too_many' })
    expect(account.getSession()).toBeNull()
  })

  it('sends the phone id with every question', async () => {
    store.et_account_v1 = JSON.stringify({ session: session() })
    respond(200, { state: 'trial', until: T0 + DAY, ends: T0 + DAY, now: T0 })
    await account.fetchAccess()
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ action: 'status', device: 'phone-1234' })
  })
})
