import { useState, useMemo, useCallback } from 'react'
import { Download, FileText, BarChart3, Calendar, Tag, FileSpreadsheet, Code, Layers, History } from 'lucide-react'
import { useFinance } from '../hooks/useFinance'
import { useTranslation, tr, trLabel } from '../i18n'
import { formatCurrency } from '../utils/helpers'
import {
  generateMonthlyStatement, generateStatementHTML,
  transactionsToCsv, exportToExcelWithSummary,
  exportWithChartsToHTML, generateExportSummary,
  exportByMonth, exportByYear, exportByCategory, exportByCustomRange,
} from '../utils/exports'
import {
  generateMonthlyReport, generateCategoryReport, generateDateRangeReport, generateAnnualReport,
  generateCustomReport,
} from '../utils/pdfReport'
import { buildReportFilename } from '../utils/downloadService'
import ExportButtons from '../components/ExportButtons'
import GlassCard from '../components/GlassCard'
import EmptyState from '../components/EmptyState'
import { ALL_CATEGORIES } from '../utils/constants'
import { toDateStr } from '../utils/dates'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const REPORT_TYPES = [
  { id: 'monthly', label: 'Monthly' },
  { id: 'category', label: 'Category' },
  { id: 'daterange', label: 'Date Range' },
  { id: 'annual', label: 'Annual' },
]
const EXPORT_FORMATS = [
  { id: 'csv', label: 'CSV', icon: FileText },
  { id: 'excel', label: 'Excel', icon: FileSpreadsheet },
  { id: 'html', label: 'HTML Report', icon: Code },
  { id: 'pdf', label: 'PDF', icon: FileText },
]
const EXPORT_SCOPES = [
  { id: 'all', label: 'All Transactions' },
  { id: 'this_month', label: 'This Month' },
  { id: 'this_year', label: 'This Year' },
  { id: 'custom_range', label: 'Custom Range' },
  { id: 'by_category', label: 'By Category' },
]

