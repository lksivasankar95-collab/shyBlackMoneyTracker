/* global Deno */
// Talks to Supabase and Razorpay. Secrets come from the function's settings.
import { HttpError } from './core.js'

const URL_BASE = Deno.env.get('SUPABASE_URL')
const secretKeys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}')
const SERVICE_KEY = secretKeys.default || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

async function call(url, options, failure) {
  const res = await fetch(url, options)
  const text = await res.text()
  if (!res.ok) {
    console.error(failure, res.status, text.slice(0, 300))
    throw new HttpError(502, failure)
  }
  return text ? JSON.parse(text) : null
}

const auth = SERVICE_KEY?.startsWith('sb_') ? {} : { Authorization: `Bearer ${SERVICE_KEY}` }
const rest = (path, method = 'GET', body, prefer) => call(`${URL_BASE}/rest/v1/${path}`, {
  method,
  headers: { apikey: SERVICE_KEY, ...auth, 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}) },
  body: body ? JSON.stringify(body) : undefined,
}, 'database_error')
const one = (r) => (Array.isArray(r) ? r[0] : r)
const q = encodeURIComponent

const OPEN = 'status=not.in.(cancelled,completed,expired)'

export const db = {
  openAccess: async (hash, user, device) => one(await rest('rpc/open_access', 'POST', { p_email_hash: hash, p_user: user, p_device_hash: device })),
  openSubscriptions: (hash) => rest(`subscriptions?email_hash=eq.${q(hash)}&${OPEN}&order=created_at.desc&limit=10`),
  findSubscription: async (id, mode) => one(await rest(`subscriptions?id=eq.${q(id)}&mode=eq.${mode}`)),
  addSubscription: (row) => rest('subscriptions', 'POST', row, 'return=minimal'),
  markCancelAtEnd: (id) => rest(`subscriptions?id=eq.${q(id)}`, 'PATCH', { cancel_at_end: true }, 'return=minimal'),
  applySubscription: async (s) => one(await rest('rpc/apply_subscription', 'POST', {
    p_sub: s.id, p_mode: s.mode, p_status: s.status, p_paid_count: s.paidCount, p_paid_until: s.paidUntil,
  })),
  deleteUser: (id) => call(`${URL_BASE}/auth/v1/admin/users/${q(id)}`, { method: 'DELETE', headers: { apikey: SERVICE_KEY, ...auth } }, 'delete_failed'),
}

// Admins pay with Razorpay's test keys, everyone else with the live ones.
const setting = (mode, name) => {
  const value = Deno.env.get(`RAZORPAY_${mode.toUpperCase()}_${name}`)
  if (!value) {
    console.error(`RAZORPAY_${mode.toUpperCase()}_${name} is not set`)
    throw new HttpError(503, 'not_configured')
  }
  return value
}
const razorpayCall = (mode, path, body) => call(`https://api.razorpay.com/v1/${path}`, {
  method: body ? 'POST' : 'GET',
  headers: {
    Authorization: `Basic ${btoa(`${setting(mode, 'KEY_ID')}:${setting(mode, 'KEY_SECRET')}`)}`,
    'Content-Type': 'application/json',
  },
  body: body ? JSON.stringify(body) : undefined,
}, 'razorpay_error')
export const razorpay = {
  planId: (mode, plan) => setting(mode, `PLAN_${plan.toUpperCase()}`),
  getPlan: (mode, id) => razorpayCall(mode, `plans/${q(id)}`),
  createSubscription: (mode, body) => razorpayCall(mode, 'subscriptions', body),
  getSubscription: (mode, id) => razorpayCall(mode, `subscriptions/${q(id)}`),
  cancelSubscription: (mode, id, atEnd) => razorpayCall(mode, `subscriptions/${q(id)}/cancel`, { cancel_at_cycle_end: atEnd }),
}
export const webhookSecrets = {
  live: Deno.env.get('RAZORPAY_LIVE_WEBHOOK_SECRET'),
  test: Deno.env.get('RAZORPAY_TEST_WEBHOOK_SECRET'),
}

export async function currentUser(req) {
  const token = req.headers.get('authorization') || ''
  const res = await fetch(`${URL_BASE}/auth/v1/user`, { headers: { apikey: SERVICE_KEY, Authorization: token } })
  if (!res.ok) throw new HttpError(401, 'signed_out')
  const user = await res.json()
  if (!user.email || !user.email_confirmed_at) throw new HttpError(401, 'signed_out')
  // app_metadata is written by Supabase only. Google is the one way in.
  if (!user.app_metadata?.providers?.includes('google')) throw new HttpError(401, 'signed_out')
  return user
}

export function serve(handler) {
  Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
    const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
    if (req.method !== 'POST') return reply(405, { error: 'post_only' })
    try {
      return reply(200, await handler(req))
    } catch (err) {
      if (!(err instanceof HttpError)) console.error(err)
      return reply(err.status || 500, { error: err.code || 'server_error' })
    }
  })
}
