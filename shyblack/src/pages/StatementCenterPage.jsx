import { useState, useMemo } from 'react'
import {
  ChevronLeft, Landmark, Users, BarChart3, Wallet,
} from 'lucide-react'
import { useFinance } from '../hooks/useFinance'
import { useTranslation, tr, trLabel, dateLocale } from '../i18n'
import { formatCurrency } from '../utils/helpers'
import { generateEmiStatement, generateLedgerStatement, generateMonthlyStatement, generateNetWorthStatement } from '../utils/statementGenerator'
import ExportButtons from '../components/ExportButtons'
import { toDateStr } from '../utils/dates'

export default function StatementCenterPage({ onNavigate }) {
  const { t } = useTranslation()
  const { transactions, debts, emis, accounts, wealthAssets } = useFinance()

  const STATEMENT_TYPES = [
    { id: 'emi', label: t('statements.types.emi'), icon: Landmark, desc: t('statements.emi_desc') },
    { id: 'ledger', label: t('statements.types.ledger'), icon: Users, desc: t('statements.ledger_desc') },
    { id: 'monthly', label: t('statements.types.monthly'), icon: BarChart3, desc: t('statements.monthly_desc') },
    { id: 'networth', label: t('statements.types.networth'), icon: Wallet, desc: t('statements.networth_desc') },
  ]
  const [selectedType, setSelectedType] = useState(null)
  const [config, setConfig] = useState({})
  const now = useMemo(() => new Date(), [])
  const months = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(now.getFullYear(), i, 1)
    return { value: i, label: d.toLocaleString(dateLocale(), { month: 'long' }) }
  })
  const years = Array.from({ length: 5 }, (_, i) => now.getFullYear() - 2 + i)




  const buildStatement = () => {
    const name = { emi: 'EMI_Statement', ledger: 'Ledger_Statement', monthly: 'Monthly_Statement', networth: 'NetWorth_Statement' }[selectedType]
    let result = null
    if (selectedType === 'emi') {
      const emi = emis.find((e) => e.id === config.emiId)
      result = emi && generateEmiStatement(emi, emi.payments || emi.paymentHistory || [])
    } else if (selectedType === 'ledger') {
      const ledger = debts.find((d) => d.id === config.ledgerId)
      result = ledger && generateLedgerStatement(ledger, ledger.payments || [])
    } else if (selectedType === 'monthly') {
      result = generateMonthlyStatement(transactions, config.year || now.getFullYear(), config.month ?? now.getMonth())
    } else {
      result = generateNetWorthStatement(accounts, debts, transactions, emis, wealthAssets)
    }
    return result && { blob: result.blob, filename: `${name}_${toDateStr()}.pdf` }
  }

  if (!selectedType) {
    return (
      <div className="p-4 max-w-lg mx-auto pb-24">
        <div className="flex items-center gap-3 mb-5">
          <button onClick={() => onNavigate('dashboard')} className="p-2 -ml-2 rounded-xl hover:bg-white/[0.05] transition-colors">
            <ChevronLeft size={20} className="text-gray-400" />
          </button>
          <h1 className="text-lg font-bold text-white">{t('statements.title')}</h1>
        </div>

        <p className="text-xs text-gray-500 mb-4">{t('statements.main_desc')}</p>

        <div className="grid grid-cols-1 gap-3">
          {STATEMENT_TYPES.map((type) => {
            const Icon = type.icon
            return (
              <button
                key={type.id}
                onClick={() => setSelectedType(type.id)}
                className="glass p-4 rounded-xl text-left hover:border-neon/20 transition-all group"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-neon/10 flex items-center justify-center shrink-0">
                    <Icon size={20} className="text-neon" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-white group-hover:text-neon transition-colors">{trLabel(type.label)}</p>
                    <p className="text-[11px] text-gray-500 mt-0.5">{type.desc}</p>
                  </div>
                  <ChevronLeft size={16} className="text-gray-600 rotate-180 shrink-0" />
                </div>
              </button>
            )
          })}
        </div>
      </div>
    )
  }

  return (
    <div className="p-4 max-w-lg mx-auto pb-24">
      {/* Header */}
      <div className="flex items-center gap-3 mb-5">
        <button onClick={() => { setSelectedType(null) }} className="p-2 -ml-2 rounded-xl hover:bg-white/[0.05] transition-colors">
          <ChevronLeft size={20} className="text-gray-400" />
        </button>
        <h1 className="text-lg font-bold text-white">
          {trLabel(STATEMENT_TYPES.find((t) => t.id === selectedType)?.label)}
        </h1>
      </div>

      {/* Config */}
      {(
        <div className="space-y-4">
          {selectedType === 'emi' && (
            <div>
              <label className="text-xs text-gray-500 mb-1.5 block">{t('statements.select_emi_label')}</label>
              <select
                value={config.emiId || ''}
                onChange={(e) => setConfig((prev) => ({ ...prev, emiId: e.target.value }))}
                className="w-full px-3 py-2.5 rounded-xl bg-matte-200 border border-glass-border text-sm text-white focus:outline-none focus:border-neon/30"
              >
                <option value="">{t('statements.select_emi_placeholder')}</option>
                {emis.map((emi) => (
                  <option key={emi.id} value={emi.id}>
                    {emi.name} - {formatCurrency(emi.amount)} ({emi.status === 'closed' ? tr('ui.closed') : tr('ui.active')})
                  </option>
                ))}
              </select>
            </div>
          )}

          {selectedType === 'ledger' && (
            <div>
              <label className="text-xs text-gray-500 mb-1.5 block">{t('statements.select_person_label')}</label>
              <select
                value={config.ledgerId || ''}
                onChange={(e) => setConfig((prev) => ({ ...prev, ledgerId: e.target.value }))}
                className="w-full px-3 py-2.5 rounded-xl bg-matte-200 border border-glass-border text-sm text-white focus:outline-none focus:border-neon/30"
              >
                <option value="">{t('statements.select_person_placeholder')}</option>
                {debts.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.personName} - {formatCurrency(d.originalAmount || d.amount || 0)} ({d.type === 'lent' ? tr('ui.lent') : tr('ui.borrowed')})
                  </option>
                ))}
              </select>
            </div>
          )}

          {selectedType === 'monthly' && (
            <div className="flex gap-3">
              <div className="flex-1">
                <label className="text-xs text-gray-500 mb-1.5 block">{t('statements.year_label')}</label>
                <select
                  value={config.year ?? now.getFullYear()}
                  onChange={(e) => setConfig((prev) => ({ ...prev, year: parseInt(e.target.value) }))}
                  className="w-full px-3 py-2.5 rounded-xl bg-matte-200 border border-glass-border text-sm text-white focus:outline-none focus:border-neon/30"
                >
                  {years.map((y) => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </select>
              </div>
              <div className="flex-1">
                <label className="text-xs text-gray-500 mb-1.5 block">{t('statements.month_label')}</label>
                <select
                  value={config.month ?? now.getMonth()}
                  onChange={(e) => setConfig((prev) => ({ ...prev, month: parseInt(e.target.value) }))}
                  className="w-full px-3 py-2.5 rounded-xl bg-matte-200 border border-glass-border text-sm text-white focus:outline-none focus:border-neon/30"
                >
                  {months.map((m) => (
                    <option key={m.value} value={m.value}>{trLabel(m.label)}</option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {selectedType === 'networth' && (
            <div className="glass p-4 rounded-xl">
              <p className="text-xs text-gray-400">
                {t('statements.networth_snap_desc')}
              </p>
            </div>
          )}

          <ExportButtons build={buildStatement} title={t('statements.title')} disabled={(selectedType === 'emi' && !config.emiId) || (selectedType === 'ledger' && !config.ledgerId)} />
        </div>
      )}

    </div>
  )
}
