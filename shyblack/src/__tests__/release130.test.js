import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import i18n from 'i18next'
import { trLabel, localTips } from '../i18n'
import messages from '../i18n/messages.json'
import { parseCapturedAlert, collectAutoEntries } from '../utils/autoEntry'
import { buildXlsx } from '../utils/xlsx'
import { migrateLegacyBudgets, getBudgetsV2, mergeCategoryLimits, toCategoryLimits } from '../utils/budgetUtils'
import { getEmis } from '../utils/emi'
import { calculateNetWorth } from '../utils/networth'
import { safeStorage, STORAGE_KEYS } from '../utils/safeStorage'

const store = {}
globalThis.localStorage = {
  getItem: (k) => store[k] ?? null,
  setItem: (k, v) => { store[k] = String(v) },
  removeItem: (k) => { delete store[k] },
  clear: () => { Object.keys(store).forEach((k) => delete store[k]) },
  get length() { return Object.keys(store).length },
  key: (i) => Object.keys(store)[i] ?? null,
}

const at = new Date('2026-12-25T10:00:00+05:30').getTime()
const alert = (id, pkg, title, text, extra = {}) => ({ id, pkg, title, text, time: at, ...extra })
const GPAY = 'com.google.android.apps.nbu.paisa.user'

describe('payment alerts become entries', () => {
  it('reads money in and money out', () => {
    expect(parseCapturedAlert(alert('1', GPAY, 'Ravi Kumar paid you ₹450.00', 'Paid via UPI'))).toMatchObject({ type: 'income', amount: 450, note: 'Ravi Kumar', paymentMethod: 'gpay', date: '2026-12-25' })
    expect(parseCapturedAlert(alert('2', 'com.phonepe.app', 'Payment successful', 'You have paid ₹1,250 to Sri Murugan Stores'))).toMatchObject({ type: 'expense', amount: 1250, note: 'Sri Murugan Stores', paymentMethod: 'phonepe' })
  })

  it.each([
    ['Ravi requested ₹500', 'Tap to pay'],
    ['You won ₹50 cashback', 'Scratch card'],
    ['Payment failed', 'Your payment of ₹200 to Raj failed'],
    ['Bill reminder', 'Your electricity bill of ₹900 is due'],
    ['Pay ₹100 and get up to ₹500', 'Offer'],
  ])('ignores "%s"', (title, text) => {
    expect(parseCapturedAlert(alert('3', GPAY, title, text))).toBeNull()
  })

  it('joins the app alert and the bank SMS of one payment, keeps two real payments', () => {
    const app = alert('a', GPAY, '', 'You paid ₹300 to Tea Shop')
    const sms = alert('b', 'com.google.android.apps.messaging', 'VM-SBIUPI', 'Dear UPI user A/C X1234 debited by 300.0 on date 25Dec26 trf to TEA SHOP Refno 636012345678. -SBI', { sms: true, time: at + 5000 })
    expect(collectAutoEntries([app, sms])).toHaveLength(1)
    const again = { ...app, id: 'c', time: at + 60000 }
    expect(collectAutoEntries([app, again])).toHaveLength(2)
  })

  it('does not add the same alert again', () => {
    const app = alert('a', GPAY, '', 'You paid ₹300 to Tea Shop')
    const first = collectAutoEntries([app])
    expect(collectAutoEntries([app], first)).toHaveLength(0)
  })
})

describe('Excel export', () => {
  it('is a real zip based workbook', async () => {
    const blob = buildXlsx([{ name: 'Entries', headers: ['Note', 'Amount'], rows: [['டீ & <bun>', 45.5], ['=1+1', 10]] }])
    const bytes = new Uint8Array(await new Response(blob).arrayBuffer())
    expect([...bytes.slice(0, 4)]).toEqual([0x50, 0x4b, 3, 4])
    const text = new TextDecoder().decode(bytes)
    expect(text).toContain('xl/workbook.xml')
    expect(text).toContain('டீ &amp; &lt;bun&gt;')
    expect(text).toContain('45.5')
  })
})

