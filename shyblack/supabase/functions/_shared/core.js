// Billing rules, free of any server API so the app's test suite can run them.

export const PLANS = {
  // `cycles` is how many payments one autopay approval covers: 10 years.
  monthly: { amount: 9900, period: 'monthly', cycles: 120 },
  yearly: { amount: 99900, period: 'yearly', cycles: 10 },
}
const HOUR = 60 * 60 * 1000
// How long a payment page works. After that an old page cannot become a second approval.
const PAGE_LIFE_MS = HOUR
const PAGE_REUSE_MS = HOUR / 2
// A renewal can take a while to clear, and Razorpay retries a failed one for days.
const RENEWAL_GRACE_MS = 3 * 24 * HOUR
const LIVE = ['authenticated', 'active', 'pending']

export class HttpError extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code }
}

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')

/** ravi.kumar+2@gmail.com and ravikumar@gmail.com are one inbox, so one free trial. */
export function normalizeEmail(email) {
  const [rawName, rawDomain] = String(email || '').trim().toLowerCase().split('@')
  if (!rawName || !rawDomain) throw new HttpError(400, 'bad_email')
  const domain = rawDomain === 'googlemail.com' ? 'gmail.com' : rawDomain
  let name = rawName.split('+')[0]
  if (domain === 'gmail.com') name = name.replace(/\./g, '')
  return `${name}@${domain}`
}

export async function emailHash(email) {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalizeEmail(email))))
}

export async function validSignature(body, signature, secret) {
  if (!secret || !signature) return false
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const expected = hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body)))
  if (expected.length !== signature.length) return false
  let diff = 0
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i)
  return diff === 0
}

export async function deviceHash(device) {
  const id = String(device || '').trim()
  if (!/^[\w-]{8,128}$/.test(id)) return null
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`device:${id}`)))
}

const time = (iso) => (iso ? Date.parse(iso) : 0)
const renews = (sub) => LIVE.includes(sub.status) && !sub.cancel_at_end
/** When the free or paid time really ends, before any grace for a renewal. */
const endOf = (row) => Math.max(time(row.paid_until), time(row.trial_ends_at))
const modeOf = (row) => (row.is_admin ? 'test' : 'live')

export function describeAccess(row, subs, email, now = Date.now()) {
  const sub = subs.find(renews) || null
  const ends = endOf(row)
  // Only a payment that follows free or paid days gets grace. Approving autopay after
  // the time has ended opens nothing until the first payment arrives.
  const until = ends + (sub && (sub.paid_count > 0 || sub.start_at) ? RENEWAL_GRACE_MS : 0)
  return {
    email,
    state: until <= now ? 'expired' : time(row.trial_ends_at) > now && time(row.paid_until) <= now ? 'trial' : 'paid',
    until,
    ends,
    autopay: !!sub,
    paymentFailed: sub?.status === 'pending',
    plan: sub?.plan || row.plan || null,
    trialBlocked: !!row.trial_blocked,
    test: modeOf(row) === 'test',
    now,
    prices: { monthly: PLANS.monthly.amount / 100, yearly: PLANS.yearly.amount / 100 },
  }
}

/** Copies Razorpay's current view of one subscription into the database. */
async function refreshSubscription(sub, { db, razorpay }) {
  const remote = await razorpay.getSubscription(sub.mode, sub.id)
  // While a renewal is failing, the current cycle has not been paid for yet.
  const paidTo = ['pending', 'halted'].includes(remote.status) ? remote.current_start : remote.current_end
  const row = await db.applySubscription({
    id: sub.id, mode: sub.mode, status: remote.status, paidCount: remote.paid_count || 0,
    paidUntil: remote.paid_count > 0 && paidTo ? new Date(paidTo * 1000).toISOString() : null,
  })
  return { row, sub: { ...sub, status: remote.status, paid_count: remote.paid_count || 0 } }
}

async function stopNow(sub, { db, razorpay }) {
  await razorpay.cancelSubscription(sub.mode, sub.id, false)
  await db.applySubscription({ id: sub.id, mode: sub.mode, status: 'cancelled', paidCount: sub.paid_count, paidUntil: null })
}

