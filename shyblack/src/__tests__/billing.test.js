import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createHmac } from 'node:crypto'
import { emailHash, handleBilling, handleWebhook, normalizeEmail } from '../../supabase/functions/_shared/core.js'

const DAY = 86400000
const T0 = Date.parse('2026-12-25T06:00:00Z')

function fakeDb(clock) {
  const rows = {}
  const payments = []
  return {
    rows, payments,
    openAccess: async (hash) => (rows[hash] ||= { trial_ends_at: new Date(clock.now + 7 * DAY).toISOString(), paid_until: null, plan: null }),
    openLinks: async (hash) => payments.filter((p) => p.email_hash === hash && p.status === 'created'),
    addPayment: async (p) => { payments.push({ ...p, status: 'created', created_at: new Date(clock.now).toISOString() }) },
    closeLink: async (id) => { payments.find((p) => p.link_id === id).status = 'closed' },
    knowsLink: async (id) => payments.some((p) => p.link_id === id),
    recordPayment: async (id, payment, amount) => {
      const p = payments.find((x) => x.link_id === id)
      if (amount !== p.amount) throw new Error('amount')
      p.status = 'paid'
      rows[p.email_hash].paid_until = new Date(clock.now + (p.plan === 'yearly' ? 365 : 30) * DAY).toISOString()
      return rows[p.email_hash]
    },
  }
}

describe('server billing rules', () => {
  const user = { id: 'u1', email: 'ravi.kumar@gmail.com' }
  let clock, db, links, razorpay, ask
  beforeEach(() => {
    clock = { now: T0 }
    db = fakeDb(clock)
    links = {}
    razorpay = {
      createLink: vi.fn(async (b) => { const id = `plink_${Object.keys(links).length}`; links[id] = { id, status: 'created', amount_paid: 0, ...b }; return { id, short_url: `https://rzp.io/rzp/${id}` } }),
      getLink: async (id) => links[id],
    }
    ask = (body, who = user) => handleBilling(body, who, { db, razorpay, now: () => clock.now })
  })

  it('gives 7 days, then locks', async () => {
    expect((await ask({ action: 'status' })).state).toBe('trial')
    clock.now += 7 * DAY - 1000
    expect((await ask({ action: 'status' })).state).toBe('trial')
    clock.now += 2000
    expect((await ask({ action: 'status' })).state).toBe('expired')
  })

  it('one inbox gets one trial, however the address is written', async () => {
    await ask({ action: 'status' })
    clock.now += 8 * DAY
    for (const email of ['RaviKumar@gmail.com', 'ravi.kumar+new@googlemail.com', 'r.a.v.i.kumar@gmail.com']) {
      expect((await ask({ action: 'status' }, { id: 'u2', email })).state).toBe('expired')
    }
    expect(normalizeEmail('a.b+x@yahoo.com')).toBe('a.b@yahoo.com')
    expect(await emailHash('a@b.com')).toMatch(/^[0-9a-f]{64}$/)
  })

  it.each([['monthly', 9900], ['yearly', 99900]])('charges the %s price set on the server', async (plan, amount) => {
    const { url } = await ask({ action: 'checkout', plan, amount: 1 })
    expect(url).toContain('https://rzp.io/')
    expect(razorpay.createLink.mock.calls[0][0]).toMatchObject({ amount, currency: 'INR', accept_partial: false })
    await expect(ask({ action: 'checkout', plan: 'toString' })).rejects.toMatchObject({ code: 'bad_plan' })
  })

  it('opens only after Razorpay says paid', async () => {
    clock.now += 8 * DAY; await ask({ action: 'status' }); clock.now += 8 * DAY
    await ask({ action: 'checkout', plan: 'monthly' })
    expect((await ask({ action: 'sync' })).state).toBe('expired')
    Object.assign(links.plink_0, { status: 'paid', amount_paid: 9900, payments: [{ payment_id: 'pay_1', status: 'captured' }] })
    expect((await ask({ action: 'sync' })).state).toBe('paid')
  })

  it('a second tap reuses the open link', async () => {
    const a = await ask({ action: 'checkout', plan: 'yearly' })
    expect(await ask({ action: 'checkout', plan: 'yearly' })).toEqual(a)
    expect(razorpay.createLink).toHaveBeenCalledTimes(1)
  })

  it('accepts only webhooks signed by Razorpay, for links this app made', async () => {
    await ask({ action: 'checkout', plan: 'monthly' })
    const body = (id) => JSON.stringify({ event: 'payment_link.paid', payload: { payment_link: { entity: { id, amount_paid: 9900 } }, payment: { entity: { id: 'pay_9' } } } })
    const sign = (b) => createHmac('sha256', 's3').update(b).digest('hex')
    await expect(handleWebhook(body('plink_0'), 'bad', 's3', db)).rejects.toMatchObject({ status: 401 })
    await expect(handleWebhook(body('plink_0'), sign(body('plink_0')), '', db)).rejects.toMatchObject({ status: 401 })
    expect(await handleWebhook(body('other'), sign(body('other')), 's3', db)).toEqual({ ignored: true })
    expect(await handleWebhook(body('plink_0'), sign(body('plink_0')), 's3', db)).toEqual({ ok: true })
    expect(db.payments[0].status).toBe('paid')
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
    respond(200, { state: 'trial', until: T0 + 2 * DAY, now: T0 })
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

  it('explains a wrong code and a bad email', async () => {
    respond(403, { error_code: 'otp_expired' })
    await expect(account.verifyCode('x@y.in', '123456')).rejects.toMatchObject({ code: 'bad_code' })
    respond(429, {})
    await expect(account.sendCode('x@y.in')).rejects.toMatchObject({ code: 'too_many' })
  })
})
