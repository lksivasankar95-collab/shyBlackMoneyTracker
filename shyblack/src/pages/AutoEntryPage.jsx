import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowLeft, BellRing, CheckCircle2, Lock, Smartphone } from 'lucide-react'
import { useFinance } from '../hooks/useFinance'
import { useTranslation } from '../i18n'
import GlassCard from '../components/GlassCard'
import { AutoEntry, isAutoEntrySupported } from '../utils/autoEntry'
import { formatCurrency, formatDate } from '../utils/helpers'

function Toggle({ on, onChange, label, hint, disabled }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} disabled={disabled} className="w-full min-h-[48px] flex items-center gap-3 text-left disabled:opacity-40">
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-xs text-gray-400 mt-0.5 leading-relaxed">{hint}</span>
      </span>
      <span className={`relative w-11 h-6 rounded-full shrink-0 transition-colors ${on ? 'bg-neon/40' : 'bg-matte-200'}`}>
        <span className={`absolute top-0.5 w-5 h-5 rounded-full transition-all ${on ? 'bg-neon left-[22px]' : 'bg-gray-500 left-0.5'}`} />
      </span>
    </button>
  )
}

export default function AutoEntryPage({ onNavigate }) {
  const { t } = useTranslation()
  const { transactions } = useFinance()
  const supported = isAutoEntrySupported()
  const [status, setStatus] = useState({ granted: false, enabled: false, includeSms: false })

  const refresh = useCallback(() => {
    if (supported) AutoEntry.getStatus().then(setStatus).catch(() => {})
  }, [supported])

  useEffect(() => {
    refresh()
    // The user comes back from Android settings: show the new state at once.
    const onVisible = () => { if (!document.hidden) refresh() }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [refresh])

  const configure = async (change) => {
    try { setStatus(await AutoEntry.configure(change)) } catch { refresh() }
  }

  const recent = useMemo(() => transactions.filter((x) => x.source === 'auto_notification').slice(0, 10), [transactions])
  const working = status.enabled && status.granted

  return (
    <div className="p-4 max-w-lg mx-auto animate-fade-in pb-24">
      <div className="flex items-center gap-3 mb-5">
        <button onClick={() => onNavigate?.('settings')} className="w-10 h-10 rounded-lg flex items-center justify-center text-gray-400 hover:text-white hover:bg-white/[0.05]" aria-label={t('common.back')}>
          <ArrowLeft size={18} />
        </button>
        <div>
          <h1 className="text-base font-bold">{t('auto_entry.title')}</h1>
          <p className="text-xs text-gray-400">{t('auto_entry.subtitle')}</p>
        </div>
      </div>

      {!supported && (
        <GlassCard className="mb-4 flex items-center gap-3 text-sm text-gray-300">
          <Smartphone size={18} className="text-gray-400 shrink-0" /> {t('auto_entry.android_only')}
        </GlassCard>
      )}

      {working && (
        <GlassCard brand className="mb-4 flex items-center gap-3 text-sm">
          <CheckCircle2 size={18} className="text-neon shrink-0" /> {t('auto_entry.working')}
        </GlassCard>
      )}

      <GlassCard className="mb-4 divide-y divide-glass-border">
        <div className="pb-3">
          <Toggle on={status.enabled} disabled={!supported} onChange={(enabled) => configure({ enabled })} label={t('auto_entry.enable')} hint={t('auto_entry.enable_hint')} />
        </div>
        <div className="pt-3">
          <Toggle on={status.includeSms} disabled={!supported || !status.enabled} onChange={(includeSms) => configure({ includeSms })} label={t('auto_entry.sms')} hint={t('auto_entry.sms_hint')} />
        </div>
      </GlassCard>

      {supported && status.enabled && !status.granted && (
        <GlassCard className="mb-4 space-y-3">
          <h2 className="text-sm font-semibold flex items-center gap-2"><BellRing size={16} className="text-amber-400" /> {t('auto_entry.access_title')}</h2>
          <p className="text-xs text-gray-300 leading-relaxed">{t('auto_entry.access_desc')}</p>
          <button onClick={() => AutoEntry.openAccessSettings().catch(() => {})} className="btn-primary w-full text-sm">{t('auto_entry.access_btn')}</button>
          <p className="text-xs text-gray-400 leading-relaxed">{t('auto_entry.restricted_hint')}</p>
          <button onClick={() => AutoEntry.openAppInfo().catch(() => {})} className="btn-secondary w-full text-sm">{t('auto_entry.app_info_btn')}</button>
        </GlassCard>
      )}

      <GlassCard className="mb-4">
        <h2 className="text-sm font-semibold flex items-center gap-2 mb-2"><Lock size={15} className="text-neon" /> {t('auto_entry.privacy_title')}</h2>
        <p className="text-xs text-gray-300 leading-relaxed">{t('auto_entry.privacy_desc')}</p>
      </GlassCard>

      {recent.length > 0 && (
        <GlassCard>
          <h2 className="text-sm font-semibold mb-1">{t('auto_entry.recent')}</h2>
          <p className="text-xs text-gray-400 mb-2">{t('auto_entry.recent_hint')}</p>
          {recent.map((x) => (
            <button key={x.id} onClick={() => onNavigate?.('add', { editTransaction: x, returnTo: 'auto-entry' })} className="w-full min-h-[44px] flex items-center justify-between gap-3 text-left border-b border-glass-border last:border-0">
              <span className="min-w-0">
                <span className="block text-sm truncate">{x.note}</span>
                <span className="block text-xs text-gray-500">{formatDate(x.date)}</span>
              </span>
              <span className={`text-sm tabular-nums shrink-0 ${x.type === 'income' ? 'text-neon' : 'text-red-400'}`}>{x.type === 'income' ? '+' : '−'}{formatCurrency(x.amount)}</span>
            </button>
          ))}
        </GlassCard>
      )}
    </div>
  )
}
