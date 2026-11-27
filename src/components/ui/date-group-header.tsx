'use client'
import { useLocale, useTranslations } from 'next-intl'

import { formatVND } from '@/lib/utils/currency'
import { formatMonthDayYear, formatWeekdayMonthDay, formatWeekdayShort, localYMD, shiftLocalDate } from '@/lib/utils/date'

/** "Today", "Yesterday", else "Tue, Nov 10" — with the year only when it isn't this year. */
function useDayLabel(date: string): string {
  const t = useTranslations('common')
  const locale = useLocale()
  const today = localYMD()
  if (date === today) return t('today')
  if (date === shiftLocalDate(today, -1)) return t('yesterday')
  const [y, m, d] = date.split('-').map(Number)
  const day = new Date(y, m - 1, d)
  return date.slice(0, 4) === today.slice(0, 4)
    ? formatWeekdayMonthDay(day, locale)
    : `${formatWeekdayShort(day, locale)}, ${formatMonthDayYear(day, locale)}`
}

/** The line above a day's transactions: the day (YYYY-MM-DD), and what it came to. */
export function DateGroupHeader({ date, net }: { date: string; net: number }) {
  const label = useDayLabel(date)
  return (
    <div className="flex items-center justify-between mb-2">
      <p className="eyebrow text-gray-400 dark:text-gray-500">
        {label}
      </p>
      <p className={`text-xs tabular-nums font-medium ${
        net >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
      }`}>
        {formatVND(net)}
      </p>
    </div>
  )
}
