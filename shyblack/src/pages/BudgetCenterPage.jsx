import { useState, useMemo, useCallback} from 'react'
import {
  Plus, Trash2, Edit3, Archive, RotateCcw, Target, AlertTriangle,
  BarChart3, CircleDollarSign,
  Search, Sparkles, Check,
} from 'lucide-react'
import { useFinance } from '../hooks/useFinance'
import { useTranslation, trLabel } from '../i18n'
import { useToast } from '../components/Toast'
import { formatCurrency } from '../utils/helpers'
import { getCategoriesForType } from '../utils/customCategories'
import { BUDGET_PERIODS, toCategoryLimits } from '../utils/budgetUtils'
import { getAIBudgetSuggestions } from '../utils/budgets'
import { getBudgetPace } from '../utils/budgetPace'
import GlassCard from '../components/GlassCard'
import EmptyState from '../components/EmptyState'
import ConfirmationModal from '../components/ConfirmationModal'
import CategoryIcon from '../components/CategoryIcon'

const PACE_STYLE = {
  on_track: 'text-neon bg-neon/10',
  ahead: 'text-red-400 bg-red-500/10',
  behind: 'text-blue-400 bg-blue-500/10',
}

const emptyForm = {
  name: '',
  category: 'food',
  amount: '',
  period: BUDGET_PERIODS.MONTHLY,
  alert80: true,
  alert100: true,
  rollover: false,
}