export default function ReportsPage() {
  const { t } = useTranslation()
  const { transactions, tags, debts, goals, emis } = useFinance()
  const now = useMemo(() => new Date(), [])
  const [selectedMonth, setSelectedMonth] = useState(now.getMonth())
  const [selectedYear, setSelectedYear] = useState(now.getFullYear())
  const [reportType, setReportType] = useState('monthly')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [selectedTags, setSelectedTags] = useState([])
  const [exportFormat, setExportFormat] = useState('csv')
  const [exportScope, setExportScope] = useState('all')
  const [customCategory, setCustomCategory] = useState('')
  const [customDateFrom, setCustomDateFrom] = useState('')
  const [customDateTo, setCustomDateTo] = useState('')
  const [exportWithCharts, setExportWithCharts] = useState(true)
  const [batchExport, setBatchExport] = useState(false)
  const [exportHistory, setExportHistory] = useState([])

  // The PDF section picks its own period, so it must not see the export scope.
  const taggedTxs = useMemo(() => (selectedTags.length > 0
    ? transactions.filter((t) => t.tags && t.tags.some((tag) => selectedTags.includes(tag)))
    : transactions), [transactions, selectedTags])

  const filteredTxs = useMemo(() => {
    let result = [...taggedTxs]
    const scope = exportScope
    if (scope === 'this_month') {
      result = exportByMonth(result, now.getFullYear(), now.getMonth())
    } else if (scope === 'this_year') {
      result = exportByYear(result, now.getFullYear())
    } else if (scope === 'custom_range') {
      if (customDateFrom && customDateTo) {
        result = exportByCustomRange(result, customDateFrom, customDateTo)
      }
    } else if (scope === 'by_category') {
      if (customCategory) {
        result = exportByCategory(result, customCategory)
      }
    }
    return result
  }, [taggedTxs, exportScope, customCategory, customDateFrom, customDateTo, now])

  const exportSummary = useMemo(() => generateExportSummary(filteredTxs), [filteredTxs])

  const statement = useMemo(() => generateMonthlyStatement(transactions, selectedYear, selectedMonth), [transactions, selectedYear, selectedMonth])

  const getExportFilename = useCallback((ext) => {
    const pad2 = (n) => String(n + 1).padStart(2, '0')
    const ym = `${now.getFullYear()}-${pad2(now.getMonth())}`
    const dateStr = toDateStr(now)
    switch (exportScope) {
      case 'this_month':
        return `Monthly_Expense_${ym}.${ext}`
      case 'this_year':
        return `Annual_Expense_${now.getFullYear()}.${ext}`
      case 'custom_range':
        return `Expense_Report_${customDateFrom || 'start'}_to_${customDateTo || 'end'}.${ext}`
      case 'by_category':
        return `Category_Report_${customCategory || 'selected'}_${dateStr}.${ext}`
      default:
        return `Expense_Report_${dateStr}.${ext}`
    }
  }, [exportScope, customDateFrom, customDateTo, customCategory, now])

  const categoryName = (id) => ALL_CATEGORIES.find((c) => c.id === id)?.label || id

  const buildFormat = (fmt) => {
    const filename = getExportFilename(fmt === 'excel' ? 'xlsx' : fmt)
    if (fmt === 'csv') {
      // The BOM makes Excel read Tamil and other non-English notes correctly.
      return { filename, blob: new Blob(['\uFEFF' + transactionsToCsv(filteredTxs)], { type: 'text/csv;charset=utf-8' }) }
    }
    if (fmt === 'excel') {
      const everything = exportScope === 'all' && selectedTags.length === 0
      return { filename, blob: exportToExcelWithSummary({ transactions: filteredTxs, ...(everything ? { debts, goals, emis } : {}) }, exportSummary) }
    }
    if (fmt === 'html') {
      const html = exportWithCharts
        ? exportWithChartsToHTML(filteredTxs, exportSummary)
        : generateStatementHTML(generateMonthlyStatement(filteredTxs, selectedYear, selectedMonth)) || exportWithChartsToHTML(filteredTxs, exportSummary)
      return { filename, blob: new Blob([html], { type: 'text/html' }) }
    }
    const opts = { includeCharts: exportWithCharts, includeSummary: true }
    const title = { custom_range: 'Custom Range Report', by_category: 'Category Report', this_year: 'Annual Report', this_month: 'Monthly Report' }[exportScope] || 'Full Report'
    const periodLabel = {
      custom_range: `${customDateFrom} \u2014 ${customDateTo}`,
      by_category: `Category: ${categoryName(customCategory)}`,
      this_year: String(now.getFullYear()),
      this_month: `${MONTHS[now.getMonth()]} ${now.getFullYear()}`,
    }[exportScope] || 'All Transactions'
    const result = generateCustomReport(filteredTxs, { ...opts, dateFrom: '', dateTo: '', title, periodLabel })
    return { filename: getExportFilename('pdf'), blob: result.blob }
  }

  const buildExport = () => (batchExport ? EXPORT_FORMATS.map((f) => buildFormat(f.id)) : buildFormat(exportFormat))

  const recordExport = () => setExportHistory((prev) => [{
    id: Date.now(),
    formats: batchExport ? EXPORT_FORMATS.map((f) => f.label) : [EXPORT_FORMATS.find((f) => f.id === exportFormat)?.label],
    count: filteredTxs.length,
    timestamp: new Date().toLocaleString('en-IN'),
  }, ...prev].slice(0, 20))

  const datesReady = dateFrom && dateTo && dateFrom <= dateTo

  const buildPdfReport = () => {
    const filename = buildReportFilename(reportType, { month: selectedMonth, year: selectedYear, dateFrom, dateTo }, 'pdf')
    const make = {
      monthly: () => generateMonthlyReport(taggedTxs, selectedMonth, selectedYear),
      category: () => generateCategoryReport(taggedTxs, selectedMonth, selectedYear),
      daterange: () => generateDateRangeReport(taggedTxs, dateFrom, dateTo),
      annual: () => generateAnnualReport(taggedTxs, selectedYear),
    }[reportType]
    return { blob: make().blob, filename }
  }

  const buildStatement = () => ({
    blob: new Blob([generateStatementHTML(statement)], { type: 'text/html' }),
    filename: `Monthly_Statement_${MONTHS[selectedMonth]}_${selectedYear}.html`,
  })

  return (
    <div className="p-4 max-w-lg mx-auto animate-fade-in pb-24">
      <h1 className="text-xl font-bold mb-6">{t('reports.title')}</h1>

      {filteredTxs.length === 0 && selectedTags.length === 0 && exportScope === 'all' ? (
        <GlassCard>
          <EmptyState
            icon={FileText}
            title={t('reports.no_data')}
            description={t('reports.no_data_desc')}
          />
        </GlassCard>
      ) : filteredTxs.length === 0 && selectedTags.length > 0 ? (
        <GlassCard>
          <EmptyState
            icon={Tag}
            title={t('reports.no_tag_matches')}
            description={t('reports.try_different_tags')}
          />
        </GlassCard>
      ) : (
        <>
          {/* Export Section */}
          <GlassCard brand className="mb-4">
            <div className="flex items-center gap-2 mb-4">
              <Download size={16} className="text-neon" />
              <h2 className="text-sm font-semibold">{t('reports.export_options')}</h2>
            </div>

            {/* Export Format Selector */}
            <div className="mb-3">
              <label className="text-[10px] text-gray-500 font-medium mb-1.5 block">{t('reports.export_format')}</label>
              <div className="flex gap-1.5">
                {EXPORT_FORMATS.map((ef) => (
                  <button
                    key={ef.id}
                    onClick={() => setExportFormat(ef.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-[10px] font-medium transition-all flex items-center gap-1 ${
                      exportFormat === ef.id
                        ? 'bg-neon/10 text-neon border border-neon/30'
                        : 'text-gray-500 border border-white/[0.06] hover:text-white'
                    }`}
                  >
                    <ef.icon size={12} />
                    {trLabel(ef.label)}
                  </button>
                ))}
              </div>
            </div>

            {/* Export Scope Selector */}
            <div className="mb-3">
              <label className="text-[10px] text-gray-500 font-medium mb-1.5 block">{t('reports.export_scope')}</label>
              <div className="flex gap-1.5 flex-wrap">
                {EXPORT_SCOPES.map((es) => (
                  <button
                    key={es.id}
                    onClick={() => setExportScope(es.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-[10px] font-medium transition-all ${
                      exportScope === es.id
                        ? 'bg-neon/10 text-neon border border-neon/30'
                        : 'text-gray-500 border border-white/[0.06] hover:text-white'
                    }`}
                  >
                    {trLabel(es.label)}
                  </button>
                ))}
              </div>
            </div>

            {/* Scope Config */}
            {exportScope === 'custom_range' && (
              <div className="flex gap-2 mb-3">
                <input
                  type="date"
                  value={customDateFrom}
                  onChange={(e) => setCustomDateFrom(e.target.value)}
                  className="input-field text-[10px] flex-1"
                />
                <input
                  type="date"
                  value={customDateTo}
                  onChange={(e) => setCustomDateTo(e.target.value)}
                  className="input-field text-[10px] flex-1"
                />
              </div>
            )}
            {exportScope === 'by_category' && (
              <select
                value={customCategory}
                onChange={(e) => setCustomCategory(e.target.value)}
                className="input-field text-[10px] w-full mb-3"
              >
                <option value="">{t('reports.select_category')}</option>
                {ALL_CATEGORIES.map((cat) => (
                  <option key={cat.id} value={cat.id}>{trLabel(cat.label)}</option>
                ))}
              </select>
            )}

            {/* Export Summary Preview */}
            {filteredTxs.length > 0 && (
              <div className="mb-3 p-3 rounded-xl bg-white/[0.03] border border-glass-border">
                <p className="text-[10px] text-gray-500 font-medium mb-2">{t('reports.export_summary')}</p>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div>
                    <p className="text-[18px] font-extrabold text-neon tabular-nums">{formatCurrency(exportSummary.totalIncome)}</p>
                    <p className="text-[9px] text-gray-500">{t('common.income')}</p>
                  </div>
                  <div>
                    <p className="text-[18px] font-extrabold text-red-400 tabular-nums">{formatCurrency(exportSummary.totalExpense)}</p>
                    <p className="text-[9px] text-gray-500">{t('common.expense')}</p>
                  </div>
                  <div>
                    <p className={`text-[18px] font-extrabold tabular-nums ${exportSummary.balance >= 0 ? 'text-neon' : 'text-red-400'}`}>{formatCurrency(exportSummary.balance)}</p>
                    <p className="text-[9px] text-gray-500">{t('common.balance')}</p>
                  </div>
                </div>
                <div className="flex justify-between mt-2 pt-2 border-t border-glass-border text-[10px] text-gray-500">
                  <span>{exportSummary.count} {t('reports.transactions')}</span>
                  <span>{t('reports.savings_rate')}: {exportSummary.savingsRate.toFixed(1)}%</span>
                  {exportSummary.topCategory && <span>{tr('ui.top')} {trLabel(exportSummary.topCategory)}</span>}
                </div>
              </div>
            )}

            {/* Options */}
            <div className="flex items-center gap-3 mb-3">
              <label className="flex items-center gap-1.5 text-[10px] text-gray-500 cursor-pointer">
                <input
                  type="checkbox"
                  checked={exportWithCharts}
                  onChange={(e) => setExportWithCharts(e.target.checked)}
                  className="accent-neon"
                />
                {t('reports.include_charts')}
              </label>
              <label className="flex items-center gap-1.5 text-[10px] text-gray-500 cursor-pointer">
                <input
                  type="checkbox"
                  checked={batchExport}
                  onChange={(e) => setBatchExport(e.target.checked)}
                  className="accent-neon"
                />
                {t('reports.batch_export')}
              </label>
            </div>

            <ExportButtons build={buildExport} title={t('reports.title')} disabled={filteredTxs.length === 0} onDone={recordExport} />
          </GlassCard>

          {/* PDF Report Generation */}
          <GlassCard brand className="mb-4">
            <div className="flex items-center gap-2 mb-4">
              <FileText size={16} className="text-neon" />
              <h2 className="text-sm font-semibold">{t('reports.generate_pdf')}</h2>
            </div>

            {/* Report Type Selector */}
            <div className="flex gap-1.5 mb-4">
              {REPORT_TYPES.map((rt) => (
                <button
                  key={rt.id}
                  onClick={() => setReportType(rt.id)}
                  className={`px-3 py-1.5 rounded-lg text-[10px] font-medium transition-all ${
                    reportType === rt.id
                      ? 'bg-neon/10 text-neon border border-neon/30'
                      : 'text-gray-500 border border-white/[0.06] hover:text-white'
                  }`}
                >
                  {t('reports.types.' + rt.id)}
                </button>
              ))}
            </div>

            {/* Config Fields */}
            <div className="space-y-3 mb-4">
              {reportType !== 'daterange' && (
                <div className="flex gap-2">
                  <select
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(parseInt(e.target.value))}
                    className="input-field text-[10px] flex-1"
                  >
                    {MONTHS.map((m, i) => (
                      <option key={i} value={i}>{t(`months_short.${i}`)}</option>
                    ))}
                  </select>
                  <select
                    value={selectedYear}
                    onChange={(e) => setSelectedYear(parseInt(e.target.value))}
                    className="input-field text-[10px] flex-1"
                  >
                    {[now.getFullYear(), now.getFullYear() - 1, now.getFullYear() - 2, now.getFullYear() - 3].map((y) => (
                      <option key={y} value={y}>{y}</option>
                    ))}
                  </select>
                </div>
              )}
              {reportType === 'daterange' && (
                <div className="flex gap-2">
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                    className="input-field text-[10px] flex-1"
                    placeholder={t('reports.date_from')}
                  />
                  <input
                    type="date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                    className="input-field text-[10px] flex-1"
                    placeholder={t('reports.date_to')}
                  />
                </div>
              )}
              {reportType === 'annual' && (
                <select
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(parseInt(e.target.value))}
                  className="input-field text-[10px] w-full"
                >
                  {[now.getFullYear(), now.getFullYear() - 1, now.getFullYear() - 2, now.getFullYear() - 3].map((y) => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </select>
              )}
            </div>

            {/* Tag Filter */}
            {tags.length > 0 && (
              <div className="mb-4">
                <label className="text-[10px] text-gray-500 font-medium mb-1.5 flex items-center gap-1">
                  <Tag size={11} />
                  {t('reports.filter_by_tag')}
                </label>
                <div className="flex gap-1.5 flex-wrap">
                  {tags.map((tag) => {
                    const isSelected = selectedTags.includes(tag.name)
                    return (
                      <button
                        key={tag.id}
                        onClick={() => setSelectedTags((prev) =>
                          isSelected
                            ? prev.filter((t) => t !== tag.name)
                            : [...prev, tag.name]
                        )}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-medium transition-all ${
                          isSelected
                            ? 'bg-purple-500/10 text-purple-400 border border-purple-500/30'
                            : 'text-gray-500 border border-white/[0.06] hover:text-white'
                        }`}
                      >
                        #{tag.name}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {reportType === 'daterange' && !datesReady && (
              <p className="text-xs text-amber-400 mb-2">{t(dateFrom && dateTo ? 'reports.start_before_end' : 'reports.select_dates')}</p>
            )}
            <ExportButtons build={buildPdfReport} title={t('reports.title')} disabled={reportType === 'daterange' && !datesReady} />
          </GlassCard>

          {/* Monthly Statement */}
          <GlassCard className="mb-4">
            <div className="flex items-center gap-2 mb-4">
              <Calendar size={16} className="text-neon" />
              <h2 className="text-sm font-semibold">{t('reports.monthly_statement')}</h2>
            </div>

            <div className="flex gap-2 mb-4">
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(parseInt(e.target.value))}
                className="input-field text-xs flex-1"
              >
                {MONTHS.map((m, i) => (
                  <option key={i} value={i}>{t(`months_short.${i}`)}</option>
                ))}
              </select>
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(parseInt(e.target.value))}
                className="input-field text-xs flex-1"
              >
                {[now.getFullYear(), now.getFullYear() - 1, now.getFullYear() - 2].map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>

            {statement ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3 rounded-xl bg-neon/5">
                    <p className="text-[11px] text-gray-500 mb-1">{t('common.income')}</p>
                    <p className="text-lg font-extrabold text-neon tabular-nums">{formatCurrency(statement.income)}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-red-500/5">
                    <p className="text-[11px] text-gray-500 mb-1">{t('common.expense')}</p>
                    <p className="text-lg font-extrabold text-red-400 tabular-nums">{formatCurrency(statement.expenses)}</p>
                  </div>
                </div>

                <div className="flex items-center justify-between p-3 rounded-xl bg-white/[0.03]">
                  <span className="text-xs text-gray-500">{t('common.balance')}</span>
                  <span className={`text-sm font-bold tabular-nums ${statement.balance >= 0 ? 'text-neon' : 'text-red-400'}`}>
                    {formatCurrency(statement.balance)}
                  </span>
                </div>

                <ExportButtons build={buildStatement} title={t('reports.monthly_statement')} />
              </div>
            ) : (
              <p className="text-xs text-gray-500 text-center py-4">{t('reports.no_transactions_period')}</p>
            )}
          </GlassCard>

          {/* Export History */}
          {exportHistory.length > 0 && (
            <GlassCard className="mb-4">
              <div className="flex items-center gap-2 mb-3">
                <History size={16} className="text-neon" />
                <h2 className="text-sm font-semibold">{t('reports.export_history')}</h2>
              </div>
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {exportHistory.map((record) => (
                  <div key={record.id} className="flex items-center justify-between p-2 rounded-lg bg-white/[0.02] text-[10px]">
                    <div className="flex items-center gap-2">
                      <Layers size={12} className="text-gray-500" />
                      <span className="text-gray-400">{record.formats.join(', ')}</span>
                      <span className="text-gray-600">|</span>
                      <span className="text-gray-500">{record.count} {tr('ui.txns')}</span>
                    </div>
                    <span className="text-gray-600">{record.timestamp}</span>
                  </div>
                ))}
              </div>
            </GlassCard>
          )}

          {/* Summary Stats */}
          <GlassCard>
            <div className="flex items-center gap-2 mb-3">
              <BarChart3 size={16} className="text-neon" />
              <h2 className="text-sm font-semibold">{t('reports.account_summary')}</h2>
            </div>
            <div className="space-y-3">
              <div className="flex justify-between items-center">
                <span className="text-xs text-gray-500">{t('reports.total_transactions')}</span>
                <span className="text-sm font-semibold tabular-nums">{filteredTxs.length}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-xs text-gray-500">{t('reports.total_income')}</span>
                <span className="text-sm font-semibold text-neon tabular-nums">
                  {formatCurrency(filteredTxs.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0))}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-xs text-gray-500">{t('reports.total_expenses')}</span>
                <span className="text-sm font-semibold text-red-400 tabular-nums">
                  {formatCurrency(filteredTxs.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0))}
                </span>
              </div>
              <div className="border-t border-glass-border pt-3 flex justify-between items-center">
                <span className="text-xs font-medium">{t('common.balance')}</span>
                <span className={`text-sm font-extrabold tabular-nums ${
                  filteredTxs.reduce((s, t) => s + (t.type === 'income' ? t.amount : -t.amount), 0) >= 0
                    ? 'text-neon' : 'text-red-400'
                }`}>
                  {formatCurrency(filteredTxs.reduce((s, t) => s + (t.type === 'income' ? t.amount : -t.amount), 0))}
                </span>
              </div>
            </div>
          </GlassCard>
        </>
      )}
    </div>
  )
}
