'use client'
import { formatVND } from '@/lib/utils/currency'
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipContentProps } from 'recharts'

function CustomTooltip({ active, payload, label }: TooltipContentProps) {
  if (!active || !payload?.length) return null
  const value = Number(payload[0].value)
  return (
    <div className="bg-white dark:bg-gray-900 border border-hairline rounded-xl px-3 py-2 shadow-sm">
      <p className="text-[10px] text-gray-400 mb-0.5">{label}</p>
      <p className={`text-sm font-semibold tabular-nums ${value >= 0 ? 'text-brand' : 'text-rose-600 dark:text-rose-400'}`}>
        {formatVND(value)}
      </p>
    </div>
  )
}

/** The area plot itself. Kept apart from NetWorthChart so recharts loads only when there is a trend to draw. */
export default function NetWorthPlot({ data, strokeColor }: { data: { date: string; value: number }[]; strokeColor: string }) {
  const gradientId = 'nwGrad'

  return (
    <ResponsiveContainer width="100%" height={120}>
      <AreaChart data={data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity={0.15} />
            <stop offset="100%" stopColor={strokeColor} stopOpacity={0} />
          </linearGradient>
        </defs>
        <XAxis
          dataKey="date"
          tick={{ fontSize: 10, fill: '#9ca3af' }}
          tickLine={false}
          axisLine={false}
          interval="preserveStartEnd"
        />
        <YAxis hide domain={['auto', 'auto']} />
        <Tooltip content={CustomTooltip} cursor={{ stroke: '#e5e7eb', strokeWidth: 1 }} />
        <Area
          type="monotone"
          dataKey="value"
          stroke={strokeColor}
          strokeWidth={1.5}
          fill={`url(#${gradientId})`}
          dot={false}
          activeDot={{ r: 3, fill: strokeColor, strokeWidth: 0 }}
        />
      </AreaChart>
    </ResponsiveContainer>
  )
}