describe('one budget list', () => {
  beforeEach(() => localStorage.clear())

  it('moves the old limits over once', () => {
    safeStorage.set(STORAGE_KEYS.BUDGETS, { food: { limit: 6500, spent: 0 }, fuel: { limit: 3000, spent: 0 } })
    migrateLegacyBudgets([])
    expect(getBudgetsV2().map((b) => [b.category, b.amount]).sort()).toEqual([['food', 6500], ['fuel', 3000]])
    migrateLegacyBudgets([])
    expect(getBudgetsV2()).toHaveLength(2)
  })

  it('skips sample limits nobody changed', () => {
    safeStorage.set(STORAGE_KEYS.BUDGETS_V2, [])
    safeStorage.set(STORAGE_KEYS.BUDGETS, { food: { limit: 5000 }, fuel: { limit: 3000 } })
    migrateLegacyBudgets([])
    expect(getBudgetsV2()).toHaveLength(0)
  })

  it('keeps an existing budget over an old limit', () => {
    const list = mergeCategoryLimits([{ id: 'x', category: 'food', amount: 900, active: true, period: 'monthly' }], { food: { limit: 5 } })
    expect(toCategoryLimits(list).food.limit).toBe(900)
  })
})

describe('EMI names', () => {
  it('older records still show their amount in statements and exports', () => {
    safeStorage.set(STORAGE_KEYS.EMIS, [{ id: 'e', loanName: 'Bike', emiAmount: 5000, principalAmount: 100000, tenureMonths: 24, lenderName: 'HDFC' }])
    expect(getEmis()[0]).toMatchObject({ name: 'Bike', amount: 5000, totalAmount: 100000, totalMonths: 24, lender: 'HDFC' })
  })
})

describe('EMIs are stored once', () => {
  it('a restored backup wins over the old second copy', () => {
    safeStorage.set(STORAGE_KEYS.EMI_TRACKER, [{ id: 'stale', loanName: 'Old', emiAmount: 1 }])
    safeStorage.set(STORAGE_KEYS.EMIS, [{ id: 'restored', loanName: 'Bike', emiAmount: 5000 }])
    expect(getEmis().map((e) => e.id)).toEqual(['restored'])
    expect(safeStorage.get(STORAGE_KEYS.EMI_TRACKER, null)).toBeNull()
  })
})

describe('net worth', () => {
  it('adds what you own and are owed, takes away what you owe', () => {
    const tx = [{ id: '1', type: 'income', amount: 10000, category: 'salary', date: '2026-12-01' }, { id: '2', type: 'expense', amount: 4000, category: 'food', date: '2026-12-02' }]
    const debts = [
      { id: 'a', type: 'lent', currentBalance: 2000, originalAmount: 2000, status: 'active' },
      { id: 'b', type: 'borrowed', currentBalance: 500, originalAmount: 500, status: 'active' },
    ]
    const emis = [{ id: 'e', status: 'active', remainingAmount: 3000 }]
    const { netWorth } = calculateNetWorth(tx, debts, [], emis, [])
    expect(netWorth).toBe(6000 + 2000 - 500 - 3000)
  })
})

describe('messages the app writes', () => {
  afterEach(() => i18n.changeLanguage('en'))

  it('translates numbers and category names inside a message', async () => {
    await i18n.changeLanguage('ta')
    expect(trLabel('Food spending grew 12% this month.')).toMatch(/^இந்த மாதம் உணவு.* செலவு 12% கூடியது\.$/)
    expect(trLabel('Earned ₹500 · Spent ₹200')).toBe('வரவு ₹500 · செலவு ₹200')
    expect(trLabel('Ravi tea shop')).toBe('Ravi tea shop')
    expect(localTips().length).toBeGreaterThan(28)
    await i18n.changeLanguage('en')
    expect(trLabel('Food spending grew 12% this month.')).toBe('Food spending grew 12% this month.')
  })

  it('localises dates and amounts in any currency', async () => {
    await i18n.changeLanguage('hi')
    expect(trLabel('Dec 2026')).toBe('दिस॰ 2026')
    expect(trLabel('$500 more than last month')).toBe('पिछले महीने से $500 ज़्यादा')
    expect(trLabel('search.tabAll')).toBe(i18n.t('search.tabAll'))
  })

  it('has every language and only known blanks', () => {
    for (const [en, out] of Object.entries(messages)) {
      const blanks = en.split('{}').length - 1
      expect(out, en).toHaveLength(4)
      for (const text of out) {
        expect(text.trim(), en).not.toBe('')
        for (const [, i] of text.matchAll(/\{(\d)\}/g)) expect(Number(i), en).toBeLessThan(blanks)
      }
    }
  })
})
