import { useMemo, useState } from 'react'
import { ArrowLeft, Download, FileText, Info, Share2, Square, SquareCheckBig, Upload } from 'lucide-react'
import { useFinance } from '../hooks/useFinance'
import { useToast } from '../components/Toast'
import { useTranslation } from '../i18n'
import GlassCard from '../components/GlassCard'
import EmptyState from '../components/EmptyState'
import { formatCurrency } from '../utils/helpers'
import { downloadBlob, shareBlob } from '../utils/downloadUtils'
import { isPdfPrintable } from '../utils/pdfText'
import { lastFullMonths, getIncomeSources, buildIncomeReport, generateIncomeReportPdf, monthLabel } from '../utils/incomeReport'

const PERIODS = [3, 6, 12]

export default function IncomeReportPage({ onNavigate }) {
  const { t } = useTranslation()
  const { transactions } = useFinance()
  const { addToast } = useToast()
  const [period, setPeriod] = useState(6)
  const [name, setName] = useState('')
  const [overrides, setOverrides] = useState({})
  const [busy, setBusy] = useState(false)

  const months = useMemo(() => lastFullMonths(period), [period])
  const sources = useMemo(() => getIncomeSources(transactions, months), [transactions, months])
  const isOn = (s) => overrides[s.key] ?? s.suggested
  const report = buildIncomeReport(sources.filter(isOn), months)
  const nameOk = isPdfPrintable(name)
  const canExport = name.trim() && nameOk && report.total > 0 && !busy

  const exportPdf = async (mode) => {
    setBusy(true)
    try {
      const blob = await generateIncomeReportPdf(report, name.trim())
      const filename = `Income_Report_${months[0]}_to_${months[months.length - 1]}.pdf`
      if (mode === 'share') {
        const res = await shareBlob(blob, filename, t('income_report.title'))
        if (!res.shared && res.method !== 'cancelled') addToast(res.error || t('notifications.share_unsupported'), 'error')
      } else {
        const res = await downloadBlob(blob, filename)
        addToast(res.success ? t('income_report.saved') : (res.error || t('income_report.failed')), res.success ? 'success' : 'error')
      }
    } catch {
      addToast(t('income_report.failed'), 'error')
    }
    setBusy(false)
  }

  return (
    <div className="p-4 max-w-lg mx-auto animate-fade-in pb-24">
      <div className="flex items-center gap-3 mb-5">
        <button onClick={() => onNavigate?.('dashboard')} className="w-10 h-10 rounded-lg flex items-center justify-center text-gray-400 hover:text-white hover:bg-white/[0.05] transition-all" aria-label={t('common.back')}>
          <ArrowLeft size={18} />
        </button>
        <div>
          <h1 className="text-base font-bold">{t('income_report.title')}</h1>
          <p className="text-xs text-gray-400">{t('income_report.subtitle')}</p>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 mb-4">
        {PERIODS.map((p) => (
          <button key={p} onClick={() => setPeriod(p)} aria-pressed={period === p}
            className={`py-3 rounded-xl text-sm font-semibold transition-all ${period === p ? 'bg-neon text-black' : 'bg-white/[0.05] text-gray-300'}`}>
            {t('income_report.months', { count: p })}
          </button>
        ))}
      </div>

      {sources.length === 0 ? (
        <GlassCard>
          <EmptyState icon={FileText} title={t('income_report.no_income')} description={t('income_report.no_income_desc')}
            action={<button onClick={() => onNavigate?.('statement-import')} className="btn-primary text-sm inline-flex items-center gap-2"><Upload size={15} /> {t('income_report.import_btn')}</button>} />
        </GlassCard>
      ) : (
        <>
          <GlassCard brand className="mb-4">
            <p className="text-xs text-gray-400">{t('income_report.avg')}</p>
            <p className="text-3xl font-extrabold text-neon tabular-nums mt-1">{formatCurrency(report.average)}</p>
            <p className="text-xs text-gray-400 mt-1">{t('income_report.total')}: <span className="text-gray-200 tabular-nums">{formatCurrency(report.total)}</span></p>
            <p className="text-xs text-gray-400 mt-2">
              {t('income_report.from_statement', { count: report.fromBank })} · {t('income_report.from_manual', { count: report.fromManual })}
            </p>
          </GlassCard>

          <GlassCard className="mb-4">
            <h2 className="text-sm font-semibold">{t('income_report.sources')}</h2>
            <p className="text-xs text-gray-400 mt-1 mb-2">{t('income_report.sources_hint')}</p>
            <div className="max-h-80 overflow-y-auto">
              {sources.map((s) => {
                const on = isOn(s)
                return (
                  <button key={s.key} onClick={() => setOverrides((o) => ({ ...o, [s.key]: !on }))} role="checkbox" aria-checked={on}
                    className="w-full min-h-[44px] flex items-center gap-3 py-2 text-left border-b border-glass-border last:border-0">
                    {on ? <SquareCheckBig size={18} className="text-neon shrink-0" /> : <Square size={18} className="text-gray-500 shrink-0" />}
                    <span className={`flex-1 min-w-0 truncate text-sm ${on ? 'text-gray-200' : 'text-gray-500'}`}>{s.label || t('income_report.other')} <span className="text-xs text-gray-500">×{s.items.length}</span></span>
                    <span className={`text-sm tabular-nums ${on ? 'text-gray-200' : 'text-gray-500'}`}>{formatCurrency(s.total)}</span>
                  </button>
                )
              })}
            </div>
          </GlassCard>

          <GlassCard className="mb-4">
            <h2 className="text-sm font-semibold mb-2">{t('income_report.monthly')}</h2>
            {report.monthly.map((m) => (
              <div key={m.month} className="flex justify-between py-1.5 text-sm">
                <span className="text-gray-400">{monthLabel(m.month)}</span>
                <span className="tabular-nums">{formatCurrency(m.total)}</span>
              </div>
            ))}
          </GlassCard>

          <GlassCard className="mb-4 space-y-3">
            <label className="block">
              <span className="text-xs text-gray-400 mb-1 block">{t('income_report.name_label')}</span>
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder={t('income_report.name_placeholder')} className="input-field w-full" autoComplete="name" />
            </label>
            {!nameOk && <p className="text-xs text-amber-400">{t('income_report.non_english_name')}</p>}
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => exportPdf('download')} disabled={!canExport} className="btn-primary text-sm flex items-center justify-center gap-2 disabled:opacity-40"><Download size={15} /> {t('income_report.download')}</button>
              <button onClick={() => exportPdf('share')} disabled={!canExport} className="btn-secondary text-sm flex items-center justify-center gap-2 disabled:opacity-40"><Share2 size={15} /> {t('income_report.share')}</button>
            </div>
            <p className="text-xs text-gray-400 flex gap-2 leading-relaxed"><Info size={14} className="shrink-0 mt-0.5" /> {t('income_report.disclaimer')}</p>
          </GlassCard>
        </>
      )}
    </div>
  )
}
