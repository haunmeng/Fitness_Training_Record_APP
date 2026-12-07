import { useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  ChevronDown, ChevronUp, Dumbbell, BarChart3, Trash2,
  RotateCcw, TrendingUp, MessageSquare, Search, X, Play, CheckCircle,
} from 'lucide-react'
import { useHistory } from '../hooks/useHistory'
import { useWorkout } from '../hooks/useWorkout'
import { useCustomExerciseTags } from '../hooks/useCustomExerciseTags'
import Modal from '../components/Modal'
import ExerciseTrendChart, { type ExerciseTrendPoint } from '../components/ExerciseTrendChart'
import BodyMetricsPanel from '../components/BodyMetricsPanel'
import {
  EXERCISE_TAGS,
  EXERCISE_TAG_ALL,
  EXERCISE_TAG_UNCATEGORIZED,
  formatDurationSecondsCompact,
  formatSetMetrics,
  type RecordType,
  type WeightType,
} from '../types'
import { getContrastTextHex } from '../contexts/ThemeConfig'

type StatsTab = 'trends' | 'balance' | 'body'
type BalanceWindow = '7d' | '30d' | 'all'

type ExerciseStats = {
  id: number
  name: string
  recordType: RecordType
  weightType: WeightType
  bestWeight: number
  maxReps: number
  totalReps: number
  best1RM: number
  sessionCount: number
  lastDate: Date
  tags: string[]
  points: ExerciseTrendPoint[]
}

const CORE_MUSCLE_GROUPS = ['胸部', '背部', '腿部', '肩部', '手臂', '核心'] as const

function estimate1RM(weight: number, reps: number): number {
  if (weight <= 0 || reps <= 0) return 0
  if (reps === 1) return weight
  return Math.round(weight * (1 + reps / 30) * 10) / 10
}

function formatDurationShort(durationSeconds?: number): string | null {
  if (!durationSeconds || durationSeconds < 30) return null
  const mins = Math.max(1, Math.round(durationSeconds / 60))
  if (mins < 60) return `${mins}分钟`
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return m > 0 ? `${h}h${m}m` : `${h}h`
}

