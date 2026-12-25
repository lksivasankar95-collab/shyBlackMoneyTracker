import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { ACCOUNTS_ON } from '../config/account'
import * as account from '../utils/account'

const AccountContext = createContext({ on: false, state: 'off' })
// eslint-disable-next-line react-refresh/only-export-components
export const useAccount = () => useContext(AccountContext)

const RECHECK_MS = 6 * 60 * 60 * 1000
const POLL_MS = 4000
const POLL_FOR_MS = 3 * 60 * 1000

export function AccountProvider({ children }) {
  const [session, setSession] = useState(() => (ACCOUNTS_ON ? account.getSession() : null))
  const [access, setAccess] = useState(() => (ACCOUNTS_ON ? account.getCachedAccess() : null))
  const [error, setError] = useState('')
  const [, tick] = useState(0)
  const paying = useRef(null) // the paid-until time before checkout opened

  const refresh = useCallback(async (options) => {
    if (!ACCOUNTS_ON || !account.getSession()) return null
    try {
      const next = await account.fetchAccess(options)
      setAccess(next)
      setError('')
      return next
    } catch (err) {
      if (err.code === 'signed_out') {
        account.forgetSession()
        setSession(null)
        setAccess(null)
      }
      setError(err.code || 'server')
      return null
    }
  }, [])

  // On start, and after a sign-in, ask the server where this email stands.
  useEffect(() => { if (session) refresh() }, [session, refresh])

  useEffect(() => {
    if (!ACCOUNTS_ON) return undefined
    const onVisible = () => {
      if (document.hidden) return
      tick((n) => n + 1)
      const cached = account.getCachedAccess()
      if (paying.current) refresh({ sync: true })
      else if (!cached || account.currentState(cached) === 'expired' || Date.now() - cached.checkedAt > RECHECK_MS) refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onVisible)
    // Ends the free days on time even when the app stays open.
    const minute = setInterval(() => tick((n) => n + 1), 60000)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onVisible)
      clearInterval(minute)
    }
  }, [refresh])

  const pollTimer = useRef(null)
  useEffect(() => () => clearInterval(pollTimer.current), [])
  const [waiting, setWaiting] = useState(false)

  const checkPayment = useCallback(async () => {
    const next = await refresh({ sync: true })
    const done = !!next && next.state === 'paid' && (!paying.current || next.until > paying.current.until + 86400000)
    if (done) {
      paying.current = null
      clearInterval(pollTimer.current)
      setWaiting(false)
    }
    return done
  }, [refresh])

  const startPayment = useCallback(async (plan) => {
    const url = await account.createCheckout(plan)
    paying.current = { until: account.getCachedAccess()?.until || 0 }
    setWaiting(true)
    clearInterval(pollTimer.current)
    const started = Date.now()
    pollTimer.current = setInterval(() => {
      if (Date.now() - started > POLL_FOR_MS) { clearInterval(pollTimer.current); setWaiting(false); return }
      if (!document.hidden) checkPayment()
    }, POLL_MS)
    return url
  }, [checkPayment])

  const signIn = useCallback(async (email, code) => {
    await account.verifyCode(email, code)
    setAccess(null)
    setError('')
    setSession(account.getSession())
  }, [])
  const leave = useCallback(async (how) => {
    await how()
    paying.current = null
    clearInterval(pollTimer.current)
    setWaiting(false)
    setAccess(null)
    setSession(null)
  }, [])
  const signOut = useCallback(() => leave(account.signOut), [leave])
  const deleteAccount = useCallback(() => leave(account.deleteAccount), [leave])

  const state = !ACCOUNTS_ON ? 'off' : !session ? 'signed_out' : account.currentState(access)
  const value = useMemo(() => ({
    on: ACCOUNTS_ON, state, access, error, waiting, email: session?.email || '',
    refresh, startPayment, checkPayment, signIn, signOut, deleteAccount,
  }), [state, access, error, waiting, session, refresh, startPayment, checkPayment, signIn, signOut, deleteAccount])

  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>
}
