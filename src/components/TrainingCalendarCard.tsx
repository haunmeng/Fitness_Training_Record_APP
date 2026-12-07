import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Flame } from 'lucide-react'
import type { EnrichedWorkoutSession } from '../hooks/useHistory'

interface TrainingCalendarCardProps {
  sessions: EnrichedWorkoutSession[]
  onSelectSession: (sessionId: number) => void
}

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日']

function toDateKey(d: Date): string {
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function formatVolumeCompact(volumeKg: number): string {
  if (volumeKg >= 10000) {
    return `${(volumeKg / 1000).toFixed(1)} 吨`
  }
  return `${Math.round(volumeKg).toLocaleString()} kg`
}

export default function TrainingCalendarCard({
  sessions,
  onSelectSession,
}: TrainingCalendarCardProps) {
  const [today] = useState(() => new Date())
  const [viewMonth, setViewMonth] = useState(() => ({
    year: today.getFullYear(),
    month: today.getMonth(),
  }))

  const completedSessions = useMemo(
    () => sessions.filter(s => s.completed),
    [sessions],
  )

  const dayStatsMap = useMemo(() => {
    const map = new Map<string, { sets: number; volume: number; latestSessionId: number }>()
    for (const session of completedSessions) {
      if (session.id == null) continue
      const key = toDateKey(new Date(session.date))
      const prev = map.get(key)
      if (prev) {
        prev.sets += session.totalSets
        prev.volume += session.totalVolume
      } else {
        map.set(key, {
          sets: session.totalSets,
          volume: session.totalVolume,
          latestSessionId: session.id,
        })
      }
    }
    return map
  }, [completedSessions])

  const periodStats = useMemo(() => {
    // 计算本周（周一起始）训练天数
    const startOfWeek = new Date(today)
    const dayOfWeek = (startOfWeek.getDay() + 6) % 7 // 周一=0 ... 周日=6
    startOfWeek.setHours(0, 0, 0, 0)
    startOfWeek.setDate(startOfWeek.getDate() - dayOfWeek)

    const weekDayKeys = new Set<string>()
    let monthSessions = 0
    let monthVolume = 0

    for (const session of completedSessions) {
      const d = new Date(session.date)
      if (d >= startOfWeek) {
        weekDayKeys.add(toDateKey(d))
      }
      if (d.getFullYear() === viewMonth.year && d.getMonth() === viewMonth.month) {
        monthSessions++
        monthVolume += session.totalVolume
      }
    }

    return {
      weekDays: weekDayKeys.size,
      monthSessions,
      monthVolume,
    }
  }, [completedSessions, today, viewMonth.month, viewMonth.year])

  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewMonth.year, viewMonth.month, 1)
    const daysInMonth = new Date(viewMonth.year, viewMonth.month + 1, 0).getDate()
    const leadingBlanks = (firstDay.getDay() + 6) % 7 // 周一对齐

    const cells: Array<{ day: number | null; key: string }> = []
    for (let i = 0; i < leadingBlanks; i++) {
      cells.push({ day: null, key: `blank-${i}` })
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const key = `${viewMonth.year}-${String(viewMonth.month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
      cells.push({ day, key })
    }
    return cells
  }, [viewMonth.month, viewMonth.year])

  const todayKey = toDateKey(today)
  const isCurrentMonth =
    viewMonth.year === today.getFullYear() && viewMonth.month === today.getMonth()

  const shiftMonth = (delta: number) => {
    setViewMonth(prev => {
      const next = new Date(prev.year, prev.month + delta, 1)
      return { year: next.getFullYear(), month: next.getMonth() }
    })
  }

  return (
    <div className="bg-surface border border-border rounded-2xl p-4 mb-6">
      {/* Header & Month Switcher */}
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-1.5">
          <Flame size={16} className="text-accent" />
          <h2 className="text-sm font-semibold text-text">
            {viewMonth.year}年{viewMonth.month + 1}月打卡
          </h2>
        </div>

        <div className="flex items-center gap-1">
          {!isCurrentMonth && (
            <button
              type="button"
              onClick={() => setViewMonth({ year: today.getFullYear(), month: today.getMonth() })}
              className="px-2 py-0.5 rounded text-[11px] text-accent bg-accent/10 mr-1"
            >
              本月
            </button>
          )}
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            className="w-7 h-7 rounded-lg flex items-center justify-center text-text2 hover:bg-surface2 active:scale-95"
            aria-label="上个月"
          >
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            onClick={() => shiftMonth(1)}
            disabled={isCurrentMonth}
            className="w-7 h-7 rounded-lg flex items-center justify-center text-text2 hover:bg-surface2 disabled:opacity-30 active:scale-95"
            aria-label="下个月"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>

      {/* Period Summary Strip */}
      <div className="grid grid-cols-3 gap-2 mb-3 text-center">
        <div className="rounded-lg bg-surface2/80 py-1.5 px-2">
          <p className="text-[10px] text-text3">本周出勤</p>
          <p className="text-xs font-semibold text-text mt-0.5">{periodStats.weekDays} 天</p>
        </div>
        <div className="rounded-lg bg-surface2/80 py-1.5 px-2">
          <p className="text-[10px] text-text3">当月训练</p>
          <p className="text-xs font-semibold text-accent mt-0.5">{periodStats.monthSessions} 次</p>
        </div>
        <div className="rounded-lg bg-surface2/80 py-1.5 px-2">
          <p className="text-[10px] text-text3">当月容量</p>
          <p className="text-xs font-semibold text-warn mt-0.5">
            {formatVolumeCompact(periodStats.monthVolume)}
          </p>
        </div>
      </div>

      {/* Weekday Labels */}
      <div className="grid grid-cols-7 gap-1 text-center mb-1">
        {WEEKDAYS.map(day => (
          <span key={day} className="text-[10px] text-text3 py-0.5">
            {day}
          </span>
        ))}
      </div>

      {/* Calendar Days Grid */}
      <div className="grid grid-cols-7 gap-1">
        {calendarCells.map(cell => {
          if (cell.day === null) {
            return <div key={cell.key} className="h-8" />
          }
          const stat = dayStatsMap.get(cell.key)
          const isToday = cell.key === todayKey

          let intensityClass = 'bg-surface2/50 text-text3'
          if (stat) {
            if (stat.sets >= 12) {
              intensityClass = 'bg-accent text-on-accent font-semibold shadow-sm shadow-accent/25'
            } else if (stat.sets >= 6) {
              intensityClass = 'bg-accent/70 text-on-accent font-semibold'
            } else {
              intensityClass = 'bg-accent/25 text-accent font-medium'
            }
          }

          return (
            <button
              key={cell.key}
              type="button"
              disabled={!stat}
              onClick={() => stat && onSelectSession(stat.latestSessionId)}
              className={`h-8 rounded-lg text-xs flex items-center justify-center transition-transform ${intensityClass} ${
                isToday ? 'ring-1 ring-accent' : ''
              } ${stat ? 'active:scale-90 cursor-pointer' : 'cursor-default'}`}
              title={stat ? `${cell.key}：完成 ${stat.sets} 组` : undefined}
            >
              {cell.day}
            </button>
          )
        })}
      </div>
    </div>
  )
}
