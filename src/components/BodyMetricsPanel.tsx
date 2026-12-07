import { useMemo, useState } from 'react'
import { Scale, Trash2, Plus } from 'lucide-react'
import { useBodyMetrics } from '../hooks/useBodyMetrics'

export default function BodyMetricsPanel() {
  const { metrics, addBodyMetric, deleteBodyMetric } = useBodyMetrics()
  const [weightInput, setWeightInput] = useState('')
  const [bodyFatInput, setBodyFatInput] = useState('')
  const [error, setError] = useState('')

  const handleAdd = async () => {
    const w = Number(weightInput)
    if (!weightInput || !Number.isFinite(w) || w < 20 || w > 300) {
      setError('请输入合理体重（20 - 300 kg）')
      return
    }
    const bf = bodyFatInput ? Number(bodyFatInput) : undefined
    if (bf !== undefined && (!Number.isFinite(bf) || bf < 3 || bf > 65)) {
      setError('体脂率范围应在 3% - 65%')
      return
    }
    await addBodyMetric(w, bf)
    setWeightInput('')
    setBodyFatInput('')
    setError('')
  }

  // 取最近 12 条（从早到晚）画趋势图
  const chartPoints = useMemo(() => {
    return [...metrics]
      .slice(0, 12)
      .reverse()
      .map(m => {
        const d = new Date(m.date)
        return {
          label: `${d.getMonth() + 1}/${d.getDate()}`,
          weightKg: m.weightKg,
        }
      })
  }, [metrics])

  const svgData = useMemo(() => {
    if (chartPoints.length === 0) return null
    const values = chartPoints.map(p => p.weightKg)
    const minVal = Math.min(...values)
    const maxVal = Math.max(...values)
    const delta = Math.round((values[values.length - 1] - values[0]) * 10) / 10
    const span = maxVal - minVal || 1

    const width = 280
    const height = 96
    const padX = 16
    const padTop = 14
    const padBottom = 18
    const plotW = width - padX * 2
    const plotH = height - padTop - padBottom

    const coords = chartPoints.map((pt, idx) => {
      const x = chartPoints.length === 1
        ? width / 2
        : padX + (idx / (chartPoints.length - 1)) * plotW
      const y = chartPoints.length === 1 || maxVal === minVal
        ? padTop + plotH / 2
        : padTop + (1 - (pt.weightKg - minVal) / span) * plotH
      return { x, y, label: pt.label, val: pt.weightKg }
    })

    const linePath = coords
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(' ')

    return { width, height, padX, padTop, plotH, coords, linePath, minVal, maxVal, delta }
  }, [chartPoints])

  return (
    <div className="space-y-4">
      {/* Quick Entry Form */}
      <div className="rounded-xl bg-surface2 border border-border p-3 space-y-2.5">
        <div className="flex items-center gap-1.5 text-xs font-medium text-text2">
          <Scale size={14} className="text-accent" />
          <span>记录当前体重</span>
        </div>

        <div className="flex gap-2">
          <input
            type="number"
            step="0.1"
            value={weightInput}
            onChange={e => { setWeightInput(e.target.value); setError('') }}
            placeholder="体重 (kg)"
            className="flex-1 min-w-0 bg-surface border border-border rounded-lg px-3 py-2 text-sm text-text placeholder-text3 focus:outline-none focus:border-accent"
          />
          <input
            type="number"
            step="0.1"
            value={bodyFatInput}
            onChange={e => { setBodyFatInput(e.target.value); setError('') }}
            placeholder="体脂% (可选)"
            className="w-28 bg-surface border border-border rounded-lg px-2.5 py-2 text-sm text-text placeholder-text3 focus:outline-none focus:border-accent"
          />
          <button
            type="button"
            onClick={() => void handleAdd()}
            className="px-3 py-2 rounded-lg bg-accent text-on-accent text-xs font-semibold flex items-center gap-1 flex-shrink-0 active:scale-95"
          >
            <Plus size={14} />
            记录
          </button>
        </div>

        {error && <p className="text-xs text-danger">{error}</p>}
      </div>

      {/* Weight Trend Chart */}
      {svgData && (
        <div className="rounded-xl bg-surface2 border border-border p-3 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-text2 font-medium">近期体重趋势</span>
            {chartPoints.length > 1 && (
              <span className="font-mono text-accent">
                区间变化 {svgData.delta > 0 ? `+${svgData.delta}` : svgData.delta} kg
              </span>
            )}
          </div>

          <svg viewBox={`0 0 ${svgData.width} ${svgData.height}`} className="w-full h-24 overflow-visible">
            <line
              x1={svgData.padX}
              y1={svgData.padTop}
              x2={svgData.width - svgData.padX}
              y2={svgData.padTop}
              stroke="var(--color-border)"
              strokeDasharray="3 3"
              strokeWidth="0.75"
            />
            <line
              x1={svgData.padX}
              y1={svgData.padTop + svgData.plotH}
              x2={svgData.width - svgData.padX}
              y2={svgData.padTop + svgData.plotH}
              stroke="var(--color-border)"
              strokeWidth="0.75"
            />

            {svgData.coords.length > 1 && (
              <path
                d={svgData.linePath}
                fill="none"
                stroke="var(--color-accent)"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {svgData.coords.map((c, idx) => (
              <circle
                key={idx}
                cx={c.x}
                cy={c.y}
                r={idx === svgData.coords.length - 1 ? 3.5 : 2.5}
                fill="var(--color-accent)"
              />
            ))}

            <text
              x={svgData.coords[0].x}
              y={svgData.height - 3}
              fontSize="9"
              fill="var(--color-text3)"
              textAnchor={svgData.coords.length === 1 ? 'middle' : 'start'}
            >
              {svgData.coords[0].label}
            </text>
            {svgData.coords.length > 1 && (
              <text
                x={svgData.coords[svgData.coords.length - 1].x}
                y={svgData.height - 3}
                fontSize="9"
                fill="var(--color-text3)"
                textAnchor="end"
              >
                {svgData.coords[svgData.coords.length - 1].label}
              </text>
            )}
          </svg>

          <div className="flex items-center justify-between text-[11px] text-text3">
            <span>最低: <strong className="text-text">{svgData.minVal}kg</strong></span>
            <span>最高: <strong className="text-text">{svgData.maxVal}kg</strong></span>
            <span>最新: <strong className="text-accent">{metrics[0]?.weightKg}kg</strong></span>
          </div>
        </div>
      )}

      {/* History List */}
      {metrics.length === 0 ? (
        <p className="text-xs text-text3 text-center py-4">还没有体重记录，可在上方随手记一笔</p>
      ) : (
        <div className="space-y-1.5 max-h-44 overflow-y-auto">
          {metrics.map((m, idx) => {
            const prev = metrics[idx + 1]
            const diff = prev ? Math.round((m.weightKg - prev.weightKg) * 10) / 10 : null
            const d = new Date(m.date)
            return (
              <div
                key={m.id}
                className="flex items-center justify-between rounded-lg bg-surface border border-border px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2">
                  <span className="text-text3">
                    {d.toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })}
                  </span>
                  <span className="font-semibold text-text">{m.weightKg} kg</span>
                  {m.bodyFat != null && (
                    <span className="text-text3">体脂 {m.bodyFat}%</span>
                  )}
                  {diff !== null && diff !== 0 && (
                    <span className={diff > 0 ? 'text-warn' : 'text-accent'}>
                      {diff > 0 ? `+${diff}` : diff}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => m.id != null && void deleteBodyMetric(m.id)}
                  className="p-1 text-text3 hover:text-danger"
                  aria-label="删除体重记录"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
