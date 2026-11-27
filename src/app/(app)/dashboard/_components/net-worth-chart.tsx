'use client'
import dynamic from 'next/dynamic'
import { useTranslations } from 'next-intl'

import type { NetWorthSnapshot as Snapshot } from '@/lib/types'

const NetWorthPlot = dynamic(() => import('./net-worth-plot'), {
  ssr: false,
  loading: () => <div className="h-30" />,
})

function formatDate(dateStr: string) {
  const [, m, d] = dateStr.split('-').map(Number)
  return `${d}/${m}`
}

export function NetWorthChart({ snapshots }: { snapshots: Snapshot[] }) {
  const t = useTranslations('dashboard')
  if (snapshots.length < 2) return null

  const data = snapshots.map(s => ({
    date: formatDate(s.recorded_date),
    value: Number(s.net_worth),
  }))

  const values = data.map(d => d.value)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const allPositive = min >= 0
  const strokeColor = allPositive ? '#4f46e5' : min < 0 && max <= 0 ? '#f43f5e' : '#4f46e5'

  return (
    <div className="bg-white dark:bg-gray-900 rounded-2xl border border-hairline dark:border-gray-800 p-5">
      <h2 className="eyebrow text-gray-400 dark:text-gray-500 mb-4">
        {t('netWorthLast90Days')}</h2>

      <NetWorthPlot data={data} strokeColor={strokeColor} />
    </div>
  )
}
