import { safeStorage, STORAGE_KEYS } from './safeStorage'
import { generateId } from './helpers'
import { DEBT_TYPES, isOpenDebt } from './debts'
import { getGoalTransactionDelta } from './goals'
import { toDateStr } from './dates'

export const ACCOUNT_TYPES = {
  CASH: 'cash',
  BANK: 'bank',
  TRADING: 'trading',
}

export const NET_WORTH_HISTORY_KEY = STORAGE_KEYS.NET_WORTH_HISTORY

export function getAccounts() {
  return safeStorage.get(STORAGE_KEYS.NET_WORTH_ACCOUNTS, [])
}

export function saveAccounts(accounts) {
  safeStorage.set(STORAGE_KEYS.NET_WORTH_ACCOUNTS, accounts)
}

/**
 * Return an account's live ledger balance without changing the stored account
 * balance. The stored value remains the opening/adjustment balance for legacy
 * accounts, while linked transactions provide the ongoing movement.
 */
export function getAccountBalance(account, transactions = []) {
  if (!account) return 0
  const openingBalance = Number(account.balance) || 0
  const movement = (transactions || [])
    .filter((tx) => tx.accountId === account.id && (tx.type === 'income' || tx.type === 'expense'))
    .reduce((total, tx) => total + (tx.type === 'income' ? Number(tx.amount) || 0 : -(Number(tx.amount) || 0)), 0)
  return openingBalance + movement
}

export function getAccountBalances(accounts = [], transactions = []) {
  return (accounts || []).map((account) => ({
    ...account,
    calculatedBalance: getAccountBalance(account, transactions),
  }))
}

export function createAccount({ name, type, balance }) {
  const accounts = getAccounts()
  const account = {
    id: generateId(),
    name: name.trim(),
    type,
    balance: Math.abs(balance) || 0,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }
  accounts.push(account)
  saveAccounts(accounts)
  return account
}

export function updateAccount(id, updates) {
  const accounts = getAccounts().map((a) =>
    a.id === id ? { ...a, ...updates, updatedAt: Date.now() } : a
  )
  saveAccounts(accounts)
  return accounts.find((a) => a.id === id)
}

export function deleteAccount(id) {
  const accounts = getAccounts().filter((a) => a.id !== id)
  saveAccounts(accounts)
}

/** Loan principal still owed at the end of a day (today when no day is given). */
function emiOutstanding(emi, asOf) {
  const now = Math.max(0, emi.remainingAmount ?? emi.principalAmount ?? emi.totalAmount ?? 0)
  if (!asOf) return now
  if (emi.startDate && emi.startDate > asOf && toDateStr(emi.createdAt || 0) > asOf) return 0
  const paidLater = (emi.payments || [])
    .filter((p) => (p.date || p.paymentDate) > asOf)
    .reduce((s, p) => s + (p.principal || 0), 0)
  return now + paidLater
}

/**
 * The app's one net worth formula. Every screen and report uses it.
 *
 *   what you own  = cash and bank + trading money + goal savings + assets + money lent
 *   what you owe  = money borrowed + EMI loan balance
 *
 * Cash and bank is the total of the user's cash/bank accounts. Without any such
 * account it is all income minus all expenses.
 */
