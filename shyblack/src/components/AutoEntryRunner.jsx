import { useCallback, useEffect, useRef } from 'react'
import { useFinance } from '../hooks/useFinance'
import { useToast } from './Toast'
import { useTranslation } from '../i18n'
import { AutoEntry, collectAutoEntries, isAutoEntrySupported, stampOf } from '../utils/autoEntry'
import { isReadOnly } from '../utils/readOnly'
import { safeStorage, STORAGE_KEYS } from '../utils/safeStorage'

/** Adds entries from captured payment alerts: on start, on return, and live. */
export default function AutoEntryRunner() {
  const { transactions, addTransactionsBulk } = useFinance()
  const { addToast } = useToast()
  const { t } = useTranslation()
  const latest = useRef({})
  latest.current = { transactions, addTransactionsBulk, addToast, t }
  const running = useRef(false)

  const sync = useCallback(async () => {
    // While locked the alerts stay queued on the phone and are added after paying.
    if (running.current || isReadOnly()) return
    running.current = true
    try {
      const { items } = await AutoEntry.getPending()
      if (!items?.length) return
      const { transactions: txs, addTransactionsBulk: add, addToast: toast, t: tr } = latest.current
      const entries = collectAutoEntries(items, txs)
      if (entries.length > 0) {
        add(entries)
        toast(tr('auto_entry.added', { count: entries.length }), 'success', 4000)
        // Entries are written to storage a moment later. Clear the captured alerts
        // only once they are really saved, so a crash in between loses nothing.
        await new Promise((resolve) => setTimeout(resolve, 900))
        const saved = new Set((safeStorage.get(STORAGE_KEYS.TRANSACTIONS, []) || []).map((x) => x.autoId))
        if (!entries.every((e) => saved.has(e.autoId))) return
      }
      await AutoEntry.acknowledge({ stamps: items.map(stampOf) })
    } catch { /* plugin missing or storage busy: tried again next time */ } finally {
      running.current = false
    }
  }, [])

  useEffect(() => {
    if (!isAutoEntrySupported()) return undefined
    const first = setTimeout(sync, 2500)
    const onVisible = () => { if (!document.hidden) sync() }
    document.addEventListener('visibilitychange', onVisible)
    let handle = null
    let gone = false
    Promise.resolve(AutoEntry.addListener('paymentCaptured', () => setTimeout(sync, 400))).then((h) => {
      if (gone) h.remove()
      else handle = h
    }).catch(() => {})
    return () => {
      gone = true
      clearTimeout(first)
      document.removeEventListener('visibilitychange', onVisible)
      handle?.remove()
    }
  }, [sync])

  return null
}
