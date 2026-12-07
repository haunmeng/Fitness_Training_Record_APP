import { useState } from 'react'
import type { RecordType, WeightType } from '../types'

export interface ExerciseTrendPoint {
  dateLabel: string
  bestWeight: number
  est1RM: number
  maxReps: number
  totalReps: number
  volume: number
}

type TrendMetricKey = 'bestWeight' | 'est1RM' | 'maxReps' | 'totalReps' | 'volume'

export default function ExerciseTrendChart({
  points,
  recordType = 'weight_reps',
  weightType = 'normal',
}: {
  points: ExerciseTrendPoint[]
  recordType?: RecordType
  weightType?: WeightType
}) {
  const isAssisted = recordType === 'weight_reps' && weightType === 'assisted'
  const [metric, setMetric] = useState<TrendMetricKey>('bestWeight')

  const options: Array<{ id: TrendMetricKey; label: string; unit: string }> =
    recordType === 'reps_only'
      ? [
          { id: 'maxReps', label: '单组最多', unit: '次' },
          { id: 'totalReps', label: '单次总计', unit: '次' },
        ]
      : recordType === 'duration'
        ? [
            { id: 'maxReps', label: '单组最长', unit: '秒' },
            { id: 'totalReps', label: '累计时长', unit: '秒' },
          ]
        : recordType === 'cardio'
          ? [
              { id: 'totalReps', label: '训练时长', unit: '分' },
              { id: 'bestWeight', label: '距离', unit: 'km' },
            ]
          : isAssisted
            ? [
                { id: 'bestWeight', label: '最轻辅助', unit: 'kg' },
                { id: 'maxReps', label: '单组次数', unit: '次' },
              ]
            : [
                { id: 'bestWeight', label: '最大重量', unit: 'kg' },
                { id: 'est1RM', label: '估算1RM', unit: 'kg' },
                { id: 'volume', label: '单次容量', unit: 'kg' },
              ]

  const activeMetric = options.some(o => o.id === metric) ? metric : options[0].id
  const currentMeta = options.find(item => item.id === activeMetric) ?? options[0]

  const recentPoints = points.slice(-12)
  if (recentPoints.length === 0) return null

  const values = recentPoints.map(p => p[activeMetric])
  const minVal = Math.min(...values)
  const maxVal = Math.max(...values)
  const latestVal = values[values.length - 1]
  const firstVal = values[0]
  const delta = Math.round((latestVal - firstVal) * 10) / 10

  const lowerIsBetter = isAssisted && activeMetric === 'bestWeight'
  const isImproved = lowerIsBetter ? delta <= 0 : delta >= 0

  const width = 280
  const height = 104
  const padX = 16
  const padTop = 16
  const padBottom = 20
  const plotW = width - padX * 2
  const plotH = height - padTop - padBottom

  const span = maxVal - minVal || 1
  const coords = recentPoints.map((pt, idx) => {
    const x = recentPoints.length === 1
      ? width / 2
      : padX + (idx / (recentPoints.length - 1)) * plotW
    let y: number
    if (recentPoints.length === 1 || maxVal === minVal) {
      y = padTop + plotH / 2
    } else if (lowerIsBetter) {
      y = padTop + ((pt[activeMetric] - minVal) / span) * plotH
    } else {
      y = padTop + (1 - (pt[activeMetric] - minVal) / span) * plotH
    }
    return { x, y, value: pt[activeMetric], label: pt.dateLabel }
  })

  const linePath = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ')

  const areaPath = coords.length > 1
    ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
    : ''

  return (
    <div className="mt-3 pt-3 border-t border-border space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex gap-1">
          {options.map(opt => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setMetric(opt.id)}
              className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                activeMetric === opt.id
                  ? 'bg-accent text-on-accent'
                  : 'bg-surface text-text3 hover:text-text2'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {recentPoints.length > 1 && (
          <span className={`text-[11px] font-mono ${isImproved ? 'text-accent' : 'text-text3'}`}>
            {delta > 0 ? `+${delta}` : delta}{currentMeta.unit}
            {lowerIsBetter && delta < 0 ? ' (进步)' : ''}
          </span>
        )}
      </div>

      <div className="rounded-lg bg-surface p-2 border border-border/60">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-24 overflow-visible">
          <defs>
            <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-accent)" stopOpacity="0.28" />
              <stop offset="100%" stopColor="var(--color-accent)" stopOpacity="0.0" />
            </linearGradient>
          </defs>

          <line
            x1={padX}
            y1={padTop}
            x2={width - padX}
            y2={padTop}
            stroke="var(--color-border)"
            strokeDasharray="3 3"
            strokeWidth="0.75"
          />
          <line
            x1={padX}
            y1={padTop + plotH}
            x2={width - padX}
            y2={padTop + plotH}
            stroke="var(--color-border)"
            strokeWidth="0.75"
          />

          {areaPath && <path d={areaPath} fill="url(#trendFill)" />}

          {coords.length > 1 && (
            <path
              d={linePath}
              fill="none"
              stroke="var(--color-accent)"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {coords.map((c, idx) => (
            <g key={idx}>
              <circle
                cx={c.x}
                cy={c.y}
                r={idx === coords.length - 1 ? 3.5 : 2.5}
                fill="var(--color-accent)"
              />
            </g>
          ))}

          <text
            x={coords[0].x}
            y={height - 4}
            fontSize="9"
            fill="var(--color-text3)"
            textAnchor={coords.length === 1 ? 'middle' : 'start'}
          >
            {coords[0].label}
          </text>
          {coords.length > 1 && (
            <text
              x={coords[coords.length - 1].x}
              y={height - 4}
              fontSize="9"
              fill="var(--color-text3)"
              textAnchor="end"
            >
              {coords[coords.length - 1].label}
            </text>
          )}
        </svg>

        <div className="flex items-center justify-between text-[11px] text-text3 px-1 mt-1">
          <span>
            {lowerIsBetter ? '最佳(最轻)' : '最高'}:{' '}
            <strong className="text-text">{lowerIsBetter ? minVal : maxVal}{currentMeta.unit}</strong>
          </span>
          {lowerIsBetter && <span className="text-[10px] text-warn">↑ 辅助越轻越强</span>}
          <span>
            最近: <strong className="text-accent">{latestVal}{currentMeta.unit}</strong>
          </span>
        </div>
      </div>
    </div>
  )
}
