/**
 * Picks a category for imported entries from the text a bank prints next to them.
 * User-defined rules still win: they are applied later, in addTransactionsBulk.
 */
const EXPENSE_RULES = [
  ['emi', /\b(emi|loan (?:repay\w*|a\/?c|instal\w*)|bajaj fin\w*|home credit|nach\b.*\b(?:fin|loan|capital)|kreditbee|moneyview|hdb fin\w*|muthoot|manappuram|cholamandalam|shriram fin\w*)\b/i],
  ['trading_deposit', /\b(zerodha|groww|upstox|angel ?one|angel broking|dhan|5paisa|binance|coindcx|wazirx|coinswitch|delta exchange|nextbillion|iccl|nsccl|bse star)\b/i],
  ['fuel', /\b(petrol\w*|diesel|fuel\w*|filling station|service station|indian ?oil|iocl|bpcl|hpcl|bharat petro\w*|hindustan petro\w*|nayara|cng|hp pay)\b/i],
  ['food', /\b(zomato|swiggy|instamart|zepto|blinkit|bigbasket|dunzo|restaurant\w*|hotel|biryani|cafe|caffe|coffee|tea|bakery|bakes|sweets|juice|mess|tiffin|foods?|domino\w*|pizza\w*|kfc|mcdonald\w*|burger\w*|saravana bhavan|a2b|supermarket|super market|grocer\w*|kirana|maligai|provision\w*|vegetable\w*|fruits?|milk|aavin|dairy|chicken|mutton)\b/i],
  ['subscription', /\b(netflix|spotify|prime video|amazon prime|hotstar|jiohotstar|youtube|google (?:play|one)|apple\.com|icloud|openai|chatgpt|anthropic|claude|sonyliv|zee5|sun ?nxt|audible|linkedin)\b/i],
  ['bills', /\b(electric\w*|tangedco|tneb|bescom|tnpdcl|kseb|airtel|jio|reliance jio|vodafone|\bvi\b|bsnl|act fibernet|hathway|broadband|recharge|postpaid|prepaid|dth|tata ?play|tata ?sky|sun direct|water (?:bill|tax|board)|gas (?:bill|agency)|indane|bharat gas|hp gas|lic|insurance|premium|property tax|bbps|bill ?desk|billpay|rent|maintenance|fastag|school|college|tuition|fees|charges|chrg|gst|sms chg)\b/i],
  ['shopping', /\b(amazon|flipkart|myntra|ajio|meesho|nykaa|dmart|d mart|avenue super\w*|reliance (?:retail|trends|digital)|croma|pothys|saravana stores|chennai silks|textile\w*|silks|jewell\w*|lifestyle|decathlon|ikea|westside|zudio|pantaloons|max fashion|lenskart|mobiles?|electronics|store|stores|mart|traders)\b/i],
]
const INCOME_RULES = [
  ['salary', /\b(salary|sal cr|payroll|wages|stipend)\b/i],
  ['trading_withdrawal', /\b(zerodha|groww|upstox|angel ?one|angel broking|dhan|5paisa|binance|coindcx|wazirx|coinswitch|delta exchange|iccl|nsccl)\b/i],
  ['investment', /\b(dividend|interest|int\.? ?(?:pd|paid|cr)|int\.coll|fd (?:closure|maturity|int)|mutual fund|redemption|coupon)\b/i],
  // Earnings that gig-work and merchant apps pay out to drivers, riders and shops.
  ['freelance', /\b(ani technologies|ola\b|roppen|rapido|uber|namma yatri|zomato|swiggy|bundl tech\w*|porter|smartshift|zepto|blinkit|urban ?company|dunzo|shadowfax|razorpay|cashfree|payu|instamojo|paypal|upwork|fiverr|settlement)\b/i],
]

const NOT_EARNED = /\b(refund\w*|reversal|reversed|rev(?=[-/ ])|cashback|cash back|returned|failed|loan (?:disb\w*|credit)|disburse\w*|self|own a\/?c|goal withdrawal)\b/i

/** Refunds, reversals, loans and own-account moves are credits but not income earned. */
export function isLikelyNotEarned(tx) {
  if (!tx) return false
  if (tx.goalId || tx.source === 'goal' || tx.category === 'trading_withdrawal') return true
  return NOT_EARNED.test(String(tx.note || ''))
}

export function guessCategory(note, type) {
  const text = String(note || '')
  if (type === 'income') {
    if (NOT_EARNED.test(text)) return 'other_income'
    return INCOME_RULES.find(([, re]) => re.test(text))?.[0] || 'other_income'
  }
  return EXPENSE_RULES.find(([, re]) => re.test(text))?.[0] || 'other_expense'
}
