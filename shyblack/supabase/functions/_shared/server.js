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

export const db = {
  openAccess: async (hash, user) => one(await rest('rpc/open_access', 'POST', { p_email_hash: hash, p_user: user })),
  recordPayment: async (link, payment, amount) => one(await rest('rpc/record_payment', 'POST', { p_link: link, p_payment: payment, p_amount: amount })),
  openLinks: (hash) => rest(`payments?email_hash=eq.${q(hash)}&status=eq.created&order=created_at.desc&limit=5`),
  addPayment: (row) => rest('payments', 'POST', row, 'return=minimal'),
  closeLink: (link) => rest(`payments?link_id=eq.${q(link)}&status=eq.created`, 'PATCH', { status: 'closed' }, 'return=minimal'),
  knowsLink: async (link) => (await rest(`payments?link_id=eq.${q(link)}&select=id`)).length > 0,
  deleteUser: (id) => call(`${URL_BASE}/auth/v1/admin/users/${q(id)}`, { method: 'DELETE', headers: { apikey: SERVICE_KEY, ...auth } }, 'delete_failed'),
}

const razorpayCall = (path, body) => call(`https://api.razorpay.com/v1/${path}`, {
  method: body ? 'POST' : 'GET',
  headers: {
    Authorization: `Basic ${btoa(`${Deno.env.get('RAZORPAY_KEY_ID')}:${Deno.env.get('RAZORPAY_KEY_SECRET')}`)}`,
    'Content-Type': 'application/json',
  },
  body: body ? JSON.stringify(body) : undefined,
}, 'razorpay_error')
export const razorpay = {
  createLink: (body) => razorpayCall('payment_links', body),
  getLink: (id) => razorpayCall(`payment_links/${q(id)}`),
}

export async function currentUser(req) {
  const token = req.headers.get('authorization') || ''
  const res = await fetch(`${URL_BASE}/auth/v1/user`, { headers: { apikey: SERVICE_KEY, Authorization: token } })
  if (!res.ok) throw new HttpError(401, 'signed_out')
  const user = await res.json()
  if (!user.email || !user.email_confirmed_at) throw new HttpError(401, 'signed_out')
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