export function calculateNetWorth(transactions, debts, accounts, emis = [], wealthAssets = [], asOf = null) {
  const txs = (transactions || []).filter((t) => !asOf || t.date <= asOf)
  const accountByType = { cash: 0, bank: 0, trading: 0 }
  ;(accounts || []).forEach((a) => {
    const type = a.type === 'trading' ? 'trading' : a.type === 'cash' || a.type === 'wallet' ? 'cash' : 'bank'
    accountByType[type] += getAccountBalance(a, txs)
  })

  const cashAccountIds = new Set((accounts || []).filter((a) => a.type !== 'trading').map((a) => a.id))
  const useLedger = cashAccountIds.size === 0
  const sum = (list) => list.reduce((s, t) => s + (Number(t.amount) || 0), 0)
  const cashAndBank = useLedger
    ? sum(txs.filter((t) => t.type === 'income')) - sum(txs.filter((t) => t.type === 'expense'))
    : accountByType.cash + accountByType.bank

  // Money moved to trading or into a goal is recorded as an expense, but it is
  // still the user's. Add it back wherever it was taken out of cash above.
  const leftCash = txs.filter((t) => useLedger || cashAccountIds.has(t.accountId))
  const goalSavings = leftCash.reduce((s, t) => s + getGoalTransactionDelta(t), 0)
  let tradingCapital = accountByType.trading
  if (!(accounts || []).some((a) => a.type === 'trading')) {
    tradingCapital = sum(leftCash.filter((t) => t.category === 'trading_deposit' && t.type === 'expense'))
      - sum(leftCash.filter((t) => t.category === 'trading_withdrawal' && t.type === 'income'))
    // Taking out more than was put in is profit already counted in cash, not a debt.
    tradingCapital = Math.max(0, tradingCapital)
  }

  const open = (type) => (debts || [])
    .filter((d) => d.type === type && isOpenDebt(d))
    .reduce((s, d) => s + (d.currentBalance ?? d.remainingAmount ?? 0), 0)
  const debtsGiven = open(DEBT_TYPES.LENT)
  const debtsTaken = open(DEBT_TYPES.BORROWED)
  const emiLoans = (emis || []).reduce((s, e) => s + emiOutstanding(e, asOf), 0)
  const investments = (wealthAssets || []).reduce((s, a) => s + (a.currentValue || 0), 0)

  const totalAssets = Math.max(0, cashAndBank) + Math.max(0, tradingCapital) + Math.max(0, goalSavings) + investments + debtsGiven
  const totalLiabilities = Math.max(0, -cashAndBank) + Math.max(0, -tradingCapital) + Math.max(0, -goalSavings) + debtsTaken + emiLoans
  const side = (v) => (v >= 0 ? 'asset' : 'liability')

  return {
    cashAndBank,
    tradingCapital,
    goalSavings,
    investments,
    debtsGiven,
    debtsTaken,
    emiLoans,
    totalAssets,
    totalLiabilities,
    netWorth: totalAssets - totalLiabilities,
    breakdown: [
      { id: 'cash_bank', label: 'Cash & Bank', value: cashAndBank, type: side(cashAndBank), color: '#39ff14' },
      { id: 'trading', label: 'Trading Capital', value: tradingCapital, type: side(tradingCapital), color: '#3b82f6' },
      { id: 'goal_savings', label: 'Goal Savings', value: goalSavings, type: side(goalSavings), color: '#22c55e' },
      { id: 'investments', label: 'Investments & Assets', value: investments, type: 'asset', color: '#f59e0b' },
      { id: 'lent', label: 'Debts Owed to You', value: debtsGiven, type: 'asset', color: '#a855f7' },
      { id: 'borrowed', label: 'Your Debts', value: debtsTaken, type: 'liability', color: '#ef4444' },
      { id: 'emi_loans', label: 'EMI Loans', value: emiLoans, type: 'liability', color: '#f97316' },
    ],
  }
}

export function getNetWorthHistory(transactions, debts, accounts, months = 6, emis = [], wealthAssets = []) {
  const now = new Date()
  const history = []
  for (let i = months - 1; i >= 0; i--) {
    const monthDate = new Date(now.getFullYear(), now.getMonth() - i, 1)
    const asOf = i === 0 ? null : toDateStr(new Date(now.getFullYear(), now.getMonth() - i + 1, 0))
    const nw = calculateNetWorth(transactions, debts, accounts, emis, wealthAssets, asOf)
    history.push({
      month: monthDate.toLocaleString('default', { month: 'short' }),
      netWorth: nw.netWorth,
      assets: nw.totalAssets,
      liabilities: nw.totalLiabilities,
    })
  }
  return history
}

export function getMonthlyGrowth(netWorthHistory) {
  if (netWorthHistory.length < 2) return 0
  const current = netWorthHistory[netWorthHistory.length - 1].netWorth
  const previous = netWorthHistory[netWorthHistory.length - 2].netWorth
  if (previous === 0) return current > 0 ? 100 : 0
  return ((current - previous) / Math.abs(previous)) * 100
}

// ── Real Net Worth History with automatic snapshots ──────────────

export function getStoredNetWorthHistory() {
  return safeStorage.get(NET_WORTH_HISTORY_KEY, [])
}

export function saveNetWorthSnapshot(transactions, debts, accounts, emis = [], wealthAssets = []) {
  const history = getStoredNetWorthHistory()
  const now = new Date()
  const today = toDateStr(now)

  const existing = history.find((h) => h.date === today)
  if (existing) return history

  const nw = calculateNetWorth(transactions, debts, accounts, emis, wealthAssets)
  const entry = {
    date: today,
    assets: nw.totalAssets,
    liabilities: nw.totalLiabilities,
    netWorth: nw.netWorth,
    cashAndBank: nw.cashAndBank,
    tradingCapital: nw.tradingCapital,
    debtsGiven: nw.debtsGiven,
    debtsTaken: nw.debtsTaken,
    createdAt: Date.now(),
  }
  history.push(entry)

  const maxEntries = 400
  if (history.length > maxEntries) {
    history.splice(0, history.length - maxEntries)
  }

  safeStorage.set(NET_WORTH_HISTORY_KEY, history)
  return history
}

export function getNetWorthTrend(history, period) {
  if (history.length === 0) return []

  const sorted = [...history].sort((a, b) => a.date.localeCompare(b.date))
  const now = new Date()

  let cutoff
  switch (period) {
    case '7d':
      cutoff = new Date(now.getTime() - 7 * 86400000)
      break
    case '30d':
      cutoff = new Date(now.getTime() - 30 * 86400000)
      break
    case '6m':
      cutoff = new Date(now.getFullYear(), now.getMonth() - 6, 1)
      break
    case '1y':
      cutoff = new Date(now.getFullYear() - 1, now.getMonth(), 1)
      break
    default:
      cutoff = new Date(0)
  }

  return sorted.filter((h) => new Date(h.date) >= cutoff)
}
