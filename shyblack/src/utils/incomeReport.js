import { toDateStr } from './dates'
import { isLikelyNotEarned } from './categorize'
import { pdfSafe } from './pdfText'
import { formatCurrency } from './currency'

const BANK_SOURCES = new Set(['bank_statement', 'upi_sms', 'csv_import'])
const NOISE = /^(?:upi|cr|dr|neft|imps|rtgs|ach|nach|ecs|p2a|p2m|p2p|mb|ib|inb|tpt|trf|transfer|by|to|from|payment|paid|received|credit|debit|ref|no|na|ok\w*|ybl|ibl|axl|paytm|gpay|phonepe|bank|[a-z]{4}0\w{6}|hdfc|icici|sbi|sbin|axis|utib|kkbk|ioba|idib|cnrb|barb|punb|ubin|yesb|hdfcbank|okaxis)$/i

/** Short payer name out of a bank narration such as "UPI/CR/4123/ANI TECH/HDFC". */
export function payerName(tx) {
  if (tx.person?.name) return tx.person.name
  const note = String(tx.note || '')
  const parts = note.split(/[/|*:_-]+/).map((p) => p.replace(/@.*$/, '').replace(/\b\w*\d{3,}\w*\b/g, ' ').replace(/\s+/g, ' ').trim())
  const name = parts.find((p) => /[a-z\u0b80-\u0bff]{2}/i.test(p) && !NOISE.test(p))
  return (name || note.replace(/\d{4,}/g, '').trim()).replace(/^(?:received from|credited by|by transfer|from|by)\s+/i, '').slice(0, 40)
}

/** Full calendar months before the current one, oldest first, as YYYY-MM. */
export function lastFullMonths(count, now = new Date()) {
  return Array.from({ length: count }, (_, i) => (
    toDateStr(new Date(now.getFullYear(), now.getMonth() - (count - i), 1)).slice(0, 7)
  ))
}

/** Income entries in the period grouped by payer, largest first. */
export function getIncomeSources(transactions, months) {
  const range = new Set(months)
  const groups = new Map()
  for (const tx of transactions || []) {
    if (tx.type !== 'income' || !range.has(String(tx.date).slice(0, 7))) continue
    const label = payerName(tx) || ''
    const key = `${label.toLowerCase()}|${isLikelyNotEarned(tx) ? 'x' : ''}`
    if (!groups.has(key)) groups.set(key, { key, label, total: 0, items: [], suggested: !isLikelyNotEarned(tx) })
    const g = groups.get(key)
    g.total += tx.amount
    g.items.push(tx)
  }
  return [...groups.values()].sort((a, b) => b.total - a.total)
}

export function buildIncomeReport(sources, months) {
  const items = sources.flatMap((s) => s.items)
  const monthly = months.map((month) => {
    const list = items.filter((tx) => tx.date.startsWith(month))
    return { month, total: list.reduce((s, tx) => s + tx.amount, 0), count: list.length }
  })
  const total = monthly.reduce((s, m) => s + m.total, 0)
  const fromBank = items.filter((tx) => BANK_SOURCES.has(tx.source)).length
  return {
    months,
    monthly,
    total,
    // Divided by every month in the period, empty ones too, so it is not inflated.
    average: months.length ? total / months.length : 0,
    sources,
    fromBank,
    fromManual: items.length - fromBank,
  }
}

export function monthLabel(month) {
  const [y, m] = month.split('-').map(Number)
  return `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${y}`
}

export async function generateIncomeReportPdf(report, name) {
  const [{ jsPDF }, { applyPlugin }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  applyPlugin(jsPDF)
  const doc = new jsPDF('p', 'mm', 'a4')
  const money = (n) => pdfSafe(formatCurrency(Math.round(n)))
  const M = 18
  const W = 210 - 2 * M
  const table = (startY, head, body, columnStyles) => {
    doc.autoTable({
      startY, head: [head], body, columnStyles,
      margin: { left: M, right: M, bottom: 28 },
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 10, textColor: 30, lineColor: 215, cellPadding: 2.4 },
      headStyles: { fillColor: [40, 40, 40], textColor: 255 },
      didParseCell: (d) => { if (d.section === 'head' && columnStyles[d.column.index]?.halign) d.cell.styles.halign = 'right' },
    })
    return doc.lastAutoTable.finalY
  }

  doc.setFont('helvetica', 'bold').setFontSize(18).setTextColor(20)
  doc.text('Income Summary', M, 24)
  doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(90)
  doc.text('Self-prepared from personal records', M, 30)
  doc.setTextColor(30).setFontSize(11)
  doc.text(`Name: ${pdfSafe(name)}`, M, 41)
  doc.text(`Period: ${monthLabel(report.months[0])} to ${monthLabel(report.months[report.months.length - 1])} (${report.months.length} months)`, M, 47)

  doc.setDrawColor(200).rect(M, 53, W, 20)
  doc.setFontSize(10).setTextColor(90)
  doc.text('Average per month', M + 5, 60)
  doc.text('Total for the period', M + W / 2 + 5, 60)
  doc.setFont('helvetica', 'bold').setFontSize(15).setTextColor(20)
  doc.text(money(report.average), M + 5, 68)
  doc.text(money(report.total), M + W / 2 + 5, 68)

  let y = table(81, ['Month', 'Credits', 'Income'],
    report.monthly.map((m) => [monthLabel(m.month), String(m.count), money(m.total)]),
    { 1: { halign: 'right' }, 2: { halign: 'right' } })
  const top = report.sources.slice(0, 15)
  const rest = report.sources.slice(15)
  const rows = top.map((s) => [pdfSafe(s.label) || 'Other', String(s.items.length), money(s.total)])
  if (rest.length) rows.push(['Others', String(rest.reduce((n, s) => n + s.items.length, 0)), money(rest.reduce((n, s) => n + s.total, 0))])
  y = table(y + 8, ['Received from', 'Credits', 'Amount'], rows, { 1: { halign: 'right' }, 2: { halign: 'right' } })

  const note = `Prepared by the account holder with Expense Tracker - ShyBlack. ${report.fromBank} entries were imported from bank records and ${report.fromManual} were typed in by hand. `
    + 'Refunds, loans and own-account transfers were left out where the account holder marked them. '
    + 'This is not issued or certified by any bank, employer or authority. Please verify it against the original bank statements.'
  doc.setFont('helvetica', 'normal').setFontSize(9)
  const lines = doc.splitTextToSize(note, W)
  if (y + 10 + lines.length * 4.5 > 272) { doc.addPage(); y = 14 }
  doc.setTextColor(80).text(lines, M, y + 10)

  const pages = doc.internal.getNumberOfPages()
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p)
    doc.setFontSize(8).setTextColor(130)
    doc.text(`Self-prepared summary, not a bank document. Made on ${toDateStr()}`, M, 286)
    doc.text(`Page ${p} of ${pages}`, 210 - M, 286, { align: 'right' })
  }
  return doc.output('blob')
}
