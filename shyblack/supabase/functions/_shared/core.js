// Billing rules, free of any server API so the app's test suite can run them.

export const PLANS = {
  monthly: { amount: 9900, label: 'Monthly plan' },
  yearly: { amount: 99900, label: 'Yearly plan' },
}
const REUSE_MS = 10 * 60 * 1000
const LINK_LIFE_MS = 60 * 60 * 1000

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

export function describeAccess(row, email, now = Date.now()) {
  const paid = row.paid_until ? Date.parse(row.paid_until) : 0
  const trial = Date.parse(row.trial_ends_at)
  return {
    email,
    state: paid > now ? 'paid' : trial > now ? 'trial' : 'expired',
    until: Math.max(paid, trial),
    trialEndsAt: trial,
    plan: row.plan || null,
    now,
    prices: { monthly: PLANS.monthly.amount / 100, yearly: PLANS.yearly.amount / 100 },
  }
}

async function settle(link, db) {
  if (link.status === 'paid') {
    const payment = (link.payments || []).find((p) => p.status === 'captured') || (link.payments || [])[0]
    return db.recordPayment(link.id, payment?.payment_id || link.id, link.amount_paid)
  }
  if (link.status === 'expired' || link.status === 'cancelled') await db.closeLink(link.id)
  return null
}

/** Everything the app can ask for. `user` is already verified by Supabase Auth. */
export async function handleBilling({ action, plan }, user, { db, razorpay, now = Date.now }) {
  const hash = await emailHash(user.email)
  let row = await db.openAccess(hash, user.id)

  if (action === 'status') return describeAccess(row, user.email, now())

  if (action === 'sync') {
    for (const open of await db.openLinks(hash)) {
      row = (await settle(await razorpay.getLink(open.link_id), db)) || row
    }
    return describeAccess(row, user.email, now())
  }

  if (action === 'checkout') {
    if (!Object.hasOwn(PLANS, plan || '')) throw new HttpError(400, 'bad_plan')
    const recent = (await db.openLinks(hash)).find((p) => p.plan === plan && now() - Date.parse(p.created_at) < REUSE_MS)
    if (recent) return { url: recent.link_url }
    const link = await razorpay.createLink({
      amount: PLANS[plan].amount,
      currency: 'INR',
      accept_partial: false,
      description: `Expense Tracker - ShyBlack, ${PLANS[plan].label}`,
      reference_id: crypto.randomUUID(),
      customer: { email: user.email },
      notify: { email: false, sms: false },
      reminder_enable: false,
      expire_by: Math.floor((now() + LINK_LIFE_MS) / 1000),
      notes: { plan },
    })
    await db.addPayment({ email_hash: hash, user_id: user.id, plan, amount: PLANS[plan].amount, link_id: link.id, link_url: link.short_url })
    return { url: link.short_url }
  }

  if (action === 'delete_account') {
    await db.deleteUser(user.id)
    return { deleted: true }
  }
  throw new HttpError(400, 'bad_action')
}

export async function handleWebhook(body, signature, secret, db) {
  if (!(await validSignature(body, signature, secret))) throw new HttpError(401, 'bad_signature')
  const event = JSON.parse(body)
  if (event.event !== 'payment_link.paid') return { ignored: true }
  const link = event.payload.payment_link.entity
  // The Razorpay account may sell other things with links this app never made.
  if (!(await db.knowsLink(link.id))) return { ignored: true }
  await db.recordPayment(link.id, event.payload.payment?.entity?.id || link.id, link.amount_paid)
  return { ok: true }
}