export default function HistoryPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const navState = location.state as { expandSessionId?: number; openStatsTab?: StatsTab } | null
  const initialExpandId = navState?.expandSessionId ?? null
  const initialStatsTab = navState?.openStatsTab

  const { sessions, deleteSession, markSessionCompleted } = useHistory()
  const { loadExercisesIntoSession, resumeSession } = useWorkout()
  const { customTags } = useCustomExerciseTags()

  const [expandedId, setExpandedId] = useState<number | null>(initialExpandId)
  const [searchQuery, setSearchQuery] = useState('')
  const [showStats, setShowStats] = useState(() => Boolean(initialStatsTab))
  const [statsTab, setStatsTab] = useState<StatsTab>(initialStatsTab ?? 'trends')
  const [balanceWindow, setBalanceWindow] = useState<BalanceWindow>('30d')
  const [referenceNowMs] = useState(() => Date.now())
  const [statsTag, setStatsTag] = useState(EXERCISE_TAG_ALL)
  const [expandedStatExerciseId, setExpandedStatExerciseId] = useState<number | null>(null)
  const [deleteConfirm, setDeleteConfirm] = useState<number | null>(null)

  const formatDate = (d: Date | string) => {
    const date = new Date(d)
    const now = new Date()
    const diff = now.getTime() - date.getTime()
    const days = Math.floor(diff / (1000 * 60 * 60 * 24))

    const dateStr = date.toLocaleDateString('zh-CN', {
      month: 'short',
      day: 'numeric',
      weekday: 'short',
    })

    if (days === 0) return `今天 ${dateStr}`
    if (days === 1) return `昨天 ${dateStr}`
    return dateStr
  }

  const formatTime = (d: Date | string) => {
    return new Date(d).toLocaleTimeString('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
    })
  }

  const toggleExpand = (id: number) => {
    setExpandedId(expandedId === id ? null : id)
  }

  const handleRepeatWorkout = async (exerciseIds: number[]) => {
    if (exerciseIds.length === 0) return
    await loadExercisesIntoSession(exerciseIds)
    navigate('/workout')
  }

  const handleResumeIncomplete = async (sessionId: number) => {
    const ok = await resumeSession(sessionId)
    if (ok) navigate('/workout')
  }

  const normalizedSearch = searchQuery.trim().toLowerCase()
  const filteredSessions = useMemo(() => {
    if (!normalizedSearch) return sessions
    return sessions.filter(session => {
      if (session.note?.toLowerCase().includes(normalizedSearch)) return true
      return Object.values(session.exerciseGroups).some(group =>
        group.name.toLowerCase().includes(normalizedSearch) ||
        group.tags.some(t => t.toLowerCase().includes(normalizedSearch)),
      )
    })
  }, [normalizedSearch, sessions])

  const stats = useMemo(() => {
    const exerciseMap: Record<number, ExerciseStats> = {}

    const chronological = [...sessions]
      .filter(s => s.completed)
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())

    for (const session of chronological) {
      const sessionDate = new Date(session.date)
      const dateLabel = `${sessionDate.getMonth() + 1}/${sessionDate.getDate()}`

      for (const [eIdStr, group] of Object.entries(session.exerciseGroups)) {
        const eId = Number(eIdStr)
        const completedSets = group.sets.filter(s => s.completed)
        if (completedSets.length === 0) continue

        // 统计最佳表现时跳过热身组（如果全部都是热身组则回退取全部）
        const workingSets = completedSets.filter(s => s.setTag !== 'warmup')
        const effectiveSets = workingSets.length > 0 ? workingSets : completedSets
        const isAssisted = group.recordType === 'weight_reps' && group.weightType === 'assisted'

        if (!exerciseMap[eId]) {
          exerciseMap[eId] = {
            id: eId,
            name: group.name,
            recordType: group.recordType,
            weightType: group.weightType,
            bestWeight: effectiveSets[0].weight,
            maxReps: 0,
            totalReps: 0,
            best1RM: 0,
            sessionCount: 0,
            lastDate: new Date(0),
            tags: group.tags,
            points: [],
          }
        }

        let sessionBestWeight = effectiveSets[0].weight
        let sessionBest1RM = 0
        let sessionMaxReps = 0
        let sessionTotalReps = 0
        let sessionVolume = 0

        for (const set of effectiveSets) {
          if (isAssisted) {
            if (set.weight < exerciseMap[eId].bestWeight) exerciseMap[eId].bestWeight = set.weight
            if (set.weight < sessionBestWeight) sessionBestWeight = set.weight
          } else {
            if (set.weight > exerciseMap[eId].bestWeight) exerciseMap[eId].bestWeight = set.weight
            if (set.weight > sessionBestWeight) sessionBestWeight = set.weight

            if (group.recordType === 'weight_reps') {
              const e1rm = estimate1RM(set.weight, set.reps)
              if (e1rm > exerciseMap[eId].best1RM) exerciseMap[eId].best1RM = e1rm
              if (e1rm > sessionBest1RM) sessionBest1RM = e1rm
            }
          }

          if (set.reps > exerciseMap[eId].maxReps) exerciseMap[eId].maxReps = set.reps
          if (set.reps > sessionMaxReps) sessionMaxReps = set.reps
          sessionTotalReps += set.reps
          exerciseMap[eId].totalReps += set.reps
          if (group.recordType === 'weight_reps') {
            sessionVolume += set.weight * set.reps
          }
        }

        exerciseMap[eId].sessionCount++
        if (sessionDate > exerciseMap[eId].lastDate) {
          exerciseMap[eId].lastDate = sessionDate
        }
        exerciseMap[eId].points.push({
          dateLabel,
          bestWeight: sessionBestWeight,
          est1RM: sessionBest1RM,
          maxReps: sessionMaxReps,
          totalReps: sessionTotalReps,
          volume: Math.round(sessionVolume * 10) / 10,
        })
      }
    }

    return Object.values(exerciseMap).sort((a, b) => b.sessionCount - a.sessionCount)
  }, [sessions])

  // 部位均衡度统计（排除热身组，按正式完成组数统计各部位分布）
  const muscleBalance = useMemo(() => {
    const cutoffMs =
      balanceWindow === '7d'
        ? referenceNowMs - 7 * 24 * 60 * 60 * 1000
        : balanceWindow === '30d'
          ? referenceNowMs - 30 * 24 * 60 * 60 * 1000
          : 0

    const counts: Record<string, number> = {}
    let totalWorkingSets = 0

    for (const session of sessions) {
      if (!session.completed) continue
      if (cutoffMs > 0 && new Date(session.date).getTime() < cutoffMs) continue

      for (const group of Object.values(session.exerciseGroups)) {
        const workingCount = group.sets.filter(s => s.completed && s.setTag !== 'warmup').length
        if (workingCount === 0) continue
        totalWorkingSets += workingCount

        if (group.tags.length === 0) {
          counts[EXERCISE_TAG_UNCATEGORIZED] = (counts[EXERCISE_TAG_UNCATEGORIZED] ?? 0) + workingCount
        } else {
          for (const tag of group.tags) {
            counts[tag] = (counts[tag] ?? 0) + workingCount
          }
        }
      }
    }

    const items = Object.entries(counts)
      .map(([tag, sets]) => ({
        tag,
        sets,
        percent: totalWorkingSets > 0 ? Math.round((sets / totalWorkingSets) * 100) : 0,
      }))
      .sort((a, b) => b.sets - a.sets)

    const missingCoreGroups = CORE_MUSCLE_GROUPS.filter(g => !counts[g])
    return { items, totalWorkingSets, missingCoreGroups }
  }, [balanceWindow, referenceNowMs, sessions])

  const statsTags = [...EXERCISE_TAGS, ...customTags.map(tag => tag.name)]
  const tagColors = Object.fromEntries(customTags.map(tag => [tag.name, tag.color]))
  const filteredStats = statsTag === EXERCISE_TAG_ALL
    ? stats
    : statsTag === EXERCISE_TAG_UNCATEGORIZED
      ? stats.filter(stat => stat.tags.length === 0)
      : stats.filter(stat => stat.tags.includes(statsTag))

  const openStats = (tab: StatsTab = 'trends') => {
    setStatsTab(tab)
    setStatsTag(EXERCISE_TAG_ALL)
    setExpandedStatExerciseId(stats[0]?.id ?? null)
    setShowStats(true)
  }

  return (
    <div className="px-4 pt-6 pb-4 max-w-lg mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-5">
        <div>
          <h1 className="text-2xl font-bold text-text">训练历史</h1>
          <p className="text-text3 text-sm mt-1">{sessions.length} 次训练</p>
        </div>
        <button
          type="button"
          onClick={() => openStats('trends')}
          className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-surface border border-border text-text2 text-sm active:bg-surface2 transition-colors"
        >
          <BarChart3 size={16} className="text-accent" />
          统计与趋势
        </button>
      </div>

      {/* Search Bar */}
      {sessions.length > 0 && (
        <div className="relative mb-4">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-text3" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="按动作名称或备注搜索记录..."
            className="w-full bg-surface border border-border rounded-xl pl-10 pr-9 py-2.5 text-sm text-text placeholder-text3 focus:outline-none focus:border-accent"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-text3 hover:text-text"
              aria-label="清空搜索"
            >
              <X size={15} />
            </button>
          )}
        </div>
      )}

      {/* Session List */}
      {sessions.length === 0 ? (
        <div className="bg-surface border border-border rounded-xl p-8 text-center">
          <Dumbbell size={40} className="text-text3 mx-auto mb-3" />
          <p className="text-text2">还没有训练记录</p>
          <p className="text-text3 text-xs mt-1">开始训练后这里会显示历史记录</p>
        </div>
      ) : filteredSessions.length === 0 ? (
        <div className="bg-surface border border-border rounded-xl p-8 text-center">
          <p className="text-text3 text-sm">没有匹配「{searchQuery.trim()}」的训练记录</p>
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            className="text-accent text-sm mt-2"
          >
            显示全部记录
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          {filteredSessions.map((session) => {
            const isExpanded = expandedId === session.id
            const exerciseCount = Object.keys(session.exerciseGroups).length
            const durationLabel = formatDurationShort(session.durationSeconds)

            return (
              <div
                key={session.id}
                className="bg-surface border border-border rounded-xl overflow-hidden"
              >
                <div className="w-full p-4 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => toggleExpand(session.id!)}
                    className="flex-1 flex items-center justify-between text-left min-w-0 active:opacity-80 transition-opacity"
                  >
                    <div className="min-w-0 pr-2">
                      <div className="flex items-center gap-2">
                        <p className="font-medium text-text text-sm truncate">
                          {formatDate(session.date)}
                        </p>
                        <span className={`px-1.5 py-0.5 rounded text-xs flex-shrink-0 ${
                          session.completed
                            ? 'bg-accent/10 text-accent'
                            : 'bg-warn/10 text-warn'
                        }`}>
                          {session.completed ? '完成' : '未完成'}
                        </span>
                      </div>
                      <p className="text-xs text-text3 mt-0.5 truncate">
                        {formatTime(session.date)}
                        {durationLabel && ` · ${durationLabel}`}
                        {` · ${exerciseCount} 项目 · ${session.totalSets} 组`}
                        {session.totalVolume > 0 && ` · ${session.totalVolume.toLocaleString()}kg`}
                      </p>
                      {session.note && (
                        <p className="text-xs text-text2 mt-1.5 flex items-center gap-1 truncate">
                          <MessageSquare size={11} className="text-accent flex-shrink-0" />
                          <span className="truncate">{session.note}</span>
                        </p>
                      )}
                    </div>
                    {isExpanded ? (
                      <ChevronUp size={18} className="text-text3 flex-shrink-0" />
                    ) : (
                      <ChevronDown size={18} className="text-text3 flex-shrink-0" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteConfirm(session.id!)}
                    className="w-8 h-8 rounded-full flex items-center justify-center text-text3 hover:text-danger hover:bg-surface2 transition-colors flex-shrink-0"
                    aria-label="删除训练记录"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>

                {/* Expanded detail */}
                {isExpanded && (
                  <div className="border-t border-border px-4 py-3 space-y-3">
                    {session.note && (
                      <div className="rounded-lg bg-surface2/70 px-3 py-2 text-xs text-text2 leading-relaxed">
                        备注：{session.note}
                      </div>
                    )}

                    {Object.entries(session.exerciseGroups).length === 0 ? (
                      <p className="text-xs text-text3">尚未录入具体组数</p>
                    ) : (
                      Object.entries(session.exerciseGroups).map(([eId, group]) => (
                        <div key={eId}>
                          <div className="flex items-center gap-1.5 mb-1.5">
                            <h4 className="text-sm font-medium text-accent">
                              {group.name}
                            </h4>
                            {group.recordType === 'weight_reps' && group.weightType === 'assisted' && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] bg-warn/15 text-warn">
                                辅助
                              </span>
                            )}
                          </div>
                          <div className="flex gap-2 flex-wrap">
                            {group.sets.map((set) => (
                              <div
                                key={set.id}
                                className={`px-3 py-1.5 rounded-lg text-xs font-mono flex items-center gap-1 ${
                                  set.setTag === 'warmup'
                                    ? 'bg-surface2/70 text-text2 border border-dashed border-border'
                                    : set.setTag === 'failure'
                                      ? 'bg-warn/12 text-warn border border-warn/30'
                                      : set.completed
                                        ? 'bg-surface2 text-text'
                                        : 'bg-surface2 text-text3 line-through'
                                }`}
                              >
                                {set.setTag === 'warmup' && <span className="text-[10px] font-sans opacity-80">热</span>}
                                {set.setTag === 'failure' && <span className="text-[10px] font-sans">竭</span>}
                                <span className="text-text3">#{set.setNumber}</span>
                                <span>{formatSetMetrics(set, group.recordType)}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))
                    )}

                    {!session.completed ? (
                      <div className="flex gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => void handleResumeIncomplete(session.id!)}
                          className="flex-1 py-2.5 rounded-lg bg-accent text-on-accent text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-[0.99]"
                        >
                          <Play size={13} fill="currentColor" />
                          继续本次训练
                        </button>
                        <button
                          type="button"
                          onClick={() => void markSessionCompleted(session.id!)}
                          className="flex-1 py-2.5 rounded-lg bg-surface2 border border-border text-text2 text-xs font-medium flex items-center justify-center gap-1.5 active:bg-border"
                        >
                          <CheckCircle size={13} />
                          标记为已完成
                        </button>
                      </div>
                    ) : (
                      session.orderedExerciseIds.length > 0 && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => void handleRepeatWorkout(session.orderedExerciseIds)}
                            className="w-full py-2.5 rounded-lg bg-accent/12 border border-accent/35 text-accent text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-[0.99] transition-transform"
                          >
                            <RotateCcw size={13} />
                            按此动作组合再练一次
                          </button>
                        </div>
                      )
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* Stats, Muscle Balance & Body Weight Modal */}
      <Modal open={showStats} onClose={() => setShowStats(false)} title="数据统计与身体记录">
        <div className="space-y-4">
          {/* 3-Tab Switcher */}
          <div className="grid grid-cols-3 gap-1.5 bg-surface2 p-1 rounded-xl border border-border">
            {([
              { id: 'trends' as const, label: '动作趋势' },
              { id: 'balance' as const, label: '部位均衡' },
              { id: 'body' as const, label: '体重记录' },
            ]).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatsTab(tab.id)}
                className={`py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  statsTab === tab.id
                    ? 'bg-accent text-on-accent'
                    : 'text-text3 hover:text-text'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {statsTab === 'trends' && (
            <div className="space-y-3">
              <div>
                <p className="text-xs text-text3 mb-2">按标签筛选（点击动作卡片查看进步曲线）</p>
                <div className="flex flex-wrap gap-2">
                  {[EXERCISE_TAG_ALL, EXERCISE_TAG_UNCATEGORIZED, ...statsTags].map(tag => {
                    const active = statsTag === tag
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => setStatsTag(tag)}
                        className={`px-2.5 py-1 rounded-full text-xs border transition-colors ${
                          active
                            ? 'bg-accent text-on-accent border-accent'
                            : 'bg-surface2 text-text3 border-border hover:border-accent/50'
                        }`}
                        style={
                          active && tagColors[tag]
                            ? {
                                backgroundColor: tagColors[tag],
                                borderColor: tagColors[tag],
                                color: getContrastTextHex(tagColors[tag]),
                              }
                            : undefined
                        }
                      >
                        {tag}
                      </button>
                    )
                  })}
                </div>
              </div>

              {filteredStats.length === 0 ? (
                <p className="text-text3 text-sm text-center py-4">该标签下暂无统计数据</p>
              ) : (
                filteredStats.map((stat) => {
                  const showChart = expandedStatExerciseId === stat.id
                  const isAssisted = stat.recordType === 'weight_reps' && stat.weightType === 'assisted'
                  return (
                    <div
                      key={stat.id}
                      className={`bg-surface2 border rounded-xl p-3 transition-colors ${
                        showChart ? 'border-accent/60' : 'border-border'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedStatExerciseId(showChart ? null : stat.id)}
                        className="w-full text-left"
                      >
                        <div className="flex items-center justify-between mb-1.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <h4 className="font-medium text-text text-sm truncate">{stat.name}</h4>
                            {isAssisted && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] bg-warn/15 text-warn flex-shrink-0">
                                辅助·越轻越强
                              </span>
                            )}
                          </div>
                          <span className="inline-flex items-center gap-1 text-xs text-text3 flex-shrink-0">
                            <TrendingUp size={13} className="text-accent" />
                            {stat.sessionCount} 次训练
                          </span>
                        </div>
                        {stat.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1 mb-2">
                            {stat.tags.slice(0, 2).map(tag => (
                              <span
                                key={tag}
                                className="px-1.5 py-0.5 rounded-full text-[10px] bg-accent/10 text-accent border border-accent/30"
                                style={tagColors[tag] ? { color: tagColors[tag], borderColor: tagColors[tag] } : undefined}
                              >
                                {tag}
                              </span>
                            ))}
                            {stat.tags.length > 2 && <span className="text-[10px] text-text3">+{stat.tags.length - 2}</span>}
                          </div>
                        )}
                        {stat.recordType === 'reps_only' ? (
                          <div className="grid grid-cols-2 gap-2 text-xs">
                            <div>
                              <span className="text-text3">单组最多: </span>
                              <span className="text-warn font-medium">{stat.maxReps} 次</span>
                            </div>
                            <div>
                              <span className="text-text3">累计次数: </span>
                              <span className="text-accent font-medium">{stat.totalReps} 次</span>
                            </div>
                          </div>
                        ) : stat.recordType === 'duration' ? (
                          <div className="grid grid-cols-2 gap-2 text-xs">
                            <div>
                              <span className="text-text3">单组最长: </span>
                              <span className="text-warn font-medium">{formatDurationSecondsCompact(stat.maxReps)}</span>
                            </div>
                            <div>
                              <span className="text-text3">累计时长: </span>
                              <span className="text-accent font-medium">{formatDurationSecondsCompact(stat.totalReps)}</span>
                            </div>
                          </div>
                        ) : stat.recordType === 'cardio' ? (
                          <div className="grid grid-cols-2 gap-2 text-xs">
                            <div>
                              <span className="text-text3">累计时长: </span>
                              <span className="text-accent font-medium">{stat.totalReps} 分钟</span>
                            </div>
                            <div>
                              <span className="text-text3">单次最远: </span>
                              <span className="text-warn font-medium">{stat.bestWeight} km</span>
                            </div>
                          </div>
                        ) : isAssisted ? (
                          <div className="grid grid-cols-2 gap-2 text-xs">
                            <div>
                              <span className="text-text3">最佳(最轻)辅助: </span>
                              <span className="text-warn font-medium">{stat.bestWeight}kg</span>
                            </div>
                            <div>
                              <span className="text-text3">最多次数: </span>
                              <span className="text-accent font-medium">{stat.maxReps}次</span>
                            </div>
                          </div>
                        ) : (
                          <div className="grid grid-cols-3 gap-2 text-xs">
                            <div>
                              <span className="text-text3">最大: </span>
                              <span className="text-warn font-medium">{stat.bestWeight}kg</span>
                            </div>
                            <div>
                              <span className="text-text3">1RM: </span>
                              <span className="text-text font-medium">{stat.best1RM}kg</span>
                            </div>
                            <div>
                              <span className="text-text3">最多次: </span>
                              <span className="text-accent font-medium">{stat.maxReps}次</span>
                            </div>
                          </div>
                        )}
                      </button>

                      {showChart && (
                        <ExerciseTrendChart
                          points={stat.points}
                          recordType={stat.recordType}
                          weightType={stat.weightType}
                        />
                      )}
                    </div>
                  )
                })
              )}
            </div>
          )}

          {statsTab === 'balance' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs text-text3">
                  共 {muscleBalance.totalWorkingSets} 个正式组（不含热身组）
                </span>
                <div className="flex gap-1">
                  {([
                    { id: '7d' as const, label: '近7天' },
                    { id: '30d' as const, label: '近30天' },
                    { id: 'all' as const, label: '全部' },
                  ]).map(win => (
                    <button
                      key={win.id}
                      type="button"
                      onClick={() => setBalanceWindow(win.id)}
                      className={`px-2 py-0.5 rounded text-[11px] border ${
                        balanceWindow === win.id
                          ? 'bg-accent text-on-accent border-accent font-medium'
                          : 'bg-surface2 text-text3 border-border'
                      }`}
                    >
                      {win.label}
                    </button>
                  ))}
                </div>
              </div>

              {muscleBalance.items.length === 0 ? (
                <p className="text-xs text-text3 text-center py-6">该时间窗口内暂无已完成的训练组</p>
              ) : (
                <div className="space-y-2.5 rounded-xl bg-surface2 border border-border p-3">
                  {muscleBalance.items.map(item => (
                    <div key={item.tag} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-text">{item.tag}</span>
                        <span className="text-text3 font-mono">
                          {item.sets} 组 ({item.percent}%)
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-surface overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${Math.max(4, item.percent)}%`,
                            backgroundColor: tagColors[item.tag] || 'var(--color-accent)',
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {muscleBalance.totalWorkingSets > 0 && muscleBalance.missingCoreGroups.length > 0 && (
                <div className="rounded-xl bg-warn/10 border border-warn/30 p-3 text-xs text-warn">
                  均衡度提示：当前周期内暂未涉及「{muscleBalance.missingCoreGroups.join('、')}」，下次可适当安排补充。
                </div>
              )}
            </div>
          )}

          {statsTab === 'body' && <BodyMetricsPanel />}
        </div>
      </Modal>

      {/* Delete Confirmation */}
      <Modal open={deleteConfirm !== null} onClose={() => setDeleteConfirm(null)} title="删除训练记录">
        <div className="space-y-4">
          <p className="text-text2 text-sm">
            确定要删除这条训练记录吗？相关的组数数据也会被删除。此操作不可撤销。
          </p>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => setDeleteConfirm(null)}
              className="flex-1 bg-surface2 text-text border border-border py-3 rounded-lg font-medium"
            >
              取消
            </button>
            <button
              type="button"
              onClick={async () => {
                if (deleteConfirm !== null) {
                  await deleteSession(deleteConfirm)
                  setDeleteConfirm(null)
                  setExpandedId(null)
                }
              }}
              className="flex-1 bg-danger text-white py-3 rounded-lg font-medium"
            >
              删除
            </button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
