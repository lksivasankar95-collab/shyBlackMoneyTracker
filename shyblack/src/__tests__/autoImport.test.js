import { describe, it, expect, beforeEach } from 'vitest'

const store = {}
global.localStorage = {
  getItem: (k) => store[k] ?? null,
  setItem: (k, v) => { store[k] = v },
  removeItem: (k) => { delete store[k] },
  get length() { return Object.keys(store).length },
  key: (i) => Object.keys(store)[i] ?? null,
}

const S = await import('../utils/statementImport')
const { guessCategory } = await import('../utils/categorize')
const { convertCsvToTransactions } = await import('../utils/csvImport')
const R = await import('../utils/recurring')
const I = await import('../utils/incomeReport')
const { toDateStr } = await import('../utils/dates')
const { splitEmiPayment, getOutstandingPrincipal } = await import('../utils/emi')
const { getNextUnpaidDueDate, getOverdueBills } = await import('../utils/bills')
const { pdfSafe } = await import('../utils/pdfText')
const { createRule } = await import('../utils/rules')
const { findRecoverySnapshot, saveSnapshot } = await import('../utils/snapshotRecovery')
const { mergeArchiveBack } = await import('../utils/archiveEngine')
const { safeStorage } = await import('../utils/safeStorage')

const brief = (list) => list.map((t) => [t.type[0], t.amount, t.date])

beforeEach(() => { Object.keys(store).forEach((k) => delete store[k]); safeStorage.invalidateCache() })

describe('bank statements', () => {
  it('uses the running balance, whatever the wording says', () => {
    const list = S.parseBankStatementText([
      'Opening Balance 10,000.00',
      '01/12/26 UPI-CREDIT CARD SHOP-99 500.00 9,500.00',
      '02/12/26 RAVI KUMAR 1,200.00 10,700.00',
      '03/12/26 MEENA 700.00 10,000.00',
    ].join('\n'))
    expect(brief(list)).toEqual([['e', 500, '2026-12-01'], ['i', 1200, '2026-12-02'], ['e', 700, '2026-12-03']])
    expect(list.some((t) => t.uncertain)).toBe(false)
  })

  it('handles newest-first statements', () => {
    const list = S.parseBankStatementText([
      '03-Dec-2026 MEENA 700.00 10,000.00',
      '02-Dec-2026 RAVI 1,200.00 10,700.00',
      '01-Dec-2026 OLD SHOP 500.00 9,500.00',
    ].join('\n'))
    expect(brief(list).slice(0, 2)).toEqual([['e', 700, '2026-12-03'], ['i', 1200, '2026-12-02']])
    expect(list[2].uncertain).toBe(true)
  })

  it('joins wrapped narration, drops the value date, ignores totals', () => {
    const list = S.parseBankStatementText([
      'Date Narration Withdrawal Deposit Balance',
      '01/12/2026 01/12/2026 UPI/DR/433112/SARAVANA 250.00 0.00 750.00',
      'STORES CHENNAI',
      'Total 250.00 0.00',
      'Closing Balance 750.00',
    ].join('\n'))
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ type: 'expense', amount: 250 })
    expect(list[0].note).toContain('STORES CHENNAI')
  })

  it('reads UPI app statements without decimals', () => {
    const list = S.parseBankStatementText([
      'Dec 24, 2026 Paid to RAVI STORES DEBIT ₹250',
      '09:15 am Transaction ID T2612240915',
      'Dec 23, 2026 Received from MEENA CREDIT ₹1,500',
    ].join('\n'))
    expect(brief(list)).toEqual([['e', 250, '2026-12-24'], ['i', 1500, '2026-12-23']])
  })

  it('rejects impossible dates', () => {
    expect(S.findDate('45/13/2026')).toBeNull()
    expect(S.findDate('31/02/2026')).toBeNull()
  })

  it('rebuilds rows from loose PDF pieces', () => {
    const at = (str, x, y, w = str.length * 5) => ({ str, width: w, height: 10, transform: [10, 0, 0, 10, x, y] })
    expect(S.groupPdfItemsIntoLines([
      at('750.00', 400, 700), at('01/12/2026', 10, 700.5), at('ZOMATO', 100, 700), at('02/12/2026', 10, 680), at('SALARY', 100, 680),
    ])).toEqual(['01/12/2026  ZOMATO  750.00', '02/12/2026  SALARY'])
  })
})

