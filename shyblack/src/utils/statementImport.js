/**
 * Statement import engine (India).
 * Parses:
 *  - Bank / UPI / card alert SMS texts
 *  - Android "SMS Backup & Restore" XML files
 *  - Bank statement and UPI app statement PDFs (text layer or OCR)
 * Produces normalized transactions with dates, notes, amounts and types.
 */

import { normalizeNote, textSimilarity, dateDiffDays } from './fuzzyDuplicates'
import { toDateStr, buildDateStr } from './dates'
import { guessCategory } from './categorize'

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 }
const MON = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*'
const DATE_PATTERNS = [
  { re: /(?<![\d.,])(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/, map: (m) => [m[1], m[2], m[3]] },
  { re: /(?<![\d.,])(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?![\d])/, map: (m) => [m[3], m[2], m[1]] },
  { re: new RegExp(`(?<![\\d.,])(\\d{1,2})(?:st|nd|rd|th)?[-/ ]?${MON}\\.?,?[-/ ]?'?(\\d{4}|\\d{2})(?![\\d])`, 'i'), map: (m) => [m[3], MONTHS[m[2].toLowerCase()], m[1]] },
  { re: new RegExp(`\\b${MON}\\.? (\\d{1,2}),? (\\d{4})\\b`, 'i'), map: (m) => [m[3], MONTHS[m[1].toLowerCase()], m[2]] },
]

/** Earliest real calendar date in the text: { date, index, raw } or null. */
export function findDate(text) {
  let best = null
  for (const { re, map } of DATE_PATTERNS) {
    const m = String(text || '').match(re)
    if (!m) continue
    const date = buildDateStr(...map(m))
    if (date && (!best || m.index < best.index)) best = { date, index: m.index, raw: m[0] }
  }
  return best
}

const toNumber = (s) => parseFloat(String(s).replace(/,/g, ''))
const near = (a, b) => Math.abs(a - b) < 0.011

/* ── SMS ─────────────────────────────────────────────────────────── */

export function parseUpiSms(text) {
  return String(text || '')
    .split(/\r?\n+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map(parseSingleUpiMessage)
    .filter(Boolean)
}

const SMS_MONEY = /(?:rs\.?|inr|₹)\s?([\d,]+(?:\.\d{1,2})?)/i
const SMS_CONTEXT = /upi|phonepe|gpay|paytm|bhim|@[a-z]{2,}|\ba\/?c\b|acct|account|\bcard\b|\bbank\b|\batm\b|neft|imps|rtgs|wallet/i
// Codes, offers, reminders and requests mention money that has not moved.
const SMS_NOT_A_PAYMENT = /\botp\b|one.?time.?password|do not share.*(?:code|pin)|will be (?:auto.?)?(?:debited|deducted|credited)|to be debited|has requested|requesting|collect request|payment request|\bis due\b|due (?:on|date|by)|pre.?approved|eligible for|apply now|\bfailed\b|declined|unsuccessful|not been (?:debited|processed)|insufficient/i
const SMS_OUT = /\b(debited|debit|spent|paid|deducted|purchase|sent|withdrawn|withdrawal|outward|transferred)\b/i
const SMS_IN = /\b(credited|credit(?! card)|received|deposited|refund(?:ed)?|inward|added)\b/i

export function parseSingleUpiMessage(message) {
  const msg = String(message || '')
  if (!SMS_CONTEXT.test(msg) || SMS_NOT_A_PAYMENT.test(msg)) return null
  const amountMatch = msg.match(SMS_MONEY)
  if (!amountMatch) return null
  const amount = toNumber(amountMatch[1])
  if (!amount || amount <= 0) return null

  // Whichever word comes first describes the reader's own account:
  // "A/c debited for Rs 250; ZOMATO credited" is an expense.
  const out = msg.match(SMS_OUT)
  const inn = msg.match(SMS_IN)
  if (!out && !inn) return null
  const type = out && (!inn || out.index < inn.index) ? 'expense' : 'income'

  const bankMatch = msg.match(/(?:from|to|into|in)\s+([A-Za-z ]+?)\s+(?:a\/?c|acct|account|wallet|bank)\b/i)
  const refMatch = msg.match(/(?:ref(?:erence)?(?: ?no)?|UTR|RRN|UPI ref)[.:\s#]*([A-Z0-9-]{6,})/i)
  const found = findDate(msg)

  return {
    type,
    amount,
    date: found ? found.date : null,
    note: smsNote(msg, type),
    bank: bankMatch ? bankMatch[1].trim() : 'UPI',
    ref: refMatch ? refMatch[1] : null,
    via: /upi/i.test(msg) ? 'UPI' : null,
    paymentMethod: /upi|@[a-z]{2,}/i.test(msg) ? 'upi' : /\bcard\b/i.test(msg) ? 'card' : /\batm\b/i.test(msg) ? 'cash' : 'bank_transfer',
    source: 'upi_sms',
  }
}

function smsNote(msg, type) {
  const clean = (s) => s.replace(/\s+/g, ' ').trim().replace(/[\s.,;:-]+$/, '').slice(0, 80)
  const explicit = msg.match(/\b(?:note|remarks?|info)\s*[:-]\s*([^.;\n]+)/i)
  if (explicit && clean(explicit[1])) return clean(explicit[1])
  if (/\batm\b/i.test(msg) && type === 'expense') return 'ATM cash withdrawal'
  const stop = '(?=\\s+(?:on|via|ref|upi|using|from|a\\/?c|not you|avl|bal|dated|through|for)\\b|\\s*[.;,(\\n]|\\s+\\d|$)'
  const words = type === 'expense' ? '(?:to|at|towards|trf to)' : '(?:from|by)'
  const re = new RegExp(`\\b${words}\\s+(?:vpa\\s+)?([A-Za-z0-9][A-Za-z0-9 .&'_*@-]{1,50}?)${stop}`, 'gi')
  for (const m of msg.matchAll(re)) {
    const name = clean(m[1]).replace(/@.*$/, '')
    if (name.length > 1 && !/^(?:your|you|a\/?c|acct|account|bank|upi|vpa|rs|inr|[x*\d]+)\b/i.test(name) && !/\b(?:bank|a\/?c)$/i.test(name)) return name
  }
  const beneficiary = msg.match(/;\s*([A-Za-z][A-Za-z0-9 .&-]{1,40}?)\s+credited/i)
  if (beneficiary) return clean(beneficiary[1])
  return type === 'expense' ? 'Bank payment' : 'Bank credit'
}

export function parseSmsBackupXml(xmlText, options = {}) {
  const fallbackDate = options.fallbackDate || toDateStr()
  const transactions = []
  for (const [, attrs] of String(xmlText || '').matchAll(/<sms\s+((?:[\w:-]+\s*=\s*(?:"[^"]*"|'[^']*')\s*)+)\/?>/g)) {
    const attr = (name) => attrs.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`))?.slice(1).find((x) => x != null)
    if (attr('type') === '2') continue // sent by the user, not a bank alert
    const parsed = parseSingleUpiMessage(decodeXmlEntities(attr('body')))
    if (!parsed) continue
    const ms = Number(attr('date'))
    transactions.push({ ...parsed, date: parsed.date || (ms ? toDateStr(ms) : fallbackDate) })
  }
  return transactions
}

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

/* ── Statements ──────────────────────────────────────────────────── */

const MONEY = /(?:(₹|rs\.?|inr)\s*)?(-?\d[\d,]*\.\d{2}|(?<=(?:₹|rs\.?|inr)\s*)\d[\d,]*)(?!\d|[-/.]\d)\s*(\(?\b(?:cr|dr)\b\)?)?/gi
const OPENING = /opening balance|balance b\/?f|\bb\/f\b|brought forward/i
const NOT_A_ROW = /opening balance|closing balance|balance [bc]\/?f|brought forward|carried forward|statement (?:period|from|of)|grand total|^\s*total\b|page \d+ of|generated on|as on\b|account (?:open|no|number)|\bifsc\b/i
const OUT_STRONG = /\b(debited|debit|withdrawal|withdrawn|wdl|dr|paid to|sent to|outward|atm|pos|purchase|charges|chrg)\b/i
const IN_STRONG = /\b(credited|credit(?! card)|deposit|cr|received|inward|refund|salary|interest|cashback|reversal)\b/i

/**
 * Parses statement text, one entry per dated line, e.g.
 *   01/04/2024  UPI/A2B123456789  ZOMATO  250.00  45,250.00
 *   Dec 24, 2026  Paid to RAVI STORES  DEBIT  ₹250
 * Money in or out is decided by how the running balance moved, which works for
 * every bank's column order, and only falls back to wording when it cannot.
 * Entries that had to be guessed carry `uncertain: true`.
 */
export function parseBankStatementText(text) {
  const rows = []
  let opening = null
  let current = null

  for (const raw of String(text || '').split(/\r?\n+/)) {
    const line = raw.replace(/\s+/g, ' ').trim()
    if (!line) continue
    const found = findDate(line)
    const dated = found && found.index <= 12
    const body = dated ? line.replace(found.raw, ' ') : line
    // A second (value) date is dropped so it is not read as part of the note.
    const second = dated ? findDate(body) : null
    const rest = second && second.index <= 60 ? body.replace(second.raw, ' ') : body
    const money = [...rest.matchAll(MONEY)].map((m) => ({ value: toNumber(m[2]), side: (m[3] || '').toLowerCase().replace(/[()]/g, '') }))

    if (OPENING.test(line) && money.length) { opening = money[money.length - 1].value; current = null; continue }
    if (NOT_A_ROW.test(line)) { current = null; continue }

    if (dated && money.length) {
      current = { date: found.date, money, text: rest.replace(MONEY, ' ') }
      rows.push(current)
    } else if (dated) {
      // Date and narration on one line, figures on the next.
      current = { date: found.date, money: [], text: rest }
      rows.push(current)
    } else if (current && !current.money.length && money.length) {
      current.money = money
      current.text += ` ${rest.replace(MONEY, ' ')}`
    } else if (current && !money.length && current.text.length < 160 && !/^(?:date|particulars|narration|description)\b/i.test(line)) {
      current.text += ` ${line}`
    }
  }

  const entries = rows.filter((r) => r.money.length > 0 && r.money.some((m) => m.value !== 0)).map((r) => {
    const values = r.money.map((m) => Math.abs(m.value))
    const hasBalance = values.length >= 2
    const balance = hasBalance ? r.money[r.money.length - 1] : null
    const candidates = hasBalance ? r.money.slice(0, -1) : r.money
    return {
      ...r,
      candidates: candidates.map((c) => ({ ...c, value: Math.abs(c.value) })).filter((c) => c.value > 0),
      // Overdrawn balances are printed as "500.00 Dr" or with a minus sign.
      balance: balance ? (balance.side === 'dr' ? -Math.abs(balance.value) : balance.value) : null,
    }
  }).filter((r) => r.candidates.length > 0)

  const matchBalance = (row, before) => {
    if (row.balance == null || before == null) return null
    for (const c of row.candidates) {
      if (near(before - c.value, row.balance)) return { type: 'expense', amount: c.value }
      if (near(before + c.value, row.balance)) return { type: 'income', amount: c.value }
    }
    return null
  }
  // Statements run oldest-first or newest-first: use whichever order adds up.
  const forward = entries.map((r, i) => matchBalance(r, i ? entries[i - 1].balance : opening))
  const backward = entries.map((r, i) => matchBalance(r, i < entries.length - 1 ? entries[i + 1].balance : opening))
  const hits = (list) => list.filter(Boolean).length
  const byBalance = hits(backward) > hits(forward) ? backward : forward

  return entries.map((row, i) => {
    let result = byBalance[i]
    let uncertain = false
    if (!result) {
      const marked = row.candidates.find((c) => c.side)
      const pick = marked || row.candidates[0]
      const out = OUT_STRONG.test(row.text)
      const inn = IN_STRONG.test(row.text)
      if (marked) result = { type: marked.side === 'dr' ? 'expense' : 'income', amount: marked.value }
      else if (out !== inn) result = { type: out ? 'expense' : 'income', amount: pick.value }
      else { result = { type: 'expense', amount: pick.value }; uncertain = true }
    }
    const { type, amount } = result
    const note = cleanNarration(row.text)
    return {
      type,
      amount,
      date: row.date,
      note: note || (type === 'expense' ? 'Bank debit' : 'Bank credit'),
      source: 'bank_statement',
      paymentMethod: /upi/i.test(row.text) ? 'upi' : /\batm\b|\batw\b|cash w/i.test(row.text) ? 'cash' : /\bpos\b|card/i.test(row.text) ? 'card' : 'bank_transfer',
      ...(uncertain ? { uncertain: true } : {}),
    }
  })
}

function cleanNarration(text) {
  return String(text || '')
    .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?\b/gi, ' ')
    .replace(/(?:₹|\brs\.?|\binr\b)(?=\s|$)/gi, ' ')
    .replace(/\b(?:debit|credit)\b(?=\s*$)/i, ' ')
    // Bare reference numbers say nothing to a reader and split up the payee name.
    .replace(/(^|\s)\d{9,}(?=\s|$)/g, ' ')
    .replace(/(^|\s)[-|]+(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
}

export function parseStatementFile(source, options = {}) {
  const text = String(options.text || '')
  if (source === 'upi_sms') return parseUpiSms(text)
  if (source === 'sms_backup') return parseSmsBackupXml(text, options)
  if (source === 'bank_pdf') return parseBankStatementText(text, options)
  return []
}

export function dedupeStatementTransactions(list, existingTransactions = []) {
  const seen = new Set()
  for (const tx of existingTransactions) {
    if (tx && tx.date && tx.amount && tx.type && tx.note) {
      seen.add(`${tx.type}|${tx.date}|${tx.amount}|${String(tx.note).toLowerCase().slice(0, 40)}`)
    }
  }
  const result = []
  let duplicates = 0
  for (const tx of list) {
    const key = `${tx.type}|${tx.date}|${tx.amount}|${String(tx.note || '').toLowerCase().slice(0, 40)}`
    if (seen.has(key)) {
      duplicates++
      continue
    }
    seen.add(key)
    result.push(tx)
  }
  return { result, duplicates }
}

export function normalizeStatementTransaction(tx, options = {}) {
  const dateOverride = options.dateOverride
  return {
    type: tx.type === 'income' ? 'income' : 'expense',
    amount: tx.amount,
    date: dateOverride || tx.date || toDateStr(),
    note: tx.note || '',
    category: options.category || guessCategory(tx.note, tx.type),
    paymentMethod: tx.paymentMethod,
    person: tx.person,
    source: tx.source || 'statement_import',
    merchant: options.merchant,
  }
}

/** Thrown-and-tagged by pdf.js when a statement is password protected. */
export function isPdfPasswordError(err) {
  return err?.name === 'PasswordException'
}

/**
 * Rebuilds the visual rows of a page. pdf.js returns loose text pieces with
 * coordinates; joining them blindly puts a whole page on one line, which made
 * every real statement look like a single entry.
 */
export function groupPdfItemsIntoLines(items) {
  const pieces = (items || [])
    .filter((it) => it && typeof it.str === 'string' && it.str.trim())
    .map((it) => ({ text: it.str, x: it.transform[4], y: it.transform[5], w: it.width || 0, h: Math.abs(it.height || it.transform[3]) || 8 }))
    .sort((a, b) => b.y - a.y || a.x - b.x)
  const lines = []
  for (const p of pieces) {
    const line = lines[lines.length - 1]
    if (line && Math.abs(line.y - p.y) <= Math.max(2, Math.min(line.h, p.h) * 0.4)) line.pieces.push(p)
    else lines.push({ y: p.y, h: p.h, pieces: [p] })
  }
  return lines.map(({ pieces: row }) => {
    row.sort((a, b) => a.x - b.x)
    let out = ''
    let end = null
    for (const p of row) {
      // Pieces that touch belong to one word or number ("1,2" + "50.00").
      if (end !== null && p.x - end > p.h * 0.15) out += p.x - end > p.h ? '  ' : ' '
      out += p.text
      end = p.x + p.w
    }
    return out.trim()
  })
}

/**
 * Extracts text from a PDF file using pdfjs-dist (async, browser-friendly).
 */
export async function extractPdfText(arrayBuffer, options = {}) {
  const { openPdf } = await import('./pdfLoader')
  const doc = await openPdf(arrayBuffer, options.password)
  const lines = []
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i)
      const content = await page.getTextContent()
      lines.push(...groupPdfItemsIntoLines(content.items))
    }
  } finally {
    await doc.loadingTask?.destroy?.()
  }
  return lines.join('\n')
}

/**
 * Smart PDF extraction: tries the embedded text layer first, then falls back
 * to full-page OCR for scanned (image-based) statements.
 * Returns { text, ocrUsed }. onProgress receives (progress, label).
 * Rejects with a PasswordException when the file needs a (different) password.
 */
export async function extractPdfSmart(arrayBuffer, onProgress, options = {}) {
  const { extractPdfWithOcrFallback } = await import('./pdfOcr')
  return extractPdfWithOcrFallback((buf) => extractPdfText(buf, options), arrayBuffer, onProgress, options)
}

/**
 * Drops entries the ledger already has. Each ledger entry can cancel only one
 * imported entry, so two real ₹10 teas on the same day are both kept.
 *  - same kind of source: same day, amount and text
 *  - other source (typed by hand, or SMS vs statement): same day and amount, or
 *    within 3 days when the text is close too
 */
export function dedupeStatementTransactionsSmart(list, existingTransactions = []) {
  const byAmount = new Map()
  const keyOf = (tx) => `${tx.type}|${Math.round(tx.amount * 100)}`
  for (const tx of existingTransactions || []) {
    if (!tx || typeof tx.amount !== 'number' || !tx.date) continue
    const key = keyOf(tx)
    if (!byAmount.has(key)) byAmount.set(key, [])
    byAmount.get(key).push(tx)
  }
  const sameText = (a, b) => normalizeNote(a.note) === normalizeNote(b.note)
  const tests = [
    (a, b) => a.date === b.date && sameText(a, b),
    (a, b) => a.source !== b.source && a.date === b.date,
    (a, b) => a.source !== b.source && dateDiffDays(a.date, b.date) <= 3
      && textSimilarity(normalizeNote(a.note), normalizeNote(b.note)) >= 0.85,
  ]
  const isDuplicate = new Set()
  for (const test of tests) {
    list.forEach((tx, i) => {
      if (isDuplicate.has(i)) return
      const pool = byAmount.get(keyOf(tx)) || []
      const hit = pool.findIndex((ex) => test(tx, ex))
      if (hit === -1) return
      pool.splice(hit, 1)
      isDuplicate.add(i)
    })
  }
  return { result: list.filter((_, i) => !isDuplicate.has(i)), duplicates: isDuplicate.size }
}
