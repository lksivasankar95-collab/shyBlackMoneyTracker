import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const store = {}
let storage, lock, wallets
beforeEach(async () => {
  Object.keys(store).forEach((k) => delete store[k])
  globalThis.localStorage = {
    getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v }, removeItem: (k) => { delete store[k] },
    key: (i) => Object.keys(store)[i] ?? null, get length() { return Object.keys(store).length },
  }
  vi.resetModules()
  storage = await import('../utils/safeStorage')
  lock = await import('../utils/readOnly')
  wallets = await import('../utils/wallets')
})
afterEach(() => lock.setReadOnly(false))

describe('after the plan ends', () => {
  it('entries can be read but not changed, and settings still work', () => {
    const { safeStorage, STORAGE_KEYS } = storage
    const old = [{ id: 'a', type: 'expense', amount: 5 }]
    safeStorage.set(STORAGE_KEYS.TRANSACTIONS, old)
    lock.setReadOnly(true)
    expect(safeStorage.set(STORAGE_KEYS.TRANSACTIONS, [])).toBe(false)
    expect(safeStorage.set(STORAGE_KEYS.BILLS, [{ id: 'b' }])).toBe(false)
    expect(safeStorage.get(STORAGE_KEYS.TRANSACTIONS)).toEqual(old)
    expect(safeStorage.set(STORAGE_KEYS.SETTINGS, { privacyMode: true })).toBe(true)
    lock.setReadOnly(false)
    expect(safeStorage.set(STORAGE_KEYS.TRANSACTIONS, [])).toBe(true)
  })

  it('every storage key it protects exists', async () => {
    const { STORAGE_KEYS, safeStorage } = storage
    lock.setReadOnly(true)
    for (const name of ['TRANSACTIONS', 'DEBTS', 'EMIS', 'GOALS', 'BUDGETS_V2', 'TRANSFERS', 'INVESTMENTS', 'CAPITAL_GAINS', 'SPLITS', 'RULES', 'WALLETS']) {
      expect(safeStorage.set(STORAGE_KEYS[name], [])).toBe(false)
    }
  })

  it('a blocked action does nothing and opens the plans page', () => {
    const add = vi.fn(() => 'done')
    const open = vi.fn()
    const stop = lock.onBlocked(open)
    const { addDebt } = lock.guardActions({ addDebt: add, count: 3 })
    expect(addDebt(1)).toBe('done')
    lock.setReadOnly(true)
    expect(addDebt(2)).toBeUndefined()
    expect(add).toHaveBeenCalledTimes(1)
    expect(open).toHaveBeenCalledTimes(1)
    stop()
  })

  it('switching wallets loses nothing', () => {
    const { safeStorage, STORAGE_KEYS } = storage
    const first = wallets.getActiveWallet()
    safeStorage.set(STORAGE_KEYS.TRANSACTIONS, [{ id: 'one' }])
    const second = wallets.createWallet('Shop')
    safeStorage.set(STORAGE_KEYS.TRANSACTIONS, [{ id: 'two' }])
    lock.setReadOnly(true)
    expect(wallets.createWallet('New')).toBeNull()
    expect(wallets.deleteWallet(first.id).success).toBe(false)
    expect(safeStorage.get(STORAGE_KEYS.TRANSACTIONS)).toEqual([{ id: 'two' }])
    expect(wallets.switchWallet(first.id).success).toBe(true)
    expect(safeStorage.get(STORAGE_KEYS.TRANSACTIONS)).toEqual([{ id: 'one' }])
    wallets.switchWallet(second.id)
    expect(safeStorage.get(STORAGE_KEYS.TRANSACTIONS)).toEqual([{ id: 'two' }])
    expect(lock.isReadOnly()).toBe(true)
  })

  it('a backup can still be restored', async () => {
    const { restoreSelectedModules } = await import('../utils/backup')
    const { safeStorage, STORAGE_KEYS } = storage
    lock.setReadOnly(true)
    const result = restoreSelectedModules({ transactions: [{ id: 'old' }] }, ['transactions'])
    expect(result.failed).toEqual([])
    expect(safeStorage.get(STORAGE_KEYS.TRANSACTIONS)).toEqual([{ id: 'old' }])
  })
})
