import { useState, useMemo } from 'react'
import { Target, CreditCard, BarChart3, Activity, Zap, Shield, AlertCircle, Sparkles, ChevronRight } from 'lucide-react'
import { useFinance } from '../hooks/useFinance'
import { useTranslation, tr, trLabel } from '../i18n'
import { formatCurrency } from '../utils/helpers'
import {
  forecastCashflow, forecastGoal, getGoalHealthScore, getGoalRecommendations,
  forecastEmiPayoff, forecastWealth, getOverspendingDetection,
  calculateRetirement, getEmergencyFundFromTransactions,
  generateForecastRecommendations, simulateScenario, getBestScenarioLever,
} from '../utils/forecastEngine'
import GlassCard from '../components/GlassCard'
import EmptyState from '../components/EmptyState'

const TABS = [
  { id: 'cashflow', label: 'Cashflow', icon: Activity },
  { id: 'goals', label: 'Goals', icon: Target },
  { id: 'emi', label: 'EMI', icon: CreditCard },
  { id: 'wealth', label: 'Wealth', icon: BarChart3 },
  { id: 'retirement', label: 'Retirement', icon: Shield },
  { id: 'scenarios', label: 'Scenarios', icon: Zap },
]

function StatBox({ label, value, color = 'text-white', sub }) {
  return (
    <div className="bg-white/[0.04] rounded-xl p-3 flex-1 min-w-0">
      <p className="text-[10px] text-gray-500 mb-0.5">{trLabel(label)}</p>
      <p className={`text-lg font-bold tabular-nums ${color}`}>{value}</p>
      {sub && <p className="text-[10px] text-gray-600 mt-0.5">{sub}</p>}
    </div>
  )
}