/** Everything the app can ask for. `user` is already verified by Supabase Auth. */
export async function handleBilling({ action, plan, device }, user, { db, razorpay, now = Date.now }) {
  const hash = await emailHash(user.email)
  let row = await db.openAccess(hash, user.id, await deviceHash(device))
  if (!row?.email_hash) throw new HttpError(400, 'no_device')
  let subs = await db.openSubscriptions(hash)
  const services = { db, razorpay }
  const refreshAll = async () => {
    const fresh = []
    for (const sub of subs) {
      const done = await refreshSubscription(sub, services)
      row = done.row || row
      fresh.push(done.sub)
    }
    subs = fresh
  }

  if (action === 'status') return describeAccess(row, subs, user.email, now())

  if (action === 'sync') {
    await refreshAll()
    return describeAccess(row, subs, user.email, now())
  }

  if (action === 'checkout') {
    if (!Object.hasOwn(PLANS, plan || '')) throw new HttpError(400, 'bad_plan')
    await refreshAll()
    // Two approvals would mean two payments every month.
    if (subs.some(renews)) throw new HttpError(409, 'already_on')
    const mode = modeOf(row)
    const { amount, period, cycles } = PLANS[plan]
    // Free or paid days that are left stay free: the first payment is taken after them.
    const start = endOf(row) - now() > HOUR ? endOf(row) : null
    const unused = subs.filter((s) => s.status === 'created')
    const reusable = unused.find((s) => s.plan === plan && s.mode === mode && now() - time(s.created_at) < PAGE_REUSE_MS && (start ? time(s.start_at) === start : !s.start_at))
    for (const old of subs) {
      if (old === reusable || old.cancel_at_end) continue
      // Best effort for an unused page: it stops working by itself within the hour.
      await stopNow(old, services).catch((err) => console.error('could not stop', old.id, err.message))
    }
    if (reusable) return { url: reusable.short_url }

    const planId = razorpay.planId(mode, plan)
    const remotePlan = await razorpay.getPlan(mode, planId)
    if (remotePlan.item?.amount !== amount || remotePlan.item?.currency !== 'INR' || remotePlan.period !== period || remotePlan.interval !== 1) {
      throw new HttpError(500, 'plan_mismatch')
    }
    const made = await razorpay.createSubscription(mode, {
      plan_id: planId,
      total_count: cycles,
      quantity: 1,
      expire_by: Math.floor((now() + PAGE_LIFE_MS) / 1000),
      ...(start ? { start_at: Math.floor(start / 1000) } : {}),
      notes: { app: 'expense-tracker', plan },
    })
    await db.addSubscription({
      id: made.id, email_hash: hash, user_id: user.id, mode, plan, short_url: made.short_url,
      start_at: start ? new Date(start).toISOString() : null,
    })
    return { url: made.short_url }
  }

  if (action === 'cancel_autopay') {
    await refreshAll()
    for (const sub of subs.filter(renews)) {
      if (sub.status === 'active') {
        await razorpay.cancelSubscription(sub.mode, sub.id, true)
        await db.markCancelAtEnd(sub.id)
        sub.cancel_at_end = true
      } else {
        // Nothing has been charged for the coming cycle, so there is no cycle to finish.
        await stopNow(sub, services)
        sub.status = 'cancelled'
      }
    }
    return describeAccess(row, subs, user.email, now())
  }

  if (action === 'delete_account') {
    await refreshAll()
    // Autopay must end first. If Razorpay does not confirm, the account stays.
    for (const sub of subs) {
      if (sub.status === 'created') await stopNow(sub, services).catch((err) => console.error('could not stop', sub.id, err.message))
      else if (!['cancelled', 'completed', 'expired'].includes(sub.status)) await stopNow(sub, services)
    }
    await db.deleteUser(user.id)
    return { deleted: true }
  }
  throw new HttpError(400, 'bad_action')
}

/** `secrets` is { live, test }. A test event can only ever touch a test subscription. */
export async function handleWebhook(body, signature, secrets, { db, razorpay }) {
  let mode = null
  for (const name of ['live', 'test']) {
    if (!mode && await validSignature(body, signature, secrets[name])) mode = name
  }
  if (!mode) throw new HttpError(401, 'bad_signature')
  const event = JSON.parse(body)
  const id = String(event.event).startsWith('subscription.') && event.payload?.subscription?.entity?.id
  if (!id) return { ignored: true }
  // The Razorpay account may have subscriptions this app never made.
  const sub = await db.findSubscription(id, mode)
  if (!sub) return { ignored: true }
  // Events can arrive late or out of order, so ask Razorpay for the state right now.
  await refreshSubscription(sub, { db, razorpay })
  return { ok: true }
}
