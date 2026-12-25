import { useEffect, useState } from 'react'
import { Loader2, Mail } from 'lucide-react'
import logoSrc from '../assets/logo.png'
import LanguagePicker from '../components/LanguagePicker'
import { useAccount } from '../context/AccountContext'
import { useTranslation } from '../i18n'
import { isEmail, sendCode } from '../utils/account'
import { PRIVACY_POLICY_URL } from '../utils/constants'

const RESEND_AFTER = 60

export default function LoginPage() {
  const { t } = useTranslation()
  const { signIn } = useAccount()
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [wait, setWait] = useState(0)

  useEffect(() => {
    if (wait <= 0) return undefined
    const timer = setTimeout(() => setWait((s) => s - 1), 1000)
    return () => clearTimeout(timer)
  }, [wait])

  const attempt = async (work) => {
    if (busy) return
    setBusy(true)
    setError('')
    try { await work() } catch (err) { setError(t(`account.err_${err.code || 'server'}`)) } finally { setBusy(false) }
  }
  const send = () => attempt(async () => {
    await sendCode(email)
    setSent(true)
    setCode('')
    setWait(RESEND_AFTER)
  })
  const submit = (e) => {
    e.preventDefault()
    if (!sent) { if (isEmail(email)) send(); else setError(t('account.err_bad_email')) } else attempt(() => signIn(email, code))
  }

  return (
    <div className="min-h-screen flex flex-col justify-center p-6 max-w-sm mx-auto" style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}>
      <img src={logoSrc} alt="" className="w-16 h-16 rounded-2xl mb-3" />
      <p className="text-sm font-semibold text-gray-300 mb-4">Expense Tracker - ShyBlack</p>
      <h1 className="text-xl font-bold mb-1">{sent ? t('account.enter_code') : t('account.login_title')}</h1>
      <p className="text-sm text-gray-400 mb-6">{sent ? t('account.code_sent', { email: email.trim() }) : t('account.login_desc')}</p>
      <form onSubmit={submit} className="space-y-3" noValidate>
        {sent ? (
          <input key="code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 10))} inputMode="numeric" autoComplete="one-time-code"
            aria-label={t('account.enter_code')} placeholder="000000" className="input-field text-center text-xl tracking-[0.4em]" autoFocus />
        ) : (
          <input key="email" value={email} onChange={(e) => setEmail(e.target.value)} type="email" inputMode="email" autoComplete="email" autoCapitalize="none"
            aria-label={t('account.email')} placeholder="name@gmail.com" className="input-field" />
        )}
        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
        <button type="submit" disabled={busy || (sent ? code.length < 6 : !email.trim())} className="btn-primary w-full flex items-center justify-center gap-2 disabled:opacity-40">
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Mail size={16} />}
          {sent ? t('account.login_btn') : t('account.send_code')}
        </button>
      </form>
      {sent && (
        <div className="flex justify-between mt-3 text-sm">
          <button type="button" onClick={() => { setSent(false); setError('') }} className="py-2.5 text-gray-400">{t('account.change_email')}</button>
          <button type="button" onClick={send} disabled={wait > 0 || busy} className="py-2.5 text-neon disabled:text-gray-500">
            {wait > 0 ? t('account.resend_in', { seconds: wait }) : t('account.resend')}
          </button>
        </div>
      )}
      <p className="text-xs text-gray-500 mt-6 mb-6">
        {t('account.login_privacy')}{' '}
        <a href={PRIVACY_POLICY_URL} target="_blank" rel="noopener noreferrer" className="text-neon underline">{t('onboarding.complete.privacy_policy')}</a>
      </p>
      <LanguagePicker />
    </div>
  )
}
