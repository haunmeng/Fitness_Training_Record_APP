import { useNavigate } from 'react-router-dom'
import { Play, TrendingUp, Calendar, Scale } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/database'
import { useHistory } from '../hooks/useHistory'
import { useBodyMetrics } from '../hooks/useBodyMetrics'
import TrainingCalendarCard from '../components/TrainingCalendarCard'

export default function HomePage() {
  const navigate = useNavigate()
  const { sessions } = useHistory()
  const { metrics, latestMetric } = useBodyMetrics()

  const todaySessions = useLiveQuery(async () => {
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const tomorrow = new Date(today)
    tomorrow.setDate(tomorrow.getDate() + 1)

    return db.workoutSessions
      .where('date')
      .between(today, tomorrow, true, false)
      .toArray()
  }) ?? []

  const exerciseCount = useLiveQuery(() => db.exercises.count()) ?? 0

  const recentSessions = sessions.slice(0, 5)
  const todayCompleted = todaySessions.filter(s => s.completed).length
  const todayInProgress = todaySessions.find(s => !s.completed)

  const formatDate = (d: Date) => {
    const now = new Date()
    const date = new Date(d)
    const diff = now.getTime() - date.getTime()
    const days = Math.floor(diff / (1000 * 60 * 60 * 24))

    if (days === 0) return '今天'
    if (days === 1) return '昨天'
    if (days < 7) return `${days}天前`
    return date.toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })
  }

  return (
    <div className="px-4 pt-6 pb-4 max-w-lg mx-auto">
      {/* Header */}
      <div className="mb-5">
        <h1 className="text-2xl font-bold text-text">健身训练</h1>
        <p className="text-text3 text-sm mt-1">
          {todayCompleted > 0 && todayInProgress
            ? `今日已完成 ${todayCompleted} 次训练 · 当前有训练进行中`
            : todayInProgress
              ? '当前有进行中的训练，点击下方按钮继续'
              : todayCompleted > 0
                ? `今日已完成 ${todayCompleted} 次训练`
                : '今天还没有开始训练'}
        </p>
      </div>

      {/* Quick Start Button */}
      <button
        type="button"
        onClick={() => navigate('/workout')}
        className="w-full bg-accent hover:bg-accent2 text-on-accent font-semibold py-4 px-6 rounded-2xl flex items-center justify-center gap-3 transition-all active:scale-[0.98] shadow-lg shadow-accent/20 mb-5"
      >
        <Play size={22} fill="currentColor" />
        <span className="text-lg">
          {todayInProgress ? '继续训练' : '开始训练'}
        </span>
      </button>

      {/* Stats Row */}
      <div className="grid grid-cols-3 gap-2.5 mb-5">
        <button
          type="button"
          onClick={() => navigate('/exercises')}
          className="bg-surface border border-border rounded-xl p-3.5 text-left active:bg-surface2 transition-colors"
        >
          <div className="flex items-center gap-1.5 text-text3 text-xs mb-1">
            <TrendingUp size={13} />
            <span>训练项目</span>
          </div>
          <p className="text-xl font-bold text-text">{exerciseCount}</p>
        </button>
        <div className="bg-surface border border-border rounded-xl p-3.5">
          <div className="flex items-center gap-1.5 text-text3 text-xs mb-1">
            <Calendar size={13} />
            <span>今日完成</span>
          </div>
          <p className="text-xl font-bold text-text">{todayCompleted}</p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/history', { state: { openStatsTab: 'body' } })}
          className="bg-surface border border-border rounded-xl p-3.5 text-left active:bg-surface2 transition-colors"
        >
          <div className="flex items-center gap-1.5 text-text3 text-xs mb-1">
            <Scale size={13} />
            <span>当前体重</span>
          </div>
          <p className="text-xl font-bold text-text truncate">
            {latestMetric ? `${latestMetric.weightKg}` : '记一笔'}
            {latestMetric && <span className="text-xs font-normal text-text3 ml-0.5">kg</span>}
          </p>
          {metrics.length > 1 && latestMetric && (
            <p className="text-[10px] text-accent mt-0.5">
              {(() => {
                const diff = Math.round((latestMetric.weightKg - metrics[1].weightKg) * 10) / 10
                if (diff === 0) return '与上次持平'
                return diff > 0 ? `+${diff}kg` : `${diff}kg`
              })()}
            </p>
          )}
        </button>
      </div>

      {/* Monthly Training Check-in Calendar */}
      <TrainingCalendarCard
        sessions={sessions}
        onSelectSession={(sessionId) =>
          navigate('/history', { state: { expandSessionId: sessionId } })
        }
      />

      {/* Recent Sessions */}
      <div>
        <h2 className="text-sm font-medium text-text2 uppercase tracking-wider mb-3">
          最近训练
        </h2>
        {recentSessions.length === 0 ? (
          <div className="bg-surface border border-border rounded-xl p-6 text-center">
            <p className="text-text3 text-sm">还没有训练记录</p>
            <p className="text-text3 text-xs mt-1">点击上方按钮开始第一次训练</p>
          </div>
        ) : (
          <div className="space-y-2">
            {recentSessions.map((session) => {
              const exerciseUsedCount = Object.keys(session.exerciseGroups).length
              return (
                <button
                  key={session.id}
                  type="button"
                  onClick={() => {
                    if (!session.completed && formatDate(session.date) === '今天') {
                      navigate('/workout')
                    } else {
                      navigate('/history', { state: { expandSessionId: session.id } })
                    }
                  }}
                  className="w-full bg-surface border border-border rounded-xl p-4 flex items-center justify-between active:bg-surface2 transition-colors"
                >
                  <div className="text-left min-w-0 pr-2">
                    <p className="text-sm font-medium text-text">
                      {formatDate(session.date)}
                    </p>
                    <p className="text-xs text-text3 mt-0.5 truncate">
                      {exerciseUsedCount} 个项目 · {session.totalSets} 组
                      {session.totalVolume > 0 && ` · ${session.totalVolume.toLocaleString()}kg`}
                    </p>
                  </div>
                  <div className={`px-2 py-1 rounded-full text-xs flex-shrink-0 ${
                    session.completed
                      ? 'bg-accent/10 text-accent'
                      : 'bg-warn/10 text-warn'
                  }`}>
                    {session.completed ? '已完成' : '进行中'}
                  </div>
                </button>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
