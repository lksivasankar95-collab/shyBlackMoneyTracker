import { ChevronRight, Clock } from 'lucide-react'
import { useAccount } from '../context/AccountContext'
import { useTranslation } from '../i18n'
import { daysLeft } from '../utils/account'

/** Shown during the free days, and in the last 5 days of a paid plan. */
export default function AccountBanner({ onNavigate }) {
  const { t } = useTranslation()
  const { state, access } = useAccount()
  if (!access || (state !== 'trial' && state !== 'paid')) return null
  const days = daysLeft(access)
  if (state === 'paid' && days > 5) return null
  return (
    <button onClick={() => onNavigate('account')} className="w-full mb-4 px-4 py-3 rounded-2xl border border-amber-500/20 bg-amber-500/[0.06] flex items-center gap-3 text-left">
      <Clock size={16} className="text-amber-400 shrink-0" />
      <span className="flex-1 text-sm text-gray-200">{t(state === 'trial' ? 'account.banner_trial' : 'account.banner_paid', { days })}</span>
      <ChevronRight size={16} className="text-gray-500 shrink-0" />
    </button>
  )
}
