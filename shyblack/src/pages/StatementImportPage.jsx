import { useState, useRef, useCallback } from 'react'
import { Upload, FileText, CheckCircle2, AlertTriangle, MessageSquareText, BookOpenText, ArrowLeft, ScanSearch, Lock, X } from 'lucide-react'
import { useFinance } from '../hooks/useFinance'
import { useToast } from '../components/Toast'
import { useTranslation, tr } from '../i18n'
import GlassCard from '../components/GlassCard'
import { formatInCurrency, getCurrencySettings, getBaseCurrencyCode } from '../utils/multiCurrency'
import {
  parseUpiSms, parseSmsBackupXml, parseBankStatementText, extractPdfSmart,
  dedupeStatementTransactionsSmart, normalizeStatementTransaction, isPdfPasswordError,
} from '../utils/statementImport'
import { toDateStr } from '../utils/dates'

const SOURCES = ['bank_pdf', 'upi_sms', 'sms_backup']
const PREVIEW_COUNT = 30

export default function StatementImportPage({ onNavigate }) {
  const { t } = useTranslation()
  const { transactions, addTransactionsBulk } = useFinance()
  const { addToast } = useToast()
  const fileInputRef = useRef(null)

  const [source, setSource] = useState(SOURCES[0])
  const [text, setText] = useState('')
  const [fileName, setFileName] = useState('')
  const [importing, setImporting] = useState(false)
  const [parsed, setParsed] = useState([])
  const [duplicates, setDuplicates] = useState(0)
  const [ocrUsed, setOcrUsed] = useState(false)
  const [ocrProgress, setOcrProgress] = useState(null)

  const [locked, setLocked] = useState(null)
  const [password, setPassword] = useState('')
  const [reading, setReading] = useState(false)
  const [showAll, setShowAll] = useState(false)

  const baseCurrency = getBaseCurrencyCode()
  const multiSettings = getCurrencySettings()

  const parseCurrentText = useCallback((src, txt) => {
    if (!txt || !txt.trim()) {
      setParsed([])
      setDuplicates(0)
      return
    }
    const raw = src === 'upi_sms'
      ? parseUpiSms(txt)
      : src === 'sms_backup'
        ? parseSmsBackupXml(txt, { fallbackDate: toDateStr() })
        : parseBankStatementText(txt, { fallbackDate: toDateStr() })
    const deduped = dedupeStatementTransactionsSmart(raw, transactions)
    setParsed(deduped.result)
    setDuplicates(deduped.duplicates)
  }, [transactions])

  const flipEntry = (index) => setParsed((list) => list.map((p, i) => (i === index
    ? { ...p, type: p.type === 'income' ? 'expense' : 'income', uncertain: false }
    : p)))
  const skipEntry = (index) => setParsed((list) => list.filter((_, i) => i !== index))

  const resetFile = () => {
    setParsed([]); setText(''); setFileName(''); setDuplicates(0)
    setOcrUsed(false); setOcrProgress(null); setLocked(null); setPassword(''); setShowAll(false)
  }

  const handleFile = useCallback(async (file, pdfPassword) => {
    if (!file) return
    setShowAll(false)
    if (source === 'bank_pdf' && /\.pdf$/i.test(file.name)) {
      setOcrUsed(false)
      setOcrProgress(null)
      setReading(true)
      try {
        const buf = await file.arrayBuffer()
        const { text: pdfText, ocrUsed: usedOcr, offline } = await extractPdfSmart(buf, (p, label) => {
          setOcrProgress(label ? `OCR ${Math.round(p * 100)}% — ${label}` : `OCR ${Math.round(p * 100)}%`)
        }, { password: pdfPassword })
        setLocked(null)
        setPassword('')
        setOcrUsed(usedOcr)
        if (offline) {
          addToast(t('statement_import.ocr_offline'), 'warning')
          return
        }
        if (!pdfText.trim()) {
          addToast(t('statement_import.no_text_pdf'), 'warning')
          return
        }
        setText(pdfText)
        setFileName(file.name)
        await parseCurrentText('bank_pdf', pdfText)
        return
      } catch (err) {
        if (isPdfPasswordError(err)) {
          setLocked({ file, wrong: !!pdfPassword })
          return
        }
        addToast(t('statement_import.pdf_error'), 'error')
        return
      } finally {
        setReading(false)
        setOcrProgress(null)
      }
    }
    const reader = new FileReader()
    reader.onload = (ev) => {
      const txt = ev.target.result
      setText(txt)
      setFileName(file.name)
      parseCurrentText(source, txt)
    }
    reader.readAsText(file)
  }, [source, parseCurrentText, addToast, t])

  const handleImport = useCallback(() => {
    if (!parsed.length) return
    setImporting(true)
    try {
      const final = parsed.map((p) => normalizeStatementTransaction(p, {
        merchant: p.bank && p.bank !== 'UPI' ? p.bank : undefined,
      }))
      const withRules = addTransactionsBulk(final)
      addToast(t('statement_import.import_success', { count: withRules.length }), 'success', 4000)
      setParsed([])
      setText('')
      setFileName('')
      onNavigate?.('history')
    } catch (err) {
      addToast(err?.message || t('statement_import.import_failed'), 'error')
    }
    setImporting(false)
  }, [parsed, addTransactionsBulk, addToast, t, onNavigate])

  const checkCount = parsed.filter((p) => p.uncertain).length
  const visible = showAll ? parsed : parsed.slice(0, PREVIEW_COUNT)

  return (
    <div className="p-4 max-w-lg mx-auto animate-fade-in pb-24">
      <div className="flex items-center gap-3 mb-5">
        <button onClick={() => onNavigate?.('settings')} className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-400 hover:text-white hover:bg-white/[0.05] transition-all" aria-label={tr('ui.back')}>
          <ArrowLeft size={18} />
        </button>
        <div>
          <h1 className="text-base font-bold">{t('statement_import.title')}</h1>
          <p className="text-[10px] text-gray-500">{t('statement_import.subtitle')}</p>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 mb-4">
        {SOURCES.map((s) => (
          <button
            key={s}
            onClick={() => { setSource(s); resetFile() }}
            className={`p-3 rounded-xl text-left transition-all ${source === s ? 'bg-neon/[0.08] border border-neon/40' : 'bg-white/[0.03] border border-transparent'}`}
          >
            {s === 'upi_sms' ? <MessageSquareText size={16} className="text-neon" /> : s === 'sms_backup' ? <FileText size={16} className="text-blue-400" /> : <BookOpenText size={16} className="text-amber-400" />}
            <p className="text-[11px] font-semibold mt-1.5">{t(`statement_import.${s}`)}</p>
          </button>
        ))}
      </div>

      <GlassCard className="mb-4 p-4 space-y-3">
        <button
          onClick={() => fileInputRef.current?.click()}
          className="w-full border-2 border-dashed border-white/10 rounded-xl py-6 flex flex-col items-center gap-2 hover:border-neon/50 transition-colors"
        >
          <Upload size={20} className="text-gray-500" />
          <span className="text-xs text-gray-400">{fileName || t('statement_import.pick_file')}</span>
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept={source === 'bank_pdf' ? '.pdf,.txt' : '.txt,.xml,.csv'}
          className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); e.target.value = '' }}
        />
        {reading && !ocrProgress && <p className="text-xs text-gray-400 animate-pulse">{t('statement_import.reading')}</p>}
        {locked && (
          <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (password) handleFile(locked.file, password) }}>
            <p className={`text-xs flex items-center gap-1.5 ${locked.wrong ? 'text-red-400' : 'text-amber-400'}`} role="alert">
              <Lock size={13} /> {t(locked.wrong ? 'statement_import.password_wrong' : 'statement_import.password_needed')}
            </p>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" autoFocus
              placeholder={t('statement_import.password_placeholder')} aria-label={t('statement_import.password_placeholder')} className="input-field w-full" />
            <p className="text-xs text-gray-400 leading-relaxed">{t('statement_import.password_hint')}</p>
            <button type="submit" disabled={!password || reading} className="btn-primary w-full text-sm disabled:opacity-50">{t('statement_import.unlock')}</button>
          </form>
        )}
        {source === 'upi_sms' && (
          <textarea
            value={text}
            onChange={(e) => { setText(e.target.value); parseCurrentText(source, e.target.value) }}
            placeholder={t('statement_import.sms_placeholder')}
            rows={6}
            className="input-field w-full text-xs font-mono"
          />
        )}
        {source === 'upi_sms' && (
          <p className="text-[10px] text-gray-500 leading-relaxed">
            {t('statement_import.upi_example')} {t('statement_import.other_bank_hint')}
          </p>
        )}
        {source === 'bank_pdf' && !locked && (
          <button onClick={() => onNavigate?.('csv-import')} className="text-xs text-gray-400 underline underline-offset-2">{t('statement_import.pick_csv')}</button>
        )}
        {source === 'bank_pdf' && ocrUsed && (
          <p className="text-[10px] text-blue-400 flex items-center gap-1.5">
            <ScanSearch size={12} />
            {t('statement_import.ocr_badge')}
          </p>
        )}
        {source === 'bank_pdf' && ocrProgress && !ocrUsed && (
          <p className="text-[10px] text-gray-400 animate-pulse">{ocrProgress}</p>
        )}
      </GlassCard>

      {parsed.length === 0 && duplicates === 0 && text.trim() && (
        <GlassCard className="p-4 flex items-center gap-2 text-xs text-amber-400">
          <AlertTriangle size={14} />
          {t('statement_import.no_transactions')}
        </GlassCard>
      )}

      {parsed.length === 0 && duplicates > 0 && (
        <GlassCard className="p-4 flex items-center gap-2 text-xs text-neon">
          <CheckCircle2 size={14} />
          {t('statement_import.duplicates', { count: duplicates })}
        </GlassCard>
      )}

      {parsed.length > 0 && (
        <>
          <GlassCard className="mb-4 p-4 space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <CheckCircle2 size={15} className="text-neon" />
                {t('statement_import.found', { count: parsed.length })}
              </h2>
              {duplicates > 0 && (
                <span className="text-[10px] text-gray-400">{t('statement_import.duplicates', { count: duplicates })}</span>
              )}
            </div>
            {checkCount > 0 && (
              <p className="text-xs text-amber-400 flex items-center gap-1.5"><AlertTriangle size={13} className="shrink-0" /> {t('statement_import.check_these', { count: checkCount })}</p>
            )}
            <p className="text-xs text-gray-400">{t('statement_import.tap_to_flip')}</p>
            <div className="max-h-96 overflow-y-auto">
              {visible.map((p, i) => (
                <div key={i} className={`flex items-center gap-1 text-xs border-b border-glass-border last:border-0 ${p.uncertain ? 'bg-amber-500/10' : ''}`}>
                <button onClick={() => flipEntry(i)} className="flex-1 min-w-0 min-h-[44px] px-1 flex items-center justify-between gap-2 text-left">
                  <span className="truncate text-gray-300 flex-1">
                    <span className={p.type === 'income' ? 'text-neon' : 'text-red-400'}>
                      {p.type === 'income' ? '+' : '−'}
                    </span>{' '}
                    {formatInCurrency(p.amount, baseCurrency || 'INR')}
                    <span className="text-gray-500"> · {p.date}</span>
                  </span>
                  <span className="truncate text-gray-400 max-w-[45%]">{p.note}</span>
                </button>
                <button onClick={() => skipEntry(i)} aria-label={t('statement_import.skip_entry')} className="w-10 h-11 flex items-center justify-center text-gray-500 hover:text-red-400 shrink-0"><X size={14} /></button>
                </div>
              ))}
              {parsed.length > visible.length && (
                <button onClick={() => setShowAll(true)} className="w-full min-h-[44px] text-xs text-neon">{t('statement_import.show_all', { count: parsed.length })}</button>
              )}
            </div>
          </GlassCard>

          <button
            onClick={handleImport}
            disabled={importing}
            className="btn-primary w-full py-3.5 text-sm font-semibold disabled:opacity-50"
          >
            {importing ? t('csv_import.importing') : t('statement_import.import_all', { count: parsed.length })}
          </button>
        </>
      )}

      {multiSettings.enabled && (
        <p className="text-[10px] text-gray-500 text-center mt-3">
          {t('statement_import.base_note', { code: baseCurrency })}
        </p>
      )}
    </div>
  )
}