import { handleBilling } from '../_shared/core.js'
import { currentUser, db, razorpay, serve } from '../_shared/server.js'

serve(async (req: Request) => handleBilling(await req.json(), await currentUser(req), { db, razorpay }))
