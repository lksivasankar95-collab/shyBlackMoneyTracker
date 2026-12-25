import { useState } from 'react'
import { Check, ChevronLeft, Loader2, LogOut, RefreshCw } from 'lucide-react'
import ConfirmationModal from '../components/ConfirmationModal'
import ExportButtons from '../components/ExportButtons'
import GlassCard from '../components/GlassCard'
import { useToast } from '../components/Toast'
import { useAccount } from '../context/AccountContext'
import { dateLocale, useTranslation } from '../i18n'
import { buildBackupFile } from '../utils/backup'
import { recordBackupEvent } from '../utils/backupHealth'
import { daysLeft } from '../utils/account'
import { isAndroidNative } from '../utils/downloadService'
import * as privacy from '../utils/privacy'

const openPayment = (url) => {
  privacy.suppressLockForTransition(10 * 60 * 1000)
  // Android hands this to the browser, where UPI apps open normally.
  const tab = isAndroidNative() ? null : window.open(url, '_blank')
  if (tab) tab.opener = null
  else window.location.href = url
}

/** The plans and account page. Also shown while waiting for the server's first answer. */
export default function PlansPage({ onNavigate }) {
  const { t } = useTranslation()
  const { addToast } = useToast()
  const { access, state, email, error, waiting, startPayment, checkPayment, cancelAutopay, refresh, signOut, deleteAccount } = useAccount()
  const [plan, setPlan] = useState('yearly')
  const [busy, setBusy] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [confirmCancel, setConfirmCancel] = useState(false)

  const attempt = async (name, work) => {
    if (busy) return
    setBusy(name)
    try { await work() } catch (err) { addToast(t(`account.err_${err.code || 'server'}`), 'error') } finally { setBusy('') }
  }
  const check = () => attempt('check', async () => {
    const done = await checkPayment()
    addToast(t(done ? 'account.pay_done' : 'account.pay_not_yet'), done ? 'success' : 'info')
  })

  if (!access) {
    return (
      <div className="p-4 max-w-lg mx-auto pt-16 text-center">
        {error ? (
          <>
            <p className="text-sm text-gray-300 mb-4">{t(`account.err_${error}`)}</p>
            <button onClick={() => attempt('retry', refresh)} className="btn-primary inline-flex items-center gap-2"><RefreshCw size={16} /> {t('account.retry')}</button>
            <button onClick={signOut} className="block mx-auto mt-4 py-2.5 text-sm text-gray-400">{t('account.sign_out')}</button>
          </>
        ) : <Loader2 size={24} className="animate-spin text-neon mx-auto" aria-label={t('ui.loading')} />}
      </div>
    )
  }

  const expired = state === 'expired'
  const date = new Date(access.ends).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'long', year: 'numeric' })
  const { monthly, yearly } = access.prices
  const options = [
    { id: 'yearly', name: t('account.yearly'), price: t('account.price_year', { price: yearly }), note: t('account.save_yearly', { amount: monthly * 12 - yearly }) },
    { id: 'monthly', name: t('account.monthly'), price: t('account.price_month', { price: monthly }) },
  ]

  return (
    <div className="p-4 max-w-lg mx-auto pb-24">
      <div className="flex items-center gap-3 mb-5">
        <button onClick={() => onNavigate?.('settings')} aria-label={t('common.back')} className="w-10 h-10 -ml-2 rounded-lg flex items-center justify-center text-gray-400 hover:text-white">
          <ChevronLeft size={20} />
        </button>
        <h1 className="text-lg font-bold">{t(expired ? 'account.expired_title' : 'account.title')}</h1>
      </div>
      <GlassCard className="mb-4">
        <p className="text-sm text-gray-200">
          {expired ? t(access.trialBlocked && !access.plan ? 'account.trial_blocked' : 'account.expired_desc')
            : state === 'paid' ? t('account.paid_until', { date })
              : t('account.trial_until', { days: daysLeft(access), date })}
        </p>
        {access.autopay && !expired && (
          <p className="text-sm text-neon mt-2">
            {t('account.autopay_on', { price: access.plan === 'yearly' ? options[0].price : options[1].price, date })}
          </p>
        )}
        {access.paymentFailed && <p role="alert" className="text-sm text-amber-400 mt-2">{t('account.renew_failed')}</p>}
        {access.test && <p className="text-xs text-amber-400 mt-2">{t('account.test_mode')}</p>}
        <p className="text-xs text-gray-500 mt-1 break-all">{email}</p>
      </GlassCard>

      {access.autopay ? (
        <button onClick={() => setConfirmCancel(true)} disabled={!!busy} className="btn-secondary w-full text-sm disabled:opacity-40">{t('account.cancel_btn')}</button>
      ) : (
        <>
          <div className="space-y-2 mb-4" role="radiogroup" aria-label={t('account.title')}>
            {options.map((o) => (
              <button key={o.id} role="radio" aria-checked={plan === o.id} onClick={() => setPlan(o.id)}
                className={`w-full p-4 rounded-2xl border text-left flex items-center gap-3 transition-colors ${plan === o.id ? 'border-neon/50 bg-neon/[0.06]' : 'border-glass-border'}`}>
                <span className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${plan === o.id ? 'bg-neon border-neon' : 'border-gray-600'}`}>
                  {plan === o.id && <Check size={13} className="text-black" />}
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-semibold">{o.name}</span>
                  {o.note && <span className="block text-xs text-neon mt-0.5">{o.note}</span>}
                </span>
                <span className="text-sm font-bold tabular-nums">{o.price}</span>
              </button>
            ))}
          </div>
          <button onClick={() => attempt('pay', async () => openPayment(await startPayment(plan)))} disabled={!!busy}
            className="btn-primary w-full flex items-center justify-center gap-2 disabled:opacity-40">
            {busy === 'pay' && <Loader2 size={16} className="animate-spin" />}
            {t('account.pay_btn', { price: access.prices[plan] })}
          </button>
          <p className="text-xs text-gray-500 mt-2 mb-3">{t('account.pay_note')}</p>
        </>
      )}
      {(!access.autopay || expired) && (
        <button onClick={check} disabled={!!busy} className="btn-secondary w-full mt-2 text-sm flex items-center justify-center gap-2 disabled:opacity-40">
          {busy === 'check' || waiting ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
          {t(waiting ? 'account.waiting' : 'account.check_btn')}
        </button>
      )}

      {expired && (
        <GlassCard className="mt-6">
          <p className="text-sm text-gray-300 mb-3">{t('account.your_data')}</p>
          <ExportButtons build={buildBackupFile} title={t('settings.export_backup')} onDone={() => recordBackupEvent('export', true)} />
        </GlassCard>
      )}

      <div className="mt-6 flex items-center justify-between">
        <button onClick={signOut} className="py-2.5 text-sm text-gray-400 inline-flex items-center gap-2"><LogOut size={15} /> {t('account.sign_out')}</button>
        <button onClick={() => setConfirmDelete(true)} className="py-2.5 text-sm text-red-400">{t('account.delete')}</button>
      </div>

      <ConfirmationModal open={confirmCancel} onClose={() => setConfirmCancel(false)} loading={busy === 'cancel'}
        title={t('account.cancel_btn')} description={t('account.cancel_desc', { date })} confirmLabel={t('account.cancel_btn')} cancelLabel={t('common.back')}
        onConfirm={() => attempt('cancel', async () => { await cancelAutopay(); setConfirmCancel(false); addToast(t('account.cancelled'), 'success') })} />
      <ConfirmationModal open={confirmDelete} onClose={() => setConfirmDelete(false)} danger loading={busy === 'delete'}
        title={t('account.delete')} description={t('account.delete_desc')} confirmLabel={t('account.delete')} cancelLabel={t('common.cancel')}
        onConfirm={() => attempt('delete', async () => { await deleteAccount(); setConfirmDelete(false) })} />
    </div>
  )
}
