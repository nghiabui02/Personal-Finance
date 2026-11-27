'use client'
import { Pie, PieChart, ResponsiveContainer, Sector, type PieSectorShapeProps } from 'recharts'

const ACTIVE_SECTOR_GROWTH = 5

/** The donut itself. Kept apart from SpendingChart so recharts loads only when there is spending to draw. */
export default function SpendingPie({ data, activeIndex, onActiveChange }: {
  data: { amount: number; fill: string }[]
  activeIndex: number | null
  onActiveChange: (index: number | null) => void
}) {
  const renderSector = (props: PieSectorShapeProps) => (
    <Sector {...props} outerRadius={props.outerRadius + (props.index === activeIndex ? ACTIVE_SECTOR_GROWTH : 0)} />
  )

  return (
    <ResponsiveContainer width="100%" height={220}>
      <PieChart>
        <Pie
          data={data}
          cx="50%"
          cy="50%"
          innerRadius={68}
          outerRadius={100}
          paddingAngle={2}
          dataKey="amount"
          strokeWidth={0}
          shape={renderSector}
          onMouseEnter={(_, index) => onActiveChange(index)}
          onMouseLeave={() => onActiveChange(null)}
        />
      </PieChart>
    </ResponsiveContainer>
  )
}