describe('bank SMS', () => {
  const one = S.parseSingleUpiMessage
  it('reads the account holder side of the message', () => {
    expect(one('ICICI Bank Acct XX123 debited for Rs 250.00 on 24-Dec-26; ZOMATO credited. UPI:4321.')).toMatchObject({ type: 'expense', amount: 250, date: '2026-12-24', note: 'ZOMATO' })
    expect(one('Payment of Rs 500 received in your HDFC Bank a/c from RAVI KUMAR on 24-12-26')).toMatchObject({ type: 'income', amount: 500, note: 'RAVI KUMAR' })
  })
  it('reads card, ATM and NEFT alerts too', () => {
    expect(one('Rs.899.00 spent on your SBI Credit Card ending 1234 at AMAZON on 24/12/26.')).toMatchObject({ type: 'expense', note: 'AMAZON', paymentMethod: 'card' })
    expect(one('Rs 2000 withdrawn at SBI ATM from A/c X123 on 24/12/26')).toMatchObject({ type: 'expense', note: 'ATM cash withdrawal' })
    expect(one('INR 25,000.00 credited to A/c XX12 on 01-12-26 by NEFT')).toMatchObject({ type: 'income', amount: 25000 })
  })
  it('ignores OTPs, reminders, requests and failures', () => {
    for (const m of [
      '123456 is the OTP for Rs 500 at AMAZON on your HDFC Bank card.',
      'Rs 199 will be debited from your a/c on 25-12-26 for NETFLIX',
      'RAVI has requested Rs 300 on UPI',
      'Your UPI payment of Rs 400 failed. Bank a/c not debited',
      'Your credit card bill of Rs 4000 is due on 28-12-26',
    ]) expect(one(m)).toBeNull()
  })
  it('reads backup XML in any attribute order and skips sent messages', () => {
    const at = new Date(2026, 11, 24, 2, 0).getTime()
    const list = S.parseSmsBackupXml(`<smses>
      <sms address="AD-SBI" date="${at}" type="1" subject="null" body="Rs 50 debited from A/c X1 to A &amp; B STORES via UPI" />
      <sms body="Rs 60 credited to A/c X1 via UPI" type="1" date="${at}" />
      <sms date="${at}" type="2" body="I paid Rs 70 by upi" /></smses>`)
    expect(brief(list)).toEqual([['e', 50, '2026-12-24'], ['i', 60, '2026-12-24']])
    expect(list[0].note).toBe('A & B STORES')
  })
})

describe('duplicates', () => {
  const tea = { type: 'expense', amount: 10, date: '2026-12-24', note: 'TEA SHOP', source: 'bank_statement' }
  it('keeps two real identical payments but not a re-import', () => {
    expect(S.dedupeStatementTransactionsSmart([tea, { ...tea }], []).result).toHaveLength(2)
    expect(S.dedupeStatementTransactionsSmart([tea, { ...tea }], [tea]).result).toHaveLength(1)
    expect(S.dedupeStatementTransactionsSmart([tea, { ...tea }], [tea, { ...tea }]).result).toHaveLength(0)
  })
  it('keeps the same shop on the next day', () => {
    expect(S.dedupeStatementTransactionsSmart([{ ...tea, date: '2026-12-25' }], [tea]).result).toHaveLength(1)
  })
  it('matches an entry typed in by hand', () => {
    expect(S.dedupeStatementTransactionsSmart([tea], [{ ...tea, note: 'chai', source: undefined }]).duplicates).toBe(1)
  })
})

describe('CSV from banks', () => {
  it('finds the table under the account details and signs single amounts', () => {
    const hdfc = 'HDFC BANK\nName,RAVI\n\nDate,Narration,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance\n01/12/26,UPI-SWIGGY,01/12/26,250.00,,750.00\n02/12/26,SALARY DEC,02/12/26,,"25,000.00","25,750.00"'
    expect(convertCsvToTransactions(hdfc).candidates.map((c) => [c.type, c.amount, c.category])).toEqual([['expense', 250, 'food'], ['income', 25000, 'salary']])
    expect(convertCsvToTransactions('date,note,amount\n2026-12-01,Shop,-99').candidates[0]).toMatchObject({ type: 'expense', amount: 99 })
    expect(convertCsvToTransactions('date,note,dr/cr,amount\n2026-12-01,X,CR,99\n2026-12-01,Y,DR,98').candidates.map((c) => c.type)).toEqual(['income', 'expense'])
  })
})

