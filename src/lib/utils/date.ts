// The app's money calendar. Pinned rather than left to the runtime: a server in
// UTC or a phone abroad would otherwise file late-evening spending under the
// wrong day.
export const APP_TIME_ZONE = process.env.NEXT_PUBLIC_TIMEZONE || 'Asia/Ho_Chi_Minh'

// Returns the date as YYYY-MM-DD in APP_TIME_ZONE.
export function localYMD(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}

// Returns YYYY-MM for the current local month.
export function localYM(date: Date = new Date()): string {
  return localYMD(date).slice(0, 7)
}

// Returns the Monday of the week containing the given local date string (YYYY-MM-DD).
// Operates purely on date arithmetic — no UTC conversion.
export function getMondayOfLocalWeek(localDateStr: string): string {
  const [y, m, d] = localDateStr.split('-').map(Number)
  const date = new Date(y, m - 1, d) // local midnight, no timezone shift
  const dow = date.getDay() // 0=Sun, 1=Mon ... 6=Sat
  date.setDate(d - (dow === 0 ? 6 : dow - 1))
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  const dd = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${mm}-${dd}`
}

// Date range for a YYYY-MM month: [startDate, endDate) where endDate is the
// first day of the next month. Pure string math — no Date/UTC conversion.
export function monthRange(ym: string): { startDate: string; endDate: string } {
  const [y, m] = ym.split('-').map(Number)
  const nextY = m === 12 ? y + 1 : y
  const nextM = m === 12 ? 1 : m + 1
  return {
    startDate: `${ym}-01`,
    endDate: `${nextY}-${String(nextM).padStart(2, '0')}-01`,
  }
}

// Formats a Date object's LOCAL calendar fields as YYYY-MM-DD (no timezone
// conversion — use only for Dates already constructed in the intended zone,
// e.g. new Date(y, m - 1, d) arithmetic).
export function toYMD(date: Date): string {
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${m}-${d}`
}

// Shifts a YYYY-MM month by N months.
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(y, m - 1 + by, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

// Shifts a local YYYY-MM-DD by N days.
export function shiftLocalDate(localDateStr: string, days: number): string {
  const [y, m, d] = localDateStr.split('-').map(Number)
  const date = new Date(y, m - 1, d + days)
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  const dd = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${mm}-${dd}`
}

// ── Display labels ───────────────────────────────────────────────────────────
// These only format. Each caller builds its own Date, because how a stored
// date string becomes a Date (local midnight vs. parsed) is the caller's
// decision and changing it can move a label by a day.

/** "November 2026" */
export function formatMonthYear(date: Date, locale = 'vi'): string {
  return date.toLocaleDateString(locale, { month: 'long', year: 'numeric' })
}

/** "Nov 10" */
export function formatMonthDay(date: Date, locale = 'vi'): string {
  return date.toLocaleDateString(locale, { month: 'short', day: 'numeric' })
}

/** "Nov 10, 2026" */
export function formatMonthDayYear(date: Date, locale = 'vi'): string {
  return date.toLocaleDateString(locale, { month: 'short', day: 'numeric', year: 'numeric' })
}

// Short weekday names, Sunday first. Fixed here rather than read from Intl: Node
// and browsers ship different CLDR data for Vietnamese ("Thứ 5" vs "Th 5"), and a
// label rendered on the server must come out the same in the browser or React
// throws away the server HTML (hydration error #418).
const WEEKDAYS_SHORT: Record<string, string[]> = {
  vi: ['CN', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'],
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
}

/** "Tue" */
export function formatWeekdayShort(date: Date, locale = 'vi'): string {
  return (WEEKDAYS_SHORT[locale] ?? WEEKDAYS_SHORT.vi)[date.getDay()]
}

/** "Tue, Nov 10" */
export function formatWeekdayMonthDay(date: Date, locale = 'vi'): string {
  return `${formatWeekdayShort(date, locale)}, ${formatMonthDay(date, locale)}`
}
