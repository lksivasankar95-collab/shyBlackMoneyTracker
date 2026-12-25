import { handleWebhook } from '../_shared/core.js'
import { db, razorpay, serve, webhookSecrets } from '../_shared/server.js'

serve(async (req: Request) => handleWebhook(
  await req.text(), req.headers.get('x-razorpay-signature'), webhookSecrets, { db, razorpay },
))