describe('categories and income report', () => {
  it('guesses categories', () => {
    expect(guessCategory('UPI/ZOMATO', 'expense')).toBe('food')
    expect(guessCategory('INDIAN OIL PETROL', 'expense')).toBe('fuel')
    expect(guessCategory('NEFT SALARY DEC', 'income')).toBe('salary')
    expect(guessCategory('ZOMATO REFUND', 'income')).toBe('other_income')
    expect(guessCategory('SOMEONE', 'expense')).toBe('other_expense')
  })
  it('averages over every month and leaves refunds out by default', () => {
    const months = I.lastFullMonths(3, new Date(2026, 11, 25))
    expect(months).toEqual(['2026-09', '2026-10', '2026-11'])
    const tx = (date, amount, note, source = 'bank_statement') => ({ type: 'income', date, amount, note, source })
    const src = I.getIncomeSources([
      tx('2026-10-05', 6000, 'UPI/CR/412345/ANI TECH/HDFC'), tx('2026-11-05', 6000, 'UPI/CR/998877/ANI TECH/HDFC'),
      tx('2026-11-06', 500, 'AMAZON REFUND'), tx('2026-12-06', 9999, 'CURRENT MONTH'), tx('2026-11-07', 300, 'Tip', undefined),
    ], months)
    expect(src.map((s) => [s.label, s.total, s.suggested])).toEqual([['ANI TECH', 12000, true], ['AMAZON REFUND', 500, false], ['Tip', 300, true]])
    const report = I.buildIncomeReport(src.filter((s) => s.suggested), months)
    expect(report).toMatchObject({ total: 12300, average: 4100 })
  })
  it('never prints a rupee sign the PDF font cannot draw', () => {
    expect(pdfSafe('₹1,250')).toBe('Rs. 1,250')
  })
})

describe('audit regressions', () => {
  it('keeps calendar days in local time', () => {
    expect(toDateStr(new Date(2026, 11, 1))).toBe('2026-12-01')
    expect(toDateStr(new Date(2026, 11, 25, 0, 30))).toBe('2026-12-25')
  })
  it('catches up missed recurring entries once, on their own dates', () => {
    const item = { id: 'r1', type: 'expense', amount: 500, category: 'bills', frequency: 'monthly', startDate: '2026-10-31', nextDate: '2026-10-31', active: true }
    let n = 0
    const run = R.runDueRecurring([item], [], () => `t${n++}`, '2026-12-31')
    expect(run.created.map((t) => t.date)).toEqual(['2026-12-31', '2026-11-30', '2026-10-31'])
    expect(run.recurring[0].nextDate).toBe('2027-01-31')
    expect(R.runDueRecurring(run.recurring, run.created, () => 'x', '2026-12-31').created).toHaveLength(0)
    expect(R.runDueRecurring([{ ...item, paused: true }], [], () => 'x', '2026-12-31').created).toHaveLength(0)
  })
  it('splits EMI into interest and principal', () => {
    const emi = { principalAmount: 100000, remainingAmount: 100000, interestRate: 12, frequency: 'monthly' }
    expect(splitEmiPayment(emi, 5000)).toEqual({ interest: 1000, principal: 4000 })
    expect(getOutstandingPrincipal({ ...emi, totalPaid: 5000, payments: [{ principal: 4000, amount: 5000 }] })).toBe(96000)
  })
  it('tracks the open cycle of a recurring bill', () => {
    const bill = { dueDate: '2020-01-31', recurring: true, active: true, paidDates: ['2020-01-31'] }
    expect(getNextUnpaidDueDate(bill)).toBe('2020-02-29')
    expect(getOverdueBills([bill])).toHaveLength(1)
    expect(getNextUnpaidDueDate({ ...bill, recurring: false })).toBeNull()
  })
  it('keeps the rule scope the user picked', () => {
    expect(createRule({ match: 'x', category: 'food', scope: 'merchant' }).scope).toBe('merchant')
  })
  it('does not fill a new wallet with another wallet\'s entries', () => {
    safeStorage.set('shyblack_onboarding', { hasCompletedOnboarding: true })
    safeStorage.set('shyblack_wallets', [{ id: 'a' }, { id: 'b' }])
    safeStorage.set('shyblack_active_wallet', 'a')
    saveSnapshot([{ id: '1', type: 'expense', amount: 5, date: '2026-12-01' }])
    expect(findRecoverySnapshot([])).not.toBeNull()
    safeStorage.set('shyblack_active_wallet', 'b')
    expect(findRecoverySnapshot([])).toBeNull()
  })
  it('brings auto-archived entries back into the balance', () => {
    safeStorage.set('shyblack_archive', { transactions: [{ id: 'old', type: 'income', amount: 9, date: '2020-01-01' }] })
    expect(mergeArchiveBack([{ id: 'new' }]).map((t) => t.id)).toEqual(['new', 'old'])
    expect(safeStorage.get('shyblack_archive').transactions).toHaveLength(0)
  })
})
