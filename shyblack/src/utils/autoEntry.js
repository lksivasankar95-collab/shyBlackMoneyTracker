import { registerPlugin } from '@capacitor/core'
import { isAndroidNative } from './downloadService'
import { parseSingleUpiMessage } from './statementImport'
import { guessCategory } from './categorize'
import { toDateStr } from './dates'

export const AutoEntry = registerPlugin('AutoEntry')
export const isAutoEntrySupported = () => isAndroidNative()

const APP_METHOD = {
  'com.google.android.apps.nbu.paisa.user': 'gpay',
  'com.phonepe.app': 'phonepe',
  'net.one97.paytm': 'paytm',
}

const AMT = '(?:rs\\.?|inr|₹)\\s?([\\d,]+(?:\\.\\d{1,2})?)'
const NAME = "([^₹\\n]{2,60}?)"
const END = '(?=\\s*(?:[.!,|]|\\n|$|\\bon\\b|\\bvia\\b|\\busing\\b|\\bthrough\\b|\\bfrom\\b|\\bto your\\b|\\bin your\\b|\\bwas\\b|\\bis\\b|\\bhas\\b|\\bsuccess|\\bupi\\b|\\btxn\\b|\\bref\\b))'
const re = (s) => new RegExp(s, 'i')

// Payment apps also post offers, so only sentences that state a finished
// payment are accepted. Order matters: "paid you" before "paid".
const APP_PATTERNS = [
  ['income', re(`${NAME}\\s+(?:has\\s+)?(?:paid|sent)\\s+you\\s+${AMT}`), 1, 2],
  ['income', re(`(?:you(?:'ve| have)?\\s+)?received\\s+${AMT}\\s+from\\s+${NAME}${END}`), 2, 1],
  ['income', re(`${AMT}\\s+(?:was |has been )?(?:received|credited)\\s+from\\s+${NAME}${END}`), 2, 1],
  ['income', re(`${NAME}\\s+(?:has\\s+)?sent\\s+${AMT}\\s+to\\s+your`), 1, 2],
  ['expense', re(`(?:you(?:'ve| have)?\\s+)?(?:paid|sent)\\s+${AMT}\\s+(?:successfully\\s+)?to\\s+${NAME}${END}`), 2, 1],
  ['expense', re(`${AMT}\\s+(?:was |has been )?(?:paid|sent)\\s+(?:successfully\\s+)?to\\s+${NAME}${END}`), 2, 1],
  ['expense', re(`payment\\s+of\\s+${AMT}\\s+to\\s+${NAME}\\s+(?:is |was |has been )?(?:successful|completed|done)`), 2, 1],
]
const NOT_DONE = /request|remind|\bdue\b|fail|declin|pending|processing|cashback|reward|offer|\bwin\b|\bwon\b|up ?to (?:rs|₹|inr)|will be|scheduled|autopay|mandate|\bif you\b|refer|scratch|voucher|coupon|tap to pay|pay now/i

function parseAppAlert(title, text) {
  const texts = [text, title, `${title} ${text}`, `${title}\n${text}`]
  if (NOT_DONE.test(`${title} ${text}`)) return null
  for (const s of texts) {
    for (const [type, pattern, nameAt, amountAt] of APP_PATTERNS) {
      const m = s.match(pattern)
      if (!m) continue
      const amount = parseFloat(m[amountAt].replace(/,/g, ''))
      if (!(amount > 0)) continue
      return { type, amount, note: m[nameAt].replace(/\s+/g, ' ').replace(/^(?:hey|hi|you)\W+/i, '').trim() }
    }
  }
  return null
}

/** Turns one captured alert into an entry, or null when it is not a payment. */
export function parseCapturedAlert(item) {
  if (!item) return null
  const { pkg, title = '', text = '', sms, time } = item
  const parsed = sms ? parseSingleUpiMessage(text) : parseAppAlert(title, text)
  if (!parsed) return null
  return {
    type: parsed.type,
    amount: parsed.amount,
    note: parsed.note || (parsed.type === 'income' ? 'Payment received' : 'Payment sent'),
    category: guessCategory(parsed.note, parsed.type),
    date: toDateStr(time || Date.now()),
    paymentMethod: sms ? parsed.paymentMethod : (APP_METHOD[pkg] || 'upi'),
    source: 'auto_notification',
    autoId: stampOf(item),
    autoAt: time || Date.now(),
    autoFrom: sms ? 'sms' : pkg,
  }
}

export const stampOf = (item) => `${item.id}@${item.time}`

const PAIR_WINDOW_MS = 10 * 60 * 1000

/**
 * New entries from a batch of alerts. One payment often produces two alerts (the
 * UPI app and the bank SMS): those pair up into a single entry, while two real
 * payments of the same amount from the same app both stay.
 */
export function collectAutoEntries(items, existing = []) {
  const known = new Set(existing.map((t) => t.autoId).filter(Boolean))
  const partners = existing.filter((t) => t.autoAt).map((t) => ({ tx: t, used: false }))
  const out = []
  for (const item of [...(items || [])].sort((a, b) => a.time - b.time)) {
    if (known.has(stampOf(item))) continue
    const tx = parseCapturedAlert(item)
    if (!tx) continue
    known.add(tx.autoId)
    const pair = partners.find((p) => !p.used && p.tx.type === tx.type && Math.abs(p.tx.amount - tx.amount) < 0.01
      && p.tx.autoFrom !== tx.autoFrom && Math.abs(p.tx.autoAt - tx.autoAt) <= PAIR_WINDOW_MS)
    if (pair) {
      pair.used = true
      // Keep the better description when the first alert had none.
      if (/^(?:Bank (?:payment|credit)|Payment (?:sent|received))$/.test(pair.tx.note) && out.includes(pair.tx)) {
        pair.tx.note = tx.note
        pair.tx.category = tx.category
      }
      continue
    }
    out.push(tx)
    partners.push({ tx, used: false })
  }
  return out
}
