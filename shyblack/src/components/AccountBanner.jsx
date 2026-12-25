import { ChevronRight, Clock } from 'lucide-react'
import { useAccount } from '../context/AccountContext'
import { useTranslation } from '../i18n'
import { daysLeft } from '../utils/account'

/** Shown during the free days, in the last 5 days of a plan that will not renew, and after the end. */
export default function AccountBanner({ onNavigate }) {
  const { t } = useTranslation()
  const { state, access } = useAccount()
  if (!access || !['trial', 'paid', 'expired'].includes(state)) return null
  const days = daysLeft(access)
  if (state === 'paid' && !access.paymentFailed && (access.autopay || days > 5)) return null
  const text = state === 'expired' ? 'banner_expired' : state === 'trial' ? 'banner_trial' : access.paymentFailed ? 'renew_failed' : 'banner_paid'
  return (
    <button onClick={() => onNavigate('account')} className="w-full mb-4 px-4 py-3 rounded-2xl border border-amber-500/20 bg-amber-500/[0.06] flex items-center gap-3 text-left">
      <Clock size={16} className="text-amber-400 shrink-0" />
      <span className="flex-1 text-sm text-gray-200">{t(`account.${text}`, { days })}</span>
      <ChevronRight size={16} className="text-gray-500 shrink-0" />
    </button>
  )
}
