import { handleWebhook } from '../_shared/core.js'
import { db, serve } from '../_shared/server.js'

serve(async (req: Request) => handleWebhook(
  await req.text(), req.headers.get('x-razorpay-signature'), Deno.env.get('RAZORPAY_WEBHOOK_SECRET'), db,
))
