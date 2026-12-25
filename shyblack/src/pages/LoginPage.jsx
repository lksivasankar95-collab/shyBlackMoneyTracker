import { useState } from 'react'
import { Loader2, LogIn } from 'lucide-react'
import logoSrc from '../assets/logo.png'
import LanguagePicker from '../components/LanguagePicker'
import { useAccount } from '../context/AccountContext'
import { useTranslation } from '../i18n'
import { PRIVACY_POLICY_URL } from '../utils/constants'

export default function LoginPage() {
  const { t } = useTranslation()
  const { signIn } = useAccount()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const start = async () => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await signIn()
    } catch (err) {
      // Closing Google's window is a choice, not an error.
      if (err.code !== 'cancelled') setError(t(`account.err_${err.code || 'server'}`))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="min-h-screen flex flex-col justify-center p-6 max-w-sm mx-auto" style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}>
      <img src={logoSrc} alt="" className="w-16 h-16 rounded-2xl mb-3" />
      <p className="text-sm font-semibold text-gray-300 mb-4">Expense Tracker - ShyBlack</p>
      <h1 className="text-xl font-bold mb-1">{t('account.login_title')}</h1>
      <p className="text-sm text-gray-400 mb-6">{t('account.login_desc')}</p>
      {error && <p role="alert" className="text-sm text-red-400 mb-3">{error}</p>}
      <button type="button" onClick={start} disabled={busy} className="btn-primary w-full flex items-center justify-center gap-2 disabled:opacity-40">
        {busy ? <Loader2 size={16} className="animate-spin" /> : <LogIn size={16} />}
        {t('account.google_btn')}
      </button>
      <p className="text-xs text-gray-500 mt-6 mb-6">
        {t('account.login_privacy')}{' '}
        <a href={PRIVACY_POLICY_URL} target="_blank" rel="noopener noreferrer" className="text-neon underline">{t('onboarding.complete.privacy_policy')}</a>
      </p>
      <LanguagePicker />
    </div>
  )
}
