/**
 * Local-calendar date helpers.
 *
 * Never use `date.toISOString().split('T')[0]` for calendar days: toISOString()
 * converts to UTC, so in India (UTC+5:30) everything before 05:30 — and every
 * "first of the month" built with new Date(y, m, 1) — lands on the previous day.
 */

/** Formats a Date / timestamp as YYYY-MM-DD in the device's own time zone. */
export function toDateStr(value = new Date()) {
  const d = value instanceof Date ? value : new Date(value)
  if (isNaN(d.getTime())) return ''
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Parses YYYY-MM-DD as local midnight (new Date('YYYY-MM-DD') means UTC midnight). */
export function parseDateStr(value) {
  if (value instanceof Date) return new Date(value)
  const m = String(value || '').match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return new Date(value)
}

/** Builds YYYY-MM-DD from parts, or null when it is not a real calendar date. */
export function buildDateStr(year, month, day) {
  let y = Number(year)
  const m = Number(month)
  const d = Number(day)
  if (y < 100) y += 2000
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1) return null
  if (d > new Date(y, m, 0).getDate()) return null
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}