function ProgressBar({ value, max = 100, color = 'bg-neon', label }) {
  const pct = Math.min(100, (value / max) * 100)
  return (
    <div className="w-full">
      {label && <div className="flex justify-between text-[10px] text-gray-500 mb-1"><span>{label}</span><span>{Math.round(pct)}%</span></div>}
      <div className="w-full h-2 bg-matte-200 rounded-full overflow-hidden">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

/* ═══ Cashflow Tab ═══ */

function CashflowTab({ transactions, recurring, emis, debts, budgets }) {
  const forecast = useMemo(() => forecastCashflow({ transactions, recurring, emis, debts, budgets }), [transactions, recurring, emis, debts, budgets])

  if (!forecast) return <EmptyState title={tr('ui.no_data')} description={tr('ui.add_transactions_to_see_cashflow_forecasts')} />

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2">
        <StatBox label={tr('ui.current_balance')} value={formatCurrency(forecast.currentBalance)} color={forecast.currentBalance >= 0 ? 'text-neon' : 'text-red-400'} />
        <StatBox label={tr('ui.90d_projected')} value={formatCurrency(forecast.projectedBalance)} color={forecast.projectedBalance >= 0 ? 'text-neon' : 'text-red-400'} />
        <StatBox label={tr('ui.confidence')} value={`${forecast.confidenceScore}%`} color={forecast.confidenceScore >= 60 ? 'text-neon' : 'text-amber-400'} />
      </div>

      <GlassCard>
        <h3 className="text-xs font-semibold text-gray-300 mb-3">{tr('ui.cashflow_scenarios_90_days')}</h3>
        <div className="space-y-2">
          {['bestCase', 'expectedCase', 'worstCase'].map((sc) => {
            const p = forecast.scenarios[sc]
            const p90 = p?.find((x) => x.periodDays === 90)
            if (!p90) return null
            const labels = { bestCase: 'Best Case', expectedCase: 'Expected', worstCase: 'Worst Case' }
            const colors = { bestCase: 'text-neon', expectedCase: 'text-white', worstCase: 'text-red-400' }
            const bars = { bestCase: 'bg-neon', expectedCase: 'bg-blue-400', worstCase: 'bg-red-400' }
            const maxVal = Math.max(1, ...['bestCase', 'expectedCase', 'worstCase'].map((s) => forecast.scenarios[s]?.find((x) => x.periodDays === 90)?.balance || 1))
            const pct = Math.max(0, (p90.balance / maxVal) * 100)
            return (
              <div key={sc} className="flex items-center gap-3">
                <span className="text-[10px] w-20 text-gray-500 shrink-0">{trLabel(labels[sc])}</span>
                <div className="flex-1 h-3 bg-matte-200 rounded-full overflow-hidden">
                  <div className={`h-full rounded-full ${bars[sc]} opacity-70`} style={{ width: `${pct}%` }} />
                </div>
                <span className={`text-[10px] font-semibold w-24 text-right tabular-nums ${colors[sc]}`}>{formatCurrency(p90.balance)}</span>
              </div>
            )
          })}
        </div>
      </GlassCard>

      <GlassCard>
        <h3 className="text-xs font-semibold text-gray-300 mb-3">{tr('ui.period_breakdown')}</h3>
        <div className="space-y-3">
          {forecast.periods.map((p) => (
            <div key={p.periodDays} className="bg-white/[0.03] rounded-lg p-2.5">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-semibold text-white">{p.periodLabel}</span>
                <span className={`text-xs font-bold tabular-nums ${p.expectedCase.projectedBalance >= 0 ? 'text-neon' : 'text-red-400'}`}>
                  {formatCurrency(p.expectedCase.projectedBalance)}
                </span>
              </div>
              <div className="flex gap-2 text-[10px] text-gray-500">
                <span>{tr('ui.income')} {formatCurrency(p.expectedCase.projectedIncome)}</span>
                <span>{tr('ui.exp')} {formatCurrency(p.expectedCase.projectedExpenses)}</span>
                <span>{tr('ui.savings')} {formatCurrency(p.expectedCase.projectedSavings)}</span>
              </div>
            </div>
          ))}
        </div>
      </GlassCard>

      {forecast.lowCashAlerts.length > 0 && (
        <div className="space-y-2">
          {forecast.lowCashAlerts.map((alert, i) => (
            <div key={i} className="flex items-start gap-2 p-2.5 bg-red-500/10 border border-red-500/20 rounded-xl">
              <AlertCircle size={14} className="text-red-400 shrink-0 mt-0.5" />
              <p className="text-[11px] text-red-300">{trLabel(alert)}</p>
            </div>
          ))}
        </div>
      )}

      <GlassCard>
        <h3 className="text-xs font-semibold text-gray-300 mb-2">{tr('ui.month_end_prediction')}</h3>
        <p className="text-2xl font-bold text-gradient-brand">{formatCurrency(forecast.predictedMonthEndBalance)}</p>
        <p className="text-[10px] text-gray-500 mt-1">{tr('ui.expected_balance_at_month_end')}</p>
      </GlassCard>
    </div>
  )
}

/* ═══ Goals Tab ═══ */

function GoalsTab({ goals, transactions }) {
  const forecasts = useMemo(() => goals.map((g) => ({ goal: g, forecast: forecastGoal(g), health: getGoalHealthScore(g), recs: getGoalRecommendations(g, transactions) })), [goals, transactions])

  if (goals.length === 0) return <EmptyState title={tr('ui.no_goals')} description={tr('ui.create_goals_to_see_forecasts')} />

  return (
    <div className="space-y-4">
      {forecasts.map(({ goal, forecast: f, health, recs }) => (
        <GlassCard key={goal.id}>
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-xs font-semibold text-white">{goal.name}</h3>
            <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
              health.status === 'on_track' ? 'bg-neon/10 text-neon' :
              health.status === 'slightly_delayed' ? 'bg-amber-500/10 text-amber-400' :
              health.status === 'high_risk' ? 'bg-orange-500/10 text-orange-400' :
              'bg-red-500/10 text-red-400'
            }`}>
              {trLabel(health.level)}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 mb-3">
            <StatBox label={tr('ui.target')} value={formatCurrency(goal.target)} />
            <StatBox label={tr('ui.saved')} value={formatCurrency(goal.saved)} />
            <StatBox label={tr('ui.monthly')} value={formatCurrency(goal.monthlyContribution)} />
          </div>

          <ProgressBar value={f?.progress || 0} color="bg-gradient-to-r from-purple-500 to-neon" label={tr('ui.progress')} />

          {f && !f.isAchieved && (
            <div className="mt-3 p-2 bg-white/[0.03] rounded-lg">
              <p className="text-[10px] text-gray-500">
                {tr('ui.target_date')} <span className="text-white font-medium">{f.targetLabel}</span>
                {f.monthsToGoal !== null && ` (${tr('ui.n_months', { n: f.monthsToGoal })})`}
              </p>
              <p className="text-[10px] text-gray-500">{tr('ui.remaining')} <span className="text-white font-medium">{formatCurrency(f.remaining)}</span></p>
            </div>
          )}

          {f?.isAchieved && (
            <div className="mt-2 text-[10px] text-neon font-medium">{tr('ui.goal_achieved')}</div>
          )}

          {recs.length > 0 && (
            <div className="mt-2 space-y-1">
              {recs.map((r, i) => (
                <p key={i} className="text-[10px] text-amber-400 flex items-start gap-1">
                  <span>•</span> {r}
                </p>
              ))}
            </div>
          )}
        </GlassCard>
      ))}
    </div>
  )
}

/* ═══ EMI Tab ═══ */

function EmiTab({ emis }) {
  const activeEmis = useMemo(() => emis.filter((e) => e.status === 'active'), [emis])
  const [extraAmounts, setExtraAmounts] = useState({})

  const handleExtraChange = (id, value) => {
    setExtraAmounts((prev) => ({ ...prev, [id]: Math.max(0, parseInt(value) || 0) }))
  }

  const forecasts = useMemo(() => activeEmis.map((emi) => ({
    emi,
    forecast: forecastEmiPayoff(emi, extraAmounts[emi.id] || 0),
  })), [activeEmis, extraAmounts])

  if (activeEmis.length === 0) return <EmptyState title={tr('ui.no_active_emis')} description={tr('ui.add_emis_to_see_payoff_forecasts')} />

  return (
    <div className="space-y-4">
      {forecasts.map(({ emi, forecast: f }) => {
        if (!f) return null
        return (
          <GlassCard key={emi.id}>
            <h3 className="text-xs font-semibold text-white mb-3">{f.loanName}</h3>

            <div className="grid grid-cols-2 gap-2 mb-3">
              <StatBox label={tr('ui.remaining')} value={formatCurrency(emi.remainingAmount || 0)} />
              <StatBox label={tr('ui.monthly_emi')} value={formatCurrency(emi.emiAmount || emi.amount || 0)} />
            </div>

            <div className="p-2.5 bg-neon/5 border border-neon/10 rounded-lg mb-3">
              <p className="text-[10px] text-gray-500 mb-1">{tr('ui.current_pace_closure')} <span className="text-white font-medium">{f.current.closureLabel}</span></p>
              <p className="text-[10px] text-gray-500">{tr('ui.interest_payable')} <span className="text-red-400 font-medium">{formatCurrency(f.current.totalInterest)}</span></p>
            </div>

            {f.accelerated && (
              <div className="p-2.5 bg-amber-500/5 border border-amber-500/10 rounded-lg mb-3">
                <p className="text-[10px] text-gray-500 mb-1">
                  {tr('ui.accelerated_extra')}{f.accelerated.extraMonthly.toLocaleString()}{tr('ui.mo_closure')} <span className="text-neon font-medium">{f.accelerated.closureLabel}</span>
                </p>
                <p className="text-[10px] text-gray-500">{tr('ui.interest_saved')} <span className="text-neon font-medium">{formatCurrency(f.interestSaved)}</span></p>
                <p className="text-[10px] text-gray-500">{tr('ui.months_saved')} <span className="text-neon font-medium">{f.monthsSaved} {tr('ui.months')}</span></p>
              </div>
            )}

            <div className="flex items-center gap-2">
              <label className="text-[10px] text-gray-500 shrink-0">{tr('ui.extra_mo')}</label>
              <input
                type="number"
                min={0}
                step={100}
                value={extraAmounts[emi.id] || ''}
                onChange={(e) => handleExtraChange(emi.id, e.target.value)}
                className="flex-1 bg-matte-200 border border-glass-border rounded-lg px-2 py-1.5 text-xs text-white outline-none focus:border-neon/50"
                placeholder="0"
              />
            </div>
          </GlassCard>
        )
      })}
    </div>
  )
}

/* ═══ Wealth Tab ═══ */

function WealthTab({ wealthAssets, accounts, transactions, debts, emis }) {
  const [model, setModel] = useState('balanced')
  const forecast = useMemo(() => forecastWealth({ wealthAssets, accounts, transactions, debts, emis, model }), [wealthAssets, accounts, transactions, debts, emis, model])

  const models = [
    { id: 'conservative', label: 'Conservative' },
    { id: 'balanced', label: 'Balanced' },
    { id: 'aggressive', label: 'Aggressive' },
  ]

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2 mb-3">
        {models.map((m) => (
          <button
            key={m.id}
            onClick={() => setModel(m.id)}
            className={`text-[10px] font-medium py-1.5 px-2 rounded-lg border transition-colors ${
              model === m.id ? 'bg-neon/10 border-neon/30 text-neon' : 'bg-white/[0.03] border-glass-border text-gray-500'
            }`}
          >
            {trLabel(m.label)}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <StatBox label={tr('ui.current_net_worth')} value={formatCurrency(forecast.currentNetWorth)} color={forecast.currentNetWorth >= 0 ? 'text-neon' : 'text-red-400'} />
        <StatBox label={tr('ui.assets')} value={formatCurrency(forecast.currentAssets)} color="text-neon" />
        <StatBox label={tr('ui.liabilities')} value={formatCurrency(forecast.currentLiabilities)} color="text-red-400" />
        <StatBox label={tr('ui.model')} value={model.charAt(0).toUpperCase() + model.slice(1)} color="text-amber-400" />
      </div>

      <GlassCard>
        <h3 className="text-xs font-semibold text-gray-300 mb-3">{tr('ui.net_worth_forecast')}</h3>
        <div className="space-y-2">
          {forecast.periods.map((p) => (
            <div key={p.periodDays} className="flex items-center justify-between py-1.5">
              <span className="text-xs text-gray-500">{p.periodLabel}</span>
              <div className="flex-1 mx-3">
                <div className="h-2 bg-matte-200 rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-neon to-amber-400"
                    style={{ width: `${Math.max(0, (p.projectedNetWorth / Math.max(1, forecast.periods[forecast.periods.length - 1]?.projectedNetWorth)) * 100)}%` }}
                  />
                </div>
              </div>
              <span className={`text-xs font-semibold tabular-nums ${p.projectedNetWorth >= 0 ? 'text-neon' : 'text-red-400'}`}>
                {formatCurrency(p.projectedNetWorth)}
              </span>
            </div>
          ))}
        </div>
      </GlassCard>
    </div>
  )
}

/* ═══ Retirement Tab ═══ */

function RetirementTab({ transactions }) {
  const monthly = useMemo(() => {
    const now = new Date()
    const txs = transactions.filter((t) => {
      const d = new Date(t.date)
      return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear()
    })
    return {
      income: txs.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0),
      expense: txs.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0),
    }
  }, [transactions])

  const [age, setAge] = useState(30)
  const [retAge, setRetAge] = useState(60)
  const [monthlyInv, setMonthlyInv] = useState(Math.round(monthly.income * 0.1))
  const [returnRate, setReturnRate] = useState(8)
  const totalIncome = transactions.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0)
  const totalExpense = transactions.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0)
  const currentSavings = Math.max(0, totalIncome - totalExpense)

  const retirement = useMemo(() => calculateRetirement({
    currentAge: age,
    retirementAge: retAge,
    monthlyInvestment: monthlyInv,
    currentSavings,
    expectedReturn: returnRate,
  }), [age, retAge, monthlyInv, currentSavings, returnRate])

  return (
    <div className="space-y-4">
      <GlassCard>
        <h3 className="text-xs font-semibold text-gray-300 mb-3">{tr('ui.your_inputs')}</h3>
        <div className="space-y-3">
          <div>
            <label className="text-[10px] text-gray-500 block mb-1">{tr('ui.current_age')} {age}</label>
            <input type="range" min={18} max={70} value={age} onChange={(e) => setAge(parseInt(e.target.value))} className="w-full accent-neon" />
          </div>
          <div>
            <label className="text-[10px] text-gray-500 block mb-1">{tr('ui.retirement_age')} {retAge}</label>
            <input type="range" min={age + 1} max={80} value={retAge} onChange={(e) => setRetAge(parseInt(e.target.value))} className="w-full accent-neon" />
          </div>
          <div>
            <label className="text-[10px] text-gray-500 block mb-1">{tr('ui.monthly_investment')}</label>
            <input type="number" value={monthlyInv} onChange={(e) => setMonthlyInv(Math.max(0, parseInt(e.target.value) || 0))} className="w-full bg-matte-200 border border-glass-border rounded-lg px-3 py-1.5 text-xs text-white outline-none focus:border-neon/50" />
          </div>
          <div>
            <label className="text-[10px] text-gray-500 block mb-1">{tr('ui.expected_return')} {returnRate}%</label>
            <input type="range" min={1} max={20} step={0.5} value={returnRate} onChange={(e) => setReturnRate(parseFloat(e.target.value))} className="w-full accent-neon" />
          </div>
        </div>
      </GlassCard>

      <GlassCard>
        <h3 className="text-xs font-semibold text-gray-300 mb-3">{tr('ui.retirement_forecast')}</h3>
        <div className="grid grid-cols-2 gap-2 mb-3">
          <StatBox label={tr('ui.retirement_corpus')} value={formatCurrency(retirement.retirementCorpus)} color="text-neon" />
          <StatBox label={tr('ui.monthly_income')} value={formatCurrency(retirement.monthlyRetirementIncome)} color="text-amber-400" />
        </div>

        <ProgressBar
          value={retirement.readinessScore}
          color={retirement.readinessScore >= 75 ? 'bg-neon' : retirement.readinessScore >= 50 ? 'bg-amber-400' : 'bg-red-400'}
          label={`${tr('ui.readiness')}: ${trLabel(retirement.readinessLevel)}`}
        />

        <div className="grid grid-cols-3 gap-2 mt-3">
          <StatBox label={tr('ui.years_to_retire')} value={retirement.yearsToRetirement.toString()} />
          <StatBox label={tr('ui.target_monthly')} value={formatCurrency(retirement.targetMonthlyIncome)} />
          <StatBox label={tr('ui.current_savings')} value={formatCurrency(currentSavings)} />
        </div>
      </GlassCard>
    </div>
  )
}

/* ═══ Scenarios Tab ═══ */

function ScenariosTab({ transactions, goals, emis, debts, budgets }) {
  const [salaryInc, setSalaryInc] = useState(0)
  const [emiRed, setEmiRed] = useState(0)
  const [savingsInc, setSavingsInc] = useState(0)
  const [expenseCut, setExpenseCut] = useState(0)
  const [lumpSum, setLumpSum] = useState(0)

  const scenario = useMemo(() => ({
    salaryIncrease: salaryInc,
    emiReduction: emiRed,
    savingsIncrease: savingsInc,
    expenseReduction: expenseCut,
    lumpSum,
  }), [salaryInc, emiRed, savingsInc, expenseCut, lumpSum])

  const result = useMemo(() => simulateScenario(transactions, scenario), [transactions, scenario])

  const bestLever = useMemo(() => getBestScenarioLever(transactions), [transactions])

  const forecastRecs = useMemo(() => generateForecastRecommendations({ transactions, goals, emis, debts, budgets }), [transactions, goals, emis, debts, budgets])

  return (
    <div className="space-y-4">
      <GlassCard>
        <h3 className="text-xs font-semibold text-gray-300 mb-3">{tr('ui.what_if_simulator')}</h3>
        <div className="space-y-3">
          <div>
            <label className="text-[10px] text-gray-500 block mb-1">{tr('ui.salary_increase')} {salaryInc}%</label>
            <input type="range" min={0} max={50} value={salaryInc} onChange={(e) => setSalaryInc(parseInt(e.target.value))} className="w-full accent-neon" />
          </div>
          <div>
            <label className="text-[10px] text-gray-500 block mb-1">{tr('ui.emi_reduction')}{emiRed.toLocaleString()}</label>
            <input type="range" min={0} max={20000} step={500} value={emiRed} onChange={(e) => setEmiRed(parseInt(e.target.value))} className="w-full accent-neon" />
          </div>
          <div>
            <label className="text-[10px] text-gray-500 block mb-1">{tr('ui.extra_savings_mo')}{savingsInc.toLocaleString()}</label>
            <input type="range" min={0} max={20000} step={500} value={savingsInc} onChange={(e) => setSavingsInc(parseInt(e.target.value))} className="w-full accent-neon" />
          </div>
          <div>
            <label className="text-[10px] text-gray-500 block mb-1">{tr('ui.expense_cut_mo')}{expenseCut.toLocaleString()}</label>
            <input type="range" min={0} max={20000} step={500} value={expenseCut} onChange={(e) => setExpenseCut(parseInt(e.target.value))} className="w-full accent-neon" />
          </div>
          <div>
            <label className="text-[10px] text-gray-500 block mb-1">{tr('ui.one_time_lump_sum')}{lumpSum.toLocaleString()}</label>
            <input type="range" min={0} max={1000000} step={10000} value={lumpSum} onChange={(e) => setLumpSum(parseInt(e.target.value))} className="w-full accent-neon" />
          </div>
        </div>
      </GlassCard>

      <GlassCard>
        <h3 className="text-xs font-semibold text-gray-300 mb-3">{tr('ui.simulation_result')}</h3>
        <p className="text-sm text-white mb-3">{trLabel(result.summary)}</p>
        <div className="grid grid-cols-3 gap-2 mb-3">
          <StatBox label={tr('ui.monthly_surplus')} value={formatCurrency(result.monthlySurplus)} color={result.monthlySurplus >= 0 ? 'text-neon' : 'text-red-400'} />
          <StatBox label={tr('ui.annual_savings')} value={formatCurrency(result.annualSavings)} color="text-neon" />
          <StatBox label={tr('ui.current_balance')} value={formatCurrency(result.currentBalance)} />
        </div>

        {result.improvement !== 0 && (
          <div className="p-2.5 rounded-lg bg-blue-500/5 border border-blue-500/10 text-[10px] mb-3">
            <span className="text-gray-400">{tr('ui.vs_baseline_current_surplus')} </span>
            <span className={`font-bold ${result.improvement > 0 ? 'text-neon' : 'text-red-400'}`}>
              {result.improvement > 0 ? '+' : ''}{formatCurrency(result.improvement)}{tr('ui.mo')}
            </span>
          </div>
        )}

        <h4 className="text-[10px] font-semibold text-gray-500 mb-2">{tr('ui.period_projections')}</h4>
        <div className="space-y-1.5">
          {result.periods.map((p) => (
            <div key={p.periodDays} className="flex items-center justify-between text-[10px]">
              <span className="text-gray-500">{p.periodLabel}</span>
              <span className={`font-semibold tabular-nums ${p.projectedBalance >= 0 ? 'text-neon' : 'text-red-400'}`}>
                {formatCurrency(p.projectedBalance)}
              </span>
            </div>
          ))}
        </div>
      </GlassCard>

      {bestLever && (
        <GlassCard>
          <h3 className="text-xs font-semibold text-gray-300 mb-3 flex items-center gap-1.5">
            <Sparkles size={12} className="text-amber-400" /> {tr('ui.best_single_action')}
          </h3>
          <div className="p-2.5 rounded-lg bg-white/[0.03] border border-white/5 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-white">{trLabel(bestLever.label)}</p>
              <p className="text-[10px] text-gray-500">
                +{formatCurrency(bestLever.gain)}{tr('ui.yr_vs_current_monthly_surplus')} {formatCurrency(bestLever.monthlySurplus)}
              </p>
            </div>
            <span className="text-[10px] font-bold text-neon">{tr('ui.best')}</span>
          </div>
        </GlassCard>
      )}

      {forecastRecs.length > 0 && (
        <GlassCard>
          <h3 className="text-xs font-semibold text-gray-300 mb-3 flex items-center gap-1.5">
            <Zap size={12} className="text-amber-400" /> {tr('ui.recommendations')}
          </h3>
          <div className="space-y-2">
            {forecastRecs.map((r, i) => (
              <div key={i} className={`p-2 rounded-lg text-[10px] ${
                r.impact === 'high' ? 'bg-amber-500/5 border border-amber-500/10' : 'bg-white/[0.03]'
              }`}>
                <span className={r.impact === 'high' ? 'text-amber-300' : 'text-gray-400'}>{trLabel(r.text)}</span>
              </div>
            ))}
          </div>
        </GlassCard>
      )}
    </div>
  )
}

/* ═══ Main Page ═══ */

export default function ForecastCenterPage({ onNavigate }) {
  const { t } = useTranslation()
  const [activeTab, setActiveTab] = useState('cashflow')
  const {
    transactions, recurring, emis, debts, budgets, goals,
    wealthAssets, accounts,
  } = useFinance()

  const ef = useMemo(() => getEmergencyFundFromTransactions(transactions, 0), [transactions])

  const budgetRiskAlerts = useMemo(() => getOverspendingDetection(transactions, budgets), [transactions, budgets])

  return (
    <div className="p-4 max-w-lg mx-auto pb-24">
      <div className="mb-4">
        <h1 className="text-lg font-bold text-white">{tr('ui.forecast_center')}</h1>
        <p className="text-[10px] text-gray-500">{tr('ui.financial_prediction_and_planning_engine')}</p>
      </div>

      <button onClick={() => onNavigate?.('cash-flow-forecast')} className="w-full min-h-[44px] mb-4 px-4 rounded-xl bg-white/[0.05] flex items-center justify-between text-sm">
        {t('cashflow.title')} <ChevronRight size={16} className="text-gray-500" />
      </button>

      {/* Emergency Fund Summary */}
      <GlassCard className="mb-4">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-xs font-semibold text-gray-300 flex items-center gap-1.5">
            <Shield size={12} className="text-neon" /> {tr('ui.emergency_fund')}
          </h3>
          <span className={`text-[10px] px-2 py-0.5 rounded-full ${
            ef.status === 'fully_funded' ? 'bg-neon/10 text-neon' :
            ef.status === 'partially_funded' ? 'bg-amber-500/10 text-amber-400' :
            'bg-red-500/10 text-red-400'
          }`}>{trLabel(ef.statusLabel)}</span>
        </div>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div>
            <p className="text-lg font-bold text-white tabular-nums">{formatCurrency(ef.recommendedFund)}</p>
            <p className="text-[10px] text-gray-500">{tr('ui.recommended')}</p>
          </div>
          <div>
            <p className="text-lg font-bold text-white tabular-nums">{formatCurrency(ef.currentCoverage)}</p>
            <p className="text-[10px] text-gray-500">{tr('ui.current')}</p>
          </div>
          <div>
            <p className={`text-lg font-bold tabular-nums ${ef.gap > 0 ? 'text-red-400' : 'text-neon'}`}>
              {ef.gap > 0 ? formatCurrency(ef.gap) : '✔'}
            </p>
            <p className="text-[10px] text-gray-500">{ef.gap > 0 ? tr('ui.gap') : tr('ui.funded')}</p>
          </div>
        </div>
        <ProgressBar value={ef.coveragePercent} color={ef.coveragePercent >= 100 ? 'bg-neon' : ef.coveragePercent >= 50 ? 'bg-amber-400' : 'bg-red-400'} label={tr('ui.coverage_months', { a: ef.monthsCovered, b: ef.monthsToCover })} />
      </GlassCard>

      {/* Budget Risk Alerts */}
      {budgetRiskAlerts.length > 0 && (
        <div className="mb-4 space-y-2">
          {budgetRiskAlerts.slice(0, 3).map((alert) => (
            <div key={alert.categoryId} className="flex items-start gap-2 p-2.5 bg-amber-500/10 border border-amber-500/20 rounded-xl">
              <AlertCircle size={14} className="text-amber-400 shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <p className="text-[10px] font-medium text-amber-300">{trLabel(alert.categoryId)} {tr('ui.budget_at')} {alert.breachProbability}{tr('ui.risk')}</p>
                <p className="text-[9px] text-gray-500">{formatCurrency(alert.currentSpend)} {tr('ui.of')} {formatCurrency(alert.budget)} {tr('ui.projected')} {formatCurrency(alert.projectedTotal)}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 mb-4 overflow-x-auto pb-1">
        {TABS.map((tab) => {
          const Icon = tab.icon
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[10px] font-medium whitespace-nowrap transition-colors ${
                activeTab === tab.id ? 'bg-neon/10 text-neon border border-neon/20' : 'bg-white/[0.03] text-gray-500 border border-transparent'
              }`}
            >
              <Icon size={12} />
              {trLabel(tab.label)}
            </button>
          )
        })}
      </div>

      {/* Tab Content */}
      {activeTab === 'cashflow' && <CashflowTab transactions={transactions} recurring={recurring} emis={emis} debts={debts} budgets={budgets} />}
      {activeTab === 'goals' && <GoalsTab goals={goals} transactions={transactions} />}
      {activeTab === 'emi' && <EmiTab emis={emis} />}
      {activeTab === 'wealth' && <WealthTab wealthAssets={wealthAssets} accounts={accounts} transactions={transactions} debts={debts} emis={emis} />}
      {activeTab === 'retirement' && <RetirementTab transactions={transactions} />}
      {activeTab === 'scenarios' && <ScenariosTab transactions={transactions} goals={goals} emis={emis} debts={debts} budgets={budgets} />}
    </div>
  )
}