export default function BudgetCenterPage() {
  const { t } = useTranslation()
  const { transactions, budgetsV2, addBudgetV2, updateBudgetV2, deleteBudgetV2, archiveBudgetV2, reactivateBudgetV2, budgetDashboardStats, budgetHealthV2, budgetAlerts, overspentCategories } = useFinance()
  const { addToast } = useToast()
  const budgetCategories = getCategoriesForType('expense')
  const [showForm, setShowForm] = useState(false)
  const [editTarget, setEditTarget] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [archiveTarget, setArchiveTarget] = useState(null)
  const [filter, setFilter] = useState('active')
  const [search, setSearch] = useState('')
  const [form, setForm] = useState({ ...emptyForm })

  const resetForm = useCallback(() => {
    setForm({ ...emptyForm })
  }, [])

  const openAdd = useCallback(() => {
    resetForm()
    setEditTarget(null)
    setShowForm(true)
  }, [resetForm])

  const openEdit = useCallback((b) => {
    setEditTarget(b)
    setForm({
      name: b.name,
      category: b.category,
      amount: String(b.amount),
      period: b.period,
      alert80: b.alert80,
      alert100: b.alert100,
      rollover: b.rollover,
    })
    setShowForm(true)
  }, [])

  const handleSave = useCallback(() => {
    const amount = parseFloat(form.amount)
    if (!form.name.trim()) { addToast(t('budgets.name_required'), 'error'); return }
    if (!amount || amount <= 0) { addToast(t('budgets.amount_invalid'), 'error'); return }

    const data = {
      name: form.name.trim(),
      category: form.category,
      amount,
      period: form.period,
      alert80: form.alert80,
      alert100: form.alert100,
      rollover: form.rollover,
    }

    if (editTarget) {
      updateBudgetV2(editTarget.id, data)
      addToast(t('budgets.updated'), 'success')
    } else {
      addBudgetV2(data)
      addToast(t('budgets.created'), 'success')
    }
    setShowForm(false)
    setEditTarget(null)
  }, [form, editTarget, addBudgetV2, updateBudgetV2, addToast, t])

  const periodOptions = useMemo(() => [
    { value: BUDGET_PERIODS.WEEKLY, label: t('budgets.weekly') },
    { value: BUDGET_PERIODS.MONTHLY, label: t('budgets.monthly') },
    { value: BUDGET_PERIODS.YEARLY, label: t('budgets.yearly') },
  ], [t])

  const filtered = useMemo(() => {
    let result = budgetsV2 || []
    if (filter === 'active') result = result.filter((b) => b.active)
    else if (filter === 'archived') result = result.filter((b) => !b.active)
    else if (filter === 'exceeded') result = result.filter((b) => b.active && b.amount > 0 && b.spent > b.amount)
    else if (filter === 'warning') result = result.filter((b) => b.active && b.amount > 0 && b.spent >= b.amount * 0.8 && b.spent <= b.amount)
    if (search.trim()) {
      const q = search.toLowerCase()
      result = result.filter((b) => b.name.toLowerCase().includes(q) || b.category.toLowerCase().includes(q))
    }
    return result
  }, [budgetsV2, filter, search])

  const paceMap = useMemo(() => Object.fromEntries(
    getBudgetPace(toCategoryLimits(budgetsV2), transactions).pace.map((p) => [p.category, p.status])
  ), [budgetsV2, transactions])
  const suggestions = useMemo(() => {
    const have = new Set(budgetsV2.filter((b) => b.active).map((b) => b.category))
    return getAIBudgetSuggestions(transactions)
      .filter((s) => s.suggestedBudget > 0 && !have.has(s.category))
      .map((s) => ({ ...s, cat: budgetCategories.find((c) => c.id === s.category) }))
      .filter((s) => s.cat)
      .slice(0, 5)
  }, [transactions, budgetsV2, budgetCategories])
  const catLabel = (cat) => (cat.id.startsWith('custom_') ? cat.label : t(`budgets.category_${cat.id}`))
  const applySuggestion = (s) => {
    addBudgetV2({ ...emptyForm, name: catLabel(s.cat), category: s.category, amount: s.suggestedBudget })
    addToast(t('budgets.created'), 'success')
  }

  const totalBudgeted = useMemo(() => budgetsV2.filter((b) => b.active).reduce((s, b) => s + b.amount, 0), [budgetsV2])
  const totalSpent = useMemo(() => budgetsV2.filter((b) => b.active).reduce((s, b) => s + b.spent, 0), [budgetsV2])
  const utilization = totalBudgeted > 0 ? Math.round((totalSpent / totalBudgeted) * 100) : 0

  return (
    <div className="p-4 max-w-lg mx-auto animate-fade-in pb-24">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-teal-500/10 flex items-center justify-center">
            <Target size={18} className="text-teal-400" />
          </div>
          <h1 className="text-xl font-bold">{t('budgets.title')}</h1>
        </div>
        <div className="flex gap-1.5">
          <button onClick={openAdd} className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-500/10 text-teal-400 text-xs font-medium hover:bg-teal-500/20 transition-all">
            <Plus size={14} /> {t('budgets.add')}
          </button>
        </div>
      </div>

      {budgetsV2.length > 0 && (
        <div className="grid grid-cols-4 gap-2 mb-4">
          <GlassCard className="!p-2.5">
            <p className="text-[10px] text-gray-500 font-medium truncate">{t('budgets.total')}</p>
            <p className="text-sm font-extrabold text-white tabular-nums">{budgetDashboardStats.totalBudgets}</p>
          </GlassCard>
          <GlassCard className="!p-2.5">
            <p className="text-[10px] text-gray-500 font-medium truncate">{t('budgets.active')}</p>
            <p className="text-sm font-extrabold text-teal-400 tabular-nums">{budgetDashboardStats.activeBudgets}</p>
          </GlassCard>
          <GlassCard className="!p-2.5">
            <p className="text-[10px] text-gray-500 font-medium truncate">{t('budgets.over')}</p>
            <p className={`text-sm font-extrabold tabular-nums ${budgetDashboardStats.overBudgetCount > 0 ? 'text-red-400' : 'text-gray-500'}`}>{budgetDashboardStats.overBudgetCount}</p>
          </GlassCard>
          <GlassCard className="!p-2.5">
            <p className="text-[10px] text-gray-500 font-medium truncate">{t('budgets.util')}</p>
            <p className={`text-sm font-extrabold tabular-nums ${utilization > 80 ? 'text-yellow-400' : 'text-teal-400'}`}>{utilization}%</p>
          </GlassCard>
        </div>
      )}

      <div className="flex items-center gap-2 mb-3">
        <div className="flex-1 relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
          <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('budgets.search_placeholder')} className="input-field !pl-9 text-xs" />
        </div>
      </div>

      <div className="flex gap-1.5 mb-3 overflow-x-auto">
        {[
          { key: 'active', label: t('budgets.filter_active'), count: budgetDashboardStats.activeBudgets },
          { key: 'exceeded', label: t('budgets.filter_exceeded'), count: budgetDashboardStats.overBudgetCount },
          { key: 'warning', label: t('budgets.filter_warning'), count: budgetHealthV2.warning },
          { key: 'all', label: t('budgets.filter_all'), count: budgetsV2.length },
          { key: 'archived', label: t('budgets.filter_archived') },
        ].map((tab) => (
          <button
            key={tab.key}
            onClick={() => setFilter(tab.key)}
            className={`text-[11px] font-semibold px-2.5 py-1.5 rounded-lg whitespace-nowrap transition-all ${filter === tab.key ? 'bg-teal-500/20 text-teal-400' : 'bg-white/[0.03] text-gray-500 hover:text-gray-300'}`}
          >
            {trLabel(tab.label)}{tab.count > 0 && <span className="ml-1.5">({tab.count})</span>}
          </button>
        ))}
      </div>

      {budgetAlerts.length > 0 && (
        <div className="mb-3 space-y-1.5">
          {budgetAlerts.slice(0, 3).map((alert) => (
            <div key={alert.budgetId + alert.type} className={`flex items-start gap-2 p-2.5 rounded-xl text-xs ${alert.type === 'exceeded' ? 'bg-red-500/10 text-red-400' : 'bg-amber-500/10 text-amber-400'}`}>
              <AlertTriangle size={14} className="shrink-0 mt-0.5" />
              <span>{trLabel(alert.message)}</span>
            </div>
          ))}
        </div>
      )}

      {showForm && (
        <GlassCard className="mb-4 border-teal-500/20">
          <h3 className="text-xs font-bold mb-3 flex items-center gap-1.5">
            {editTarget ? <Edit3 size={12} className="text-teal-400" /> : <Plus size={12} className="text-teal-400" />}
            {editTarget ? t('budgets.edit_budget') : t('budgets.create_budget')}
          </h3>
          <div className="space-y-3">
            <input type="text" placeholder={t('budgets.name_placeholder')} value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} className="input-field text-sm" />
            <div>
              <label className="text-xs text-gray-500 font-medium mb-1.5 block">{t('budgets.category')}</label>
              <div className="flex flex-wrap gap-1.5">
                {budgetCategories.map((cat) => (
                  <button
                    key={cat.id} type="button"
                    onClick={() => setForm((f) => ({ ...f, category: cat.id }))}
                    className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[10px] font-medium border transition-all ${form.category === cat.id ? 'border-teal-500/50 bg-teal-500/10 text-teal-400' : 'border-glass-border text-gray-500 hover:text-white'}`}
                  >
                    <CategoryIcon icon={cat.icon} size={12} />
                    {cat.label && cat.id.startsWith('custom_') ? trLabel(cat.label) : t(`budgets.category_${cat.id}`)}
                  </button>
                ))}
              </div>
            </div>
            <input type="number" placeholder={t('budgets.amount_placeholder')} value={form.amount} onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))} className="input-field text-sm" min="1" />
            <select value={form.period} onChange={(e) => setForm((f) => ({ ...f, period: e.target.value }))} className="input-field text-sm">
              {periodOptions.map((p) => (<option key={p.value} value={p.value}>{trLabel(p.label)}</option>))}
            </select>
            <div className="flex items-center gap-4">
              <label className="flex items-center gap-1.5 text-xs text-gray-400">
                <input type="checkbox" checked={form.alert80} onChange={(e) => setForm((f) => ({ ...f, alert80: e.target.checked }))} className="accent-teal-500" />
                {t('budgets.alert_80')}
              </label>
              <label className="flex items-center gap-1.5 text-xs text-gray-400">
                <input type="checkbox" checked={form.alert100} onChange={(e) => setForm((f) => ({ ...f, alert100: e.target.checked }))} className="accent-teal-500" />
                {t('budgets.alert_100')}
              </label>
              <label className="flex items-center gap-1.5 text-xs text-gray-400">
                <input type="checkbox" checked={form.rollover} onChange={(e) => setForm((f) => ({ ...f, rollover: e.target.checked }))} className="accent-teal-500" />
                {t('budgets.rollover')}
              </label>
            </div>
            <div className="flex gap-2">
              <button
                onClick={handleSave}
                disabled={!form.name || !form.amount}
                className="flex-1 bg-teal-500 hover:bg-teal-600 text-white text-sm font-semibold py-2.5 rounded-lg transition-all disabled:opacity-40"
              >
                {editTarget ? t('budgets.update') : t('budgets.create')}
              </button>
              <button onClick={() => { setShowForm(false); setEditTarget(null) }} className="flex-1 btn-secondary text-sm">{t('budgets.cancel')}</button>
            </div>
          </div>
        </GlassCard>
      )}

      {suggestions.length > 0 && !showForm && (
        <GlassCard className="mb-3">
          <h3 className="text-xs font-semibold mb-2 flex items-center gap-1.5">
            <Sparkles size={12} className="text-neon" /> {t('budgets.ai_suggestions')}
          </h3>
          {suggestions.map((s) => (
            <button key={s.category} onClick={() => applySuggestion(s)} className="w-full min-h-[44px] flex items-center justify-between text-xs text-left">
              <span className="flex items-center gap-2 min-w-0"><CategoryIcon icon={s.cat.icon} size={14} /> <span className="truncate">{catLabel(s.cat)}</span></span>
              <span className="text-neon flex items-center gap-1 tabular-nums"><Check size={12} /> {formatCurrency(s.suggestedBudget)}</span>
            </button>
          ))}
        </GlassCard>
      )}

      {overspentCategories.length > 0 && (
        <GlassCard className="mb-3">
          <h3 className="text-xs font-semibold text-red-400 mb-2 flex items-center gap-1.5">
            <BarChart3 size={12} /> {t('budgets.top_overspending')}
          </h3>
          <div className="space-y-1.5">
            {overspentCategories.slice(0, 5).map((b) => {
              const cat = budgetCategories.find((c) => c.id === b.category)
              return (
                <div key={b.id} className="flex items-center justify-between text-[10px] bg-red-500/5 rounded-lg px-2.5 py-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {cat && <CategoryIcon icon={cat.icon} size={12} />}
                    <span className="truncate">{b.name}</span>
                  </div>
                  <span className="text-red-400 font-semibold">+{formatCurrency(b.spent - b.amount)}</span>
                </div>
              )
            })}
          </div>
        </GlassCard>
      )}

      {filtered.length === 0 && (
        <EmptyState
          icon={Target}
          title={budgetsV2.length === 0 ? t('budgets.no_budgets_yet') : t('budgets.no_matching_budgets')}
          description={budgetsV2.length === 0 ? t('budgets.create_first_desc') : t('budgets.no_matching_desc')}
          action={budgetsV2.length === 0 ? <button onClick={openAdd} className="btn-primary text-xs !px-4 !py-2">{t('budgets.create_first_budget')}</button> : undefined}
        />
      )}

      <div className="space-y-2 mb-6">
        {filtered.map((b) => {
          const pct = b.amount > 0 ? Math.min((b.spent / b.amount) * 100, 100) : 0
          const cat = budgetCategories.find((c) => c.id === b.category)
          const isExceeded = b.amount > 0 && b.spent > b.amount
          const isWarning = b.amount > 0 && b.spent >= b.amount * 0.8 && b.spent <= b.amount
          return (
            <GlassCard key={b.id} className={isExceeded ? 'border-red-500/20' : isWarning ? 'border-amber-500/20' : ''}>
              <div className="flex items-center gap-3 mb-2">
                <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${isExceeded ? 'bg-red-500/10' : isWarning ? 'bg-amber-500/10' : 'bg-teal-500/10'}`}>
                  {cat ? <CategoryIcon icon={cat.icon} size={15} /> : <CircleDollarSign size={15} className={isExceeded ? 'text-red-400' : isWarning ? 'text-amber-400' : 'text-teal-400'} />}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <p className="text-xs font-medium truncate">{b.name}</p>
                    {isExceeded && <span className="text-[10px] text-red-400 font-medium">{t('budgets.status_exceeded')}</span>}
                    {isWarning && <span className="text-[10px] text-amber-400 font-medium">{t('budgets.status_warning')}</span>}
                    {b.active && b.period === 'monthly' && !isExceeded && !isWarning && PACE_STYLE[paceMap[b.category]] && (
                      <span className={`text-[10px] font-medium px-1.5 rounded-full ${PACE_STYLE[paceMap[b.category]]}`}>{t(`budgets.pace_${paceMap[b.category]}`)}</span>
                    )}
                    {!b.active && <span className="text-[10px] text-gray-500">{t('budgets.status_archived')}</span>}
                  </div>
                  <p className="text-[10px] text-gray-500 capitalize">{cat ? (cat.label && cat.id.startsWith('custom_') ? trLabel(cat.label) : t(`budgets.category_${cat.id}`)) : b.category} · {b.period ? t(`budgets.${b.period}`) : ''}</p>
                </div>
                <div className="text-right">
                  <p className="text-xs font-semibold tabular-nums">{formatCurrency(b.spent)}</p>
                  <p className="text-[10px] text-gray-600">{t('budgets.of')} {formatCurrency(b.amount)}</p>
                </div>
              </div>
              <div className="w-full h-1.5 rounded-full bg-matte-200 overflow-hidden">
                <div className={`h-full rounded-full transition-all ${isExceeded ? 'bg-gradient-to-r from-red-500 to-red-400' : isWarning ? 'bg-gradient-to-r from-amber-500 to-yellow-400' : 'bg-gradient-to-r from-teal-500 to-emerald-400'}`} style={{ width: `${pct}%` }} />
              </div>
              <div className="flex justify-between mt-1">
                <span className="text-[10px] text-gray-600">{t('budgets.percent_spent', { pct: Math.round(pct) })}</span>
                <span className={`text-[10px] ${isExceeded ? 'text-red-400' : 'text-gray-600'}`}>{t('budgets.left', { amount: formatCurrency(Math.max(0, b.remaining)) })}</span>
              </div>

              <div className="flex gap-2 mt-2 pt-2 border-t border-white/[0.06]">
                <button onClick={() => openEdit(b)} className="flex-1 bg-white/[0.05] hover:bg-white/[0.1] text-gray-400 hover:text-gray-200 text-[10px] font-semibold py-1.5 rounded-lg transition-all flex items-center justify-center gap-1">
                  <Edit3 size={11} /> {t('budgets.edit')}
                </button>
                {b.active ? (
                  <button onClick={() => setArchiveTarget(b)} className="flex-1 bg-white/[0.05] hover:bg-amber-500/10 text-gray-400 hover:text-amber-400 text-[10px] font-semibold py-1.5 rounded-lg transition-all flex items-center justify-center gap-1">
                    <Archive size={11} /> {t('budgets.archive')}
                  </button>
                ) : (
                  <button onClick={() => { reactivateBudgetV2(b.id); addToast(t('budgets.reactivated_toast'), 'success') }} className="flex-1 bg-white/[0.05] hover:bg-teal-500/10 text-gray-400 hover:text-teal-400 text-[10px] font-semibold py-1.5 rounded-lg transition-all flex items-center justify-center gap-1">
                    <RotateCcw size={11} /> {t('budgets.reactivate_button')}
                  </button>
                )}
                <button onClick={() => setDeleteTarget(b)} className="flex-1 bg-white/[0.05] hover:bg-red-500/10 text-gray-400 hover:text-red-400 text-[10px] font-semibold py-1.5 rounded-lg transition-all flex items-center justify-center gap-1">
                  <Trash2 size={11} /> {t('budgets.delete_button')}
                </button>
              </div>
            </GlassCard>
          )
        })}
      </div>

      <ConfirmationModal
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => { deleteBudgetV2(deleteTarget.id); addToast(t('budgets.deleted_toast'), 'info'); setDeleteTarget(null) }}
        title={t('budgets.delete_title')}
        description={t('budgets.delete_desc')}
        confirmLabel={t('budgets.delete_button')}
        cancelLabel={t('common.cancel')}
        danger
      />

      <ConfirmationModal
        open={!!archiveTarget}
        onClose={() => setArchiveTarget(null)}
        onConfirm={() => { archiveBudgetV2(archiveTarget.id); addToast(t('budgets.archived_toast'), 'info'); setArchiveTarget(null) }}
        title={t('budgets.archive_title')}
        description={t('budgets.archive_desc')}
        confirmLabel={t('budgets.archive')}
        cancelLabel={t('common.cancel')}
      />
    </div>
  )
}
