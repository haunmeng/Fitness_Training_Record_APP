import { useState, useEffect, useRef, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Plus, Minus, X, Flag, ChevronRight,
  Timer, Dumbbell, Trophy, RotateCcw, Play, Pause, Trash2,
  Search, Bookmark, BookmarkPlus, Edit3, CheckCircle2, Check,
  Volume2, VolumeX, ArrowUp, ArrowDown, History as HistoryIcon,
} from 'lucide-react'
import { useExercises } from '../hooks/useExercises'
import { useWorkout } from '../hooks/useWorkout'
import { useWorkoutTemplates } from '../hooks/useWorkoutTemplates'
import WorkoutSetTracker from '../components/WorkoutSetTracker'
import Modal from '../components/Modal'
import {
  EXERCISE_TAGS,
  EXERCISE_TAG_ALL,
  EXERCISE_TAG_UNCATEGORIZED,
  computeSetVolumeKg,
  formatDurationSecondsCompact,
  formatSetMetrics,
  getRecordType,
  type ActiveSet,
  type RecordType,
  type SetTag,
  type WeightType,
  type WorkoutTemplate,
} from '../types'
import { useCustomExerciseTags } from '../hooks/useCustomExerciseTags'
import { REST_TIMER_PRESETS, triggerHaptic } from '../contexts/WorkoutConfig'

interface EditingSetState {
  exerciseId: number
  exerciseName: string
  recordType: RecordType
  set: ActiveSet
  weight: string
  reps: string
  setTag: SetTag
}

const SET_TAG_OPTIONS: Array<{ id: SetTag; label: string }> = [
  { id: 'normal', label: '正式组' },
  { id: 'warmup', label: '热身组' },
  { id: 'failure', label: '力竭组' },
]

function stepDecimal(raw: string, delta: number): string {
  const base = Number(raw) || 0
  const next = Math.max(0, Math.round((base + delta) * 100) / 100)
  return String(next)
}

function stepInt(raw: string, delta: number): string {
  const base = Number(raw) || 0
  const next = Math.max(0, Math.round(base + delta))
  return String(next)
}

function formatDurationMinutes(startDate: Date | undefined, endMs: number): string {
  if (!startDate) return '1 分钟'
  const diffSec = Math.max(60, Math.round((endMs - new Date(startDate).getTime()) / 1000))
  const totalMin = Math.round(diffSec / 60)
  if (totalMin < 60) return `${totalMin} 分钟`
  const hours = Math.floor(totalMin / 60)
  const mins = totalMin % 60
  return mins > 0 ? `${hours} 小时 ${mins} 分` : `${hours} 小时`
}

export default function WorkoutPage() {
  const navigate = useNavigate()
  const { exercises, addExercise } = useExercises()
  const { customTags } = useCustomExerciseTags()
  const { templates, addTemplate, updateTemplate, deleteTemplate } = useWorkoutTemplates()
  const {
    sessionId,
    currentSession,
    activeExercises,
    selectedExerciseId,
    draftInputs,
    previousSetsByExercise,
    latestPr,
    clearLatestPr,
    startSession,
    selectExercise,
    setDraftInput,
    addExerciseToSession,
    loadExercisesIntoSession,
    moveActiveExercise,
    saveWorkingReference,
    addSet,
    updateSet,
    deleteSet,
    finishSession,
    discardSession,
    removeActiveExercise,
    timerMode,
    timerTargetSeconds,
    timerCustomSeconds,
    timerSeconds,
    timerRunning,
    timerFinished,
    timerSoundEnabled,
    setTimerSoundEnabled,
    toggleTimer,
    resetTimer,
    setTimerPreset,
    setCustomCountdown,
    adjustTimerSeconds,
  } = useWorkout()

  // Exercise picker state
  const [showPicker, setShowPicker] = useState(false)
  const [pickerTag, setPickerTag] = useState(EXERCISE_TAG_ALL)
  const [pickerQuery, setPickerQuery] = useState('')
  const [quickRecordType, setQuickRecordType] = useState<RecordType>('weight_reps')
  const [quickWeightType, setQuickWeightType] = useState<WeightType>('normal')

  // Workout templates modal state
  const [showTemplatesModal, setShowTemplatesModal] = useState(false)
  const [editingTemplate, setEditingTemplate] = useState<WorkoutTemplate | null>(null)
  const [isCreatingTemplate, setIsCreatingTemplate] = useState(false)
  const [templateName, setTemplateName] = useState('')
  const [templateExerciseIds, setTemplateExerciseIds] = useState<number[]>([])
  const [templateError, setTemplateError] = useState('')

  // Timer panel & custom seconds input
  const [showTimerPanel, setShowTimerPanel] = useState(false)
  const [customSecondsInput, setCustomSecondsInput] = useState(() => String(timerCustomSeconds))

  // Reference saved feedback
  const [savedRefExerciseId, setSavedRefExerciseId] = useState<number | null>(null)

  // Single set edit modal state
  const [editingSet, setEditingSet] = useState<EditingSetState | null>(null)

  // Finish & summary state
  const [showFinish, setShowFinish] = useState(false)
  const [finishOpenedAtMs, setFinishOpenedAtMs] = useState(0)
  const [sessionNote, setSessionNote] = useState('')

  // Remove exercise confirmation
  const [removeExerciseTarget, setRemoveExerciseTarget] = useState<{ id: number; name: string; setCount: number } | null>(null)

  const repsInputRef = useRef<HTMLInputElement | null>(null)

  const pickerTags = [...EXERCISE_TAGS, ...customTags.map(tag => tag.name)]
  const normalizedQuery = pickerQuery.trim().toLowerCase()

  const filteredPickerExercises = useMemo(() => {
    const byTag = pickerTag === EXERCISE_TAG_ALL
      ? exercises
      : pickerTag === EXERCISE_TAG_UNCATEGORIZED
        ? exercises.filter(exercise => !exercise.tags?.length)
        : exercises.filter(exercise => exercise.tags?.includes(pickerTag))

    if (!normalizedQuery) return byTag
    return byTag.filter(exercise =>
      exercise.name.toLowerCase().includes(normalizedQuery) ||
      (exercise.tags?.some(tag => tag.toLowerCase().includes(normalizedQuery)) ?? false),
    )
  }, [exercises, normalizedQuery, pickerTag])

  const canQuickCreate = useMemo(() => {
    const trimmed = pickerQuery.trim()
    if (!trimmed) return false
    return !exercises.some(item => item.name.trim().toLowerCase() === trimmed.toLowerCase())
  }, [exercises, pickerQuery])

  const exerciseNameMap = useMemo(() => {
    const map = new Map<number, string>()
    for (const item of exercises) {
      if (item.id != null) map.set(item.id, item.name)
    }
    return map
  }, [exercises])

  const workoutSummary = useMemo(() => {
    let totalSets = 0
    let totalVolume = 0
    for (const ae of activeExercises) {
      const rType = getRecordType(ae.exercise)
      for (const s of ae.sets) {
        if (s.completed) {
          totalSets++
          totalVolume += computeSetVolumeKg(s, rType)
        }
      }
    }
    return {
      totalSets,
      totalVolume: Math.round(totalVolume * 10) / 10,
    }
  }, [activeExercises])

  const isPresetTarget = (REST_TIMER_PRESETS as readonly number[]).includes(timerTargetSeconds)

  useEffect(() => {
    if (!sessionId) {
      void startSession()
    }
  }, [sessionId, startSession])

  // 训练页保持屏幕常亮（Wake Lock API）
  useEffect(() => {
    if (activeExercises.length === 0) return
    if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return

    let sentinel: WakeLockSentinel | null = null
    let disposed = false

    const acquireWakeLock = async () => {
      try {
        if (disposed || document.visibilityState !== 'visible') return
        sentinel = await navigator.wakeLock.request('screen')
      } catch {
        // 设备省电模式或权限不支持时静默降级
      }
    }

    void acquireWakeLock()

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void acquireWakeLock()
      }
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      if (sentinel) {
        void sentinel.release().catch(() => {})
      }
    }
  }, [activeExercises.length])

  const formatTimer = (s: number) => {
    const min = Math.floor(s / 60)
    const sec = s % 60
    return `${min.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`
  }

  const closePicker = () => {
    setShowPicker(false)
    setPickerTag(EXERCISE_TAG_ALL)
    setPickerQuery('')
    setQuickRecordType('weight_reps')
    setQuickWeightType('normal')
  }

  const handleSelectFromPicker = async (exerciseId: number) => {
    const exercise = exercises.find(e => e.id === exerciseId)
    if (!exercise) return
    await addExerciseToSession(exercise)
    closePicker()
    setTimeout(() => repsInputRef.current?.focus(), 100)
  }

  const handleQuickCreateAndSelect = async () => {
    const name = pickerQuery.trim()
    if (!name) return
    const autoTags =
      pickerTag !== EXERCISE_TAG_ALL && pickerTag !== EXERCISE_TAG_UNCATEGORIZED
        ? [pickerTag]
        : []
    const resolvedWeightType = quickRecordType === 'weight_reps' ? quickWeightType : 'normal'
    const newId = await addExercise(name, {
      tags: autoTags,
      recordType: quickRecordType,
      weightType: resolvedWeightType,
    })
    await addExerciseToSession({
      id: newId,
      name,
      tags: autoTags,
      recordType: quickRecordType,
      weightType: resolvedWeightType,
      createdAt: new Date(),
    })
    closePicker()
    setTimeout(() => repsInputRef.current?.focus(), 100)
  }

  const handleApplyCustomCountdown = () => {
    const num = Number(customSecondsInput)
    if (!Number.isFinite(num) || num < 5) {
      setCustomSecondsInput('10')
      setCustomCountdown(10)
      return
    }
    const clamped = Math.min(3600, Math.round(num))
    setCustomSecondsInput(String(clamped))
    setCustomCountdown(clamped)
  }

  const handleApplyTemplate = async (template: WorkoutTemplate) => {
    await loadExercisesIntoSession(template.exerciseIds)
    setShowTemplatesModal(false)
    setTimeout(() => repsInputRef.current?.focus(), 100)
  }

  const openSaveCurrentAsTemplate = () => {
    const currentIds = activeExercises
      .map(ae => ae.exercise.id)
      .filter((id): id is number => id != null)
    setEditingTemplate(null)
    setIsCreatingTemplate(true)
    setTemplateName('')
    setTemplateExerciseIds(currentIds)
    setTemplateError('')
    setShowTemplatesModal(true)
  }

  const openTemplateManager = () => {
    setEditingTemplate(null)
    setIsCreatingTemplate(templates.length === 0)
    setTemplateName('')
    setTemplateExerciseIds([])
    setTemplateError('')
    setShowTemplatesModal(true)
  }

  const startEditTemplate = (tpl: WorkoutTemplate) => {
    setEditingTemplate(tpl)
    setIsCreatingTemplate(true)
    setTemplateName(tpl.name)
    setTemplateExerciseIds(tpl.exerciseIds)
    setTemplateError('')
  }

  const toggleTemplateExercise = (id: number) => {
    setTemplateExerciseIds(prev =>
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id],
    )
    setTemplateError('')
  }

  const moveTemplateExercise = (id: number, direction: -1 | 1) => {
    setTemplateExerciseIds(prev => {
      const idx = prev.indexOf(id)
      const target = idx + direction
      if (idx < 0 || target < 0 || target >= prev.length) return prev
      const next = [...prev]
      const [moved] = next.splice(idx, 1)
      next.splice(target, 0, moved)
      return next
    })
  }

  const handleSaveTemplate = async () => {
    const trimmed = templateName.trim()
    if (!trimmed) {
      setTemplateError('请输入模板名称（如：推胸日、练腿日）')
      return
    }
    if (templateExerciseIds.length === 0) {
      setTemplateError('请至少勾选 1 个训练项目')
      return
    }
    if (editingTemplate?.id != null) {
      await updateTemplate(editingTemplate.id, trimmed, templateExerciseIds)
    } else {
      await addTemplate(trimmed, templateExerciseIds)
    }
    setEditingTemplate(null)
    setIsCreatingTemplate(false)
    setTemplateName('')
    setTemplateExerciseIds([])
    setTemplateError('')
  }

  const handleSwitchCard = (exerciseId: number) => {
    if (exerciseId === selectedExerciseId) return
    triggerHaptic(10)
    selectExercise(exerciseId)
    setTimeout(() => repsInputRef.current?.focus(), 80)
  }

  const handleAddSet = async (exerciseId: number, recordType: RecordType) => {
    const draft = draftInputs[exerciseId]
    const repsRaw = draft?.reps ?? ''
    const numReps = Number(repsRaw)
    if (!repsRaw || !Number.isFinite(numReps) || numReps <= 0) return

    let numWeight = 0
    if (recordType === 'weight_reps') {
      if (draft?.weight === '' || draft?.weight == null) return
      numWeight = Number(draft.weight)
      if (!Number.isFinite(numWeight) || numWeight < 0) return
    } else if (recordType === 'cardio') {
      numWeight = draft?.weight ? Math.max(0, Number(draft.weight) || 0) : 0
    }

    await addSet(exerciseId, numWeight, numReps, draft?.setTag ?? 'normal')
    setTimeout(() => repsInputRef.current?.focus(), 80)
  }

  const handleSaveAsReference = async (
    exerciseId: number,
    recordType: RecordType,
    currentSetCount: number,
  ) => {
    const draft = draftInputs[exerciseId]
    const numReps = Number(draft?.reps ?? '')
    if (!draft?.reps || !Number.isFinite(numReps) || numReps <= 0) return

    const numWeight =
      recordType === 'weight_reps' || recordType === 'cardio'
        ? Math.max(0, Number(draft.weight || 0))
        : 0

    await saveWorkingReference(exerciseId, numWeight, numReps, currentSetCount > 0 ? currentSetCount : undefined)
    setSavedRefExerciseId(exerciseId)
    setTimeout(() => {
      setSavedRefExerciseId(prev => (prev === exerciseId ? null : prev))
    }, 2000)
  }

  const openEditSetModal = (
    exerciseId: number,
    exerciseName: string,
    recordType: RecordType,
    set: ActiveSet,
  ) => {
    if (set.id == null) return
    triggerHaptic(12)
    setEditingSet({
      exerciseId,
      exerciseName,
      recordType,
      set,
      weight: String(set.weight),
      reps: String(set.reps),
      setTag: set.setTag ?? 'normal',
    })
  }

  const handleSaveEditedSet = async () => {
    if (!editingSet || editingSet.set.id == null) return
    const numReps = Number(editingSet.reps)
    if (!editingSet.reps || !Number.isFinite(numReps) || numReps <= 0) return

    let numWeight = 0
    if (editingSet.recordType === 'weight_reps') {
      if (editingSet.weight === '') return
      numWeight = Number(editingSet.weight)
      if (!Number.isFinite(numWeight) || numWeight < 0) return
    } else if (editingSet.recordType === 'cardio') {
      numWeight = editingSet.weight ? Math.max(0, Number(editingSet.weight) || 0) : 0
    }

    await updateSet(editingSet.set.id, editingSet.exerciseId, numWeight, numReps, editingSet.setTag)
    setEditingSet(null)
  }

  const handleDeleteEditedSet = async () => {
    if (!editingSet || editingSet.set.id == null) return
    await deleteSet(editingSet.set.id, editingSet.exerciseId)
    setEditingSet(null)
  }

  const handleConfirmRemoveExercise = async () => {
    if (!removeExerciseTarget) return
    await removeActiveExercise(removeExerciseTarget.id)
    setRemoveExerciseTarget(null)
  }

  const openFinishModal = () => {
    setFinishOpenedAtMs(Date.now())
    setSessionNote(currentSession?.note ?? '')
    setShowFinish(true)
  }

  const handleFinish = async () => {
    await finishSession(sessionNote)
    setSessionNote('')
    setShowFinish(false)
    navigate('/')
  }

  const handleDiscard = async () => {
    await discardSession()
    setSessionNote('')
    setShowFinish(false)
    navigate('/')
  }

  if (!sessionId) {
    return (
      <div className="px-4 pt-6 max-w-lg mx-auto">
        <div className="bg-surface border border-border rounded-xl p-8 text-center mt-20">
          <Dumbbell size={40} className="text-text3 mx-auto mb-3" />
          <p className="text-text2">准备中...</p>
        </div>
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col max-w-lg mx-auto">
      {/* Top Bar */}
      <div className="px-4 pt-4 pb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-bold text-text">训练</h1>
          <button
            type="button"
            onClick={openTemplateManager}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-surface2 border border-border text-xs text-text2 hover:border-accent/50 active:scale-95 transition-all"
          >
            <Bookmark size={12} className="text-accent" />
            模板
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (!showTimerPanel) {
                setCustomSecondsInput(String(timerMode === 'countdown' ? timerTargetSeconds : timerCustomSeconds))
              }
              setShowTimerPanel(prev => !prev)
            }}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-mono border transition-all active:scale-95 ${
              timerFinished
                ? 'bg-warn/20 text-warn border-warn animate-pulse'
                : timerRunning
                  ? 'bg-accent/15 text-accent border-accent/40'
                  : 'bg-surface2 text-text2 border-border'
            }`}
            aria-label="打开或收起休息计时面板"
          >
            <Timer size={15} />
            <span>{timerFinished ? '休息到点' : formatTimer(timerSeconds)}</span>
          </button>
          <button
            type="button"
            onClick={openFinishModal}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-accent text-on-accent text-sm font-semibold active:scale-95 transition-transform"
          >
            <Flag size={15} />
            结束
          </button>
        </div>
      </div>

      {/* Collapsible Rest Timer Controls */}
      {showTimerPanel && (
        <div className="mx-4 mb-3 rounded-xl bg-surface border border-border p-3 space-y-2.5 shadow-lg">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-text3">
              组间歇计时（完成一组后自动开始）
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setTimerSoundEnabled(!timerSoundEnabled)}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border ${
                  timerSoundEnabled
                    ? 'bg-accent/12 border-accent/35 text-accent'
                    : 'bg-surface2 border-border text-text3'
                }`}
                aria-label="切换倒计时提示音"
              >
                {timerSoundEnabled ? <Volume2 size={12} /> : <VolumeX size={12} />}
                {timerSoundEnabled ? '提示音开' : '静音'}
              </button>
              <span className="text-sm font-mono font-semibold text-accent">
                {timerMode === 'countdown' ? formatTimer(timerSeconds) : `+${formatTimer(timerSeconds)}`}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {REST_TIMER_PRESETS.map(sec => {
              const active = timerMode === 'countdown' && timerTargetSeconds === sec
              return (
                <button
                  key={sec}
                  type="button"
                  onClick={() => {
                    setCustomSecondsInput(String(sec))
                    setTimerPreset('countdown', sec)
                  }}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                    active
                      ? 'bg-accent text-on-accent border-accent'
                      : 'bg-surface2 text-text2 border-border'
                  }`}
                >
                  {sec >= 120 ? `${sec / 60}分` : `${sec}秒`}
                </button>
              )
            })}
            {!isPresetTarget && timerMode === 'countdown' && (
              <span className="px-2.5 py-1 rounded-lg text-xs font-medium bg-accent text-on-accent border border-accent">
                自定义 {timerTargetSeconds}秒
              </span>
            )}
            <button
              type="button"
              onClick={() => setTimerPreset('stopwatch')}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                timerMode === 'stopwatch'
                  ? 'bg-accent text-on-accent border-accent'
                  : 'bg-surface2 text-text2 border-border'
              }`}
            >
              正计时
            </button>
          </div>

          <div className="flex items-center gap-2 pt-0.5">
            <span className="text-xs text-text3 flex-shrink-0">自定义秒数</span>
            <div className="flex items-center flex-1 min-w-0">
              <button
                type="button"
                onClick={() => {
                  const next = Math.max(5, (Number(customSecondsInput) || 60) - 15)
                  setCustomSecondsInput(String(next))
                }}
                className="w-7 h-8 bg-surface2 border border-border rounded-l-lg flex items-center justify-center text-text2 active:bg-border flex-shrink-0"
                aria-label="减少 15 秒"
              >
                <Minus size={12} />
              </button>
              <input
                type="number"
                min={5}
                max={3600}
                value={customSecondsInput}
                onChange={e => setCustomSecondsInput(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') handleApplyCustomCountdown()
                }}
                placeholder="秒"
                className="w-full min-w-0 h-8 bg-surface2 border-y border-border text-center text-xs font-mono text-text focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  const next = Math.min(3600, (Number(customSecondsInput) || 60) + 15)
                  setCustomSecondsInput(String(next))
                }}
                className="w-7 h-8 bg-surface2 border border-border rounded-r-lg flex items-center justify-center text-text2 active:bg-border flex-shrink-0"
                aria-label="增加 15 秒"
              >
                <Plus size={12} />
              </button>
            </div>
            <button
              type="button"
              onClick={handleApplyCustomCountdown}
              className="px-3 h-8 rounded-lg bg-accent/15 border border-accent/40 text-accent text-xs font-semibold flex-shrink-0 active:scale-95"
            >
              设为倒计时
            </button>
          </div>

          <div className="flex items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={toggleTimer}
              className="flex-1 py-2 rounded-lg bg-accent text-on-accent text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform"
            >
              {timerRunning ? <Pause size={14} /> : <Play size={14} />}
              {timerRunning ? '暂停' : timerFinished ? '重新倒计时' : '开始'}
            </button>
            {timerMode === 'countdown' && (
              <button
                type="button"
                onClick={() => adjustTimerSeconds(15)}
                className="px-3 py-2 rounded-lg bg-surface2 border border-border text-text text-xs font-medium active:bg-border transition-colors"
              >
                临时+15秒
              </button>
            )}
            <button
              type="button"
              onClick={resetTimer}
              className="px-3 py-2 rounded-lg bg-surface2 border border-border text-text2 text-xs font-medium flex items-center gap-1 active:bg-border transition-colors"
            >
              <RotateCcw size={13} />
              重置
            </button>
          </div>
        </div>
      )}

      {/* PR Celebration Banner */}
      {latestPr && (
        <div className="mx-4 mb-3 rounded-xl bg-warn/15 border border-warn/40 px-3.5 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-warn font-medium">
            <Trophy size={16} className="flex-shrink-0" />
            <span>
              {latestPr.recordType === 'duration'
                ? `刷新最长坚持纪录！${latestPr.exerciseName} ${formatDurationSecondsCompact(latestPr.reps)}`
                : latestPr.recordType === 'reps_only'
                  ? `刷新单组最多次数！${latestPr.exerciseName} ${latestPr.reps} 次`
                  : latestPr.weightType === 'assisted'
                    ? `刷新最佳表现！${latestPr.exerciseName} 辅助 ${latestPr.weight}kg × ${latestPr.reps}`
                    : `刷新最大重量纪录！${latestPr.exerciseName} ${latestPr.weight}kg × ${latestPr.reps}`}
            </span>
          </div>
          <button
            type="button"
            onClick={clearLatestPr}
            className="text-warn/80 hover:text-warn p-0.5"
            aria-label="关闭新纪录提示"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Active Exercises List */}
      <div className="flex-1 overflow-y-auto px-4 pb-4">
        <div className="flex gap-2 mb-4">
          <button
            type="button"
            onClick={() => setShowPicker(true)}
            className="flex-1 bg-surface border-2 border-dashed border-border rounded-xl p-3.5 flex items-center justify-between active:bg-surface2 transition-colors"
          >
            <span className="text-text2 text-sm font-medium">
              {activeExercises.length === 0 ? '添加训练项目' : '+ 添加更多项目'}
            </span>
            <Plus size={18} className="text-text2" />
          </button>

          {activeExercises.length > 0 && (
            <button
              type="button"
              onClick={openSaveCurrentAsTemplate}
              className="px-3.5 bg-surface border border-border rounded-xl flex flex-col items-center justify-center gap-1 text-text2 hover:border-accent/50 active:bg-surface2 transition-colors flex-shrink-0"
              title="将当前训练项目存为模板"
            >
              <BookmarkPlus size={16} className="text-accent" />
              <span className="text-[11px]">存为模板</span>
            </button>
          )}
        </div>

        {/* Quick Template Launcher when session is empty */}
        {activeExercises.length === 0 && templates.length > 0 && (
          <div className="mb-5">
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-medium text-text3">从训练计划模板一键开练</p>
              <button
                type="button"
                onClick={openTemplateManager}
                className="text-xs text-accent"
              >
                管理
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {templates.slice(0, 4).map(tpl => {
                const previewNames = tpl.exerciseIds
                  .map(id => exerciseNameMap.get(id))
                  .filter(Boolean)
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => void handleApplyTemplate(tpl)}
                    className="bg-surface border border-border hover:border-accent/50 rounded-xl p-3 text-left active:scale-[0.98] transition-all"
                  >
                    <p className="text-sm font-medium text-text truncate">{tpl.name}</p>
                    <p className="text-xs text-text3 mt-1 truncate">
                      {previewNames.length > 0 ? previewNames.join(' · ') : `${tpl.exerciseIds.length} 个动作`}
                    </p>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {activeExercises.map((ae, index) => {
          const exerciseId = ae.exercise.id!
          const recordType = getRecordType(ae.exercise)
          const isSelected = exerciseId === selectedExerciseId
          const isAssisted = recordType === 'weight_reps' && ae.exercise.weightType === 'assisted'
          const draft = draftInputs[exerciseId] ?? { weight: '', reps: '', setTag: 'normal' as SetTag }
          const activeSetTag: SetTag = draft.setTag ?? 'normal'
          const completedCount = ae.sets.filter(s => s.completed).length
          const prevSets = previousSetsByExercise[exerciseId] ?? []

          const canSubmitSet =
            recordType === 'weight_reps'
              ? draft.weight !== '' && draft.reps !== '' && Number(draft.reps) > 0
              : draft.reps !== '' && Number(draft.reps) > 0

          return (
            <div
              key={exerciseId}
              className={`w-full rounded-xl border p-3.5 mb-3 transition-colors ${
                isSelected ? 'border-accent bg-surface' : 'border-border bg-surface'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => handleSwitchCard(exerciseId)}
                  className="flex-1 text-left min-w-0"
                >
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h3 className="font-medium text-text truncate">{ae.exercise.name}</h3>
                    {recordType === 'reps_only' && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] bg-accent/10 text-accent">纯次数</span>
                    )}
                    {recordType === 'duration' && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] bg-accent/10 text-accent">计时</span>
                    )}
                    {recordType === 'cardio' && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] bg-accent/10 text-accent">有氧</span>
                    )}
                    {recordType === 'weight_reps' && (
                      isAssisted ? (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-warn/15 text-warn border border-warn/30">
                          辅助·越重越轻松
                        </span>
                      ) : (
                        <span className="px-1.5 py-0.5 rounded text-[10px] text-text3 bg-surface2">
                          越重越吃力
                        </span>
                      )
                    )}
                    {ae.exercise.restSeconds != null && ae.exercise.restSeconds > 0 && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] text-accent bg-accent/10">
                        间歇{ae.exercise.restSeconds}s
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-text3 mt-0.5">
                    已完成 {completedCount} 组
                    {ae.sets.length > 0 && ` · 最近 ${formatSetMetrics(ae.sets[ae.sets.length - 1], recordType)}`}
                    {!isSelected && <span className="text-accent/80 ml-2">点此录入</span>}
                  </p>
                </button>

                {/* Reorder + Remove Controls */}
                <div className="flex items-center gap-0.5 flex-shrink-0">
                  {activeExercises.length > 1 && (
                    <>
                      <button
                        type="button"
                        disabled={index === 0}
                        onClick={() => void moveActiveExercise(exerciseId, -1)}
                        className="w-6 h-6 rounded flex items-center justify-center text-text3 hover:text-text disabled:opacity-25"
                        aria-label={`上移 ${ae.exercise.name}`}
                      >
                        <ArrowUp size={13} />
                      </button>
                      <button
                        type="button"
                        disabled={index === activeExercises.length - 1}
                        onClick={() => void moveActiveExercise(exerciseId, 1)}
                        className="w-6 h-6 rounded flex items-center justify-center text-text3 hover:text-text disabled:opacity-25"
                        aria-label={`下移 ${ae.exercise.name}`}
                      >
                        <ArrowDown size={13} />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (ae.sets.length > 0) {
                        setRemoveExerciseTarget({
                          id: exerciseId,
                          name: ae.exercise.name,
                          setCount: ae.sets.length,
                        })
                      } else {
                        void removeActiveExercise(exerciseId)
                      }
                    }}
                    className="w-7 h-7 rounded-full flex items-center justify-center text-text3 hover:text-danger active:bg-surface2 transition-colors"
                    aria-label={`移除训练项目 ${ae.exercise.name}`}
                  >
                    <X size={15} />
                  </button>
                </div>
              </div>

              <WorkoutSetTracker
                sets={ae.sets}
                recordType={recordType}
                onSelectSet={(set) => openEditSetModal(exerciseId, ae.exercise.name, recordType, set)}
              />

              {isSelected && (
                <div className="mt-3 pt-3 border-t border-border space-y-2.5">
                  {/* 上次同动作每组对照（点击可直接填入该组数据） */}
                  {prevSets.length > 0 && (
                    <div className="rounded-lg bg-surface2/70 border border-border/60 px-2.5 py-2">
                      <div className="flex items-center gap-1 text-[11px] text-text3 mb-1.5">
                        <HistoryIcon size={11} className="text-accent" />
                        <span>上次成绩（点选可快速填入）：</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {prevSets.map(ps => (
                          <button
                            key={ps.id ?? ps.setNumber}
                            type="button"
                            onClick={() => {
                              triggerHaptic(10)
                              setDraftInput(exerciseId, {
                                weight: recordType === 'reps_only' || recordType === 'duration' ? '0' : String(ps.weight),
                                reps: String(ps.reps),
                                setTag: ps.setTag ?? 'normal',
                              })
                            }}
                            className="px-2 py-0.5 rounded bg-surface border border-border text-[11px] font-mono text-text2 hover:border-accent/60 active:scale-95 transition-all"
                          >
                            {ps.setTag === 'warmup' ? '热 ' : ''}
                            {formatSetMetrics(ps, recordType)}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Reference + Save as Reference */}
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap gap-x-3 gap-y-1">
                      {recordType === 'weight_reps' && ae.exercise.maxWeight != null && (
                        <span className="text-warn">
                          {isAssisted ? '最佳辅助' : '最大'}: {ae.exercise.maxWeight}kg
                          {ae.exercise.maxSets ? ` ${ae.exercise.maxSets}×` : ' ×'}
                          {ae.exercise.maxReps ?? '-'}
                        </span>
                      )}
                      {recordType === 'weight_reps' && ae.exercise.workingWeight != null && (
                        <span className="text-accent">
                          {isAssisted ? '日常辅助' : '参考'}: {ae.exercise.workingWeight}kg
                          {ae.exercise.workingSets ? ` ${ae.exercise.workingSets}×` : ' ×'}
                          {ae.exercise.workingReps ?? '-'}
                        </span>
                      )}
                      {(recordType === 'reps_only' || recordType === 'duration') && ae.exercise.maxReps != null && (
                        <span className="text-warn">
                          纪录: {recordType === 'duration' ? formatDurationSecondsCompact(ae.exercise.maxReps) : `${ae.exercise.maxReps}次`}
                        </span>
                      )}
                      {recordType === 'cardio' && ae.exercise.workingReps != null && (
                        <span className="text-accent">
                          参考: {ae.exercise.workingReps}分{ae.exercise.workingWeight ? ` · ${ae.exercise.workingWeight}km` : ''}
                        </span>
                      )}
                    </div>

                    {canSubmitSet && (
                      <button
                        type="button"
                        onClick={() => void handleSaveAsReference(exerciseId, recordType, completedCount)}
                        className="inline-flex items-center gap-1 text-[11px] text-accent hover:underline flex-shrink-0"
                      >
                        {savedRefExerciseId === exerciseId ? (
                          <>
                            <Check size={12} />已存为参考
                          </>
                        ) : (
                          '设为日常参考'
                        )}
                      </button>
                    )}
                  </div>

                  {/* Set Tag Selector (正式组 / 热身组 / 力竭组) */}
                  <div className="flex items-center gap-1.5">
                    {SET_TAG_OPTIONS.map(opt => {
                      const active = activeSetTag === opt.id
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setDraftInput(exerciseId, { setTag: opt.id })}
                          className={`px-2 py-0.5 rounded-md text-[11px] border transition-colors ${
                            active
                              ? opt.id === 'warmup'
                                ? 'bg-surface2 border-text2 text-text font-medium'
                                : opt.id === 'failure'
                                  ? 'bg-warn/15 border-warn text-warn font-medium'
                                  : 'bg-accent/15 border-accent text-accent font-medium'
                              : 'bg-surface2/50 border-border text-text3'
                          }`}
                        >
                          {opt.label}
                        </button>
                      )
                    })}
                    {activeSetTag === 'warmup' && (
                      <span className="text-[10px] text-text3 ml-1">不计入 PR 刷新</span>
                    )}
                  </div>

                  {/* Adaptive Input Controls by recordType */}
                  <div className="flex gap-2 items-end">
                    {(recordType === 'weight_reps' || recordType === 'cardio') && (
                      <div className="flex-1 min-w-0">
                        <label className="block text-xs text-text3 mb-1">
                          {recordType === 'cardio'
                            ? '距离 (km, 可选)'
                            : isAssisted
                              ? '辅助重量 (kg)'
                              : '重量 (kg)'}
                        </label>
                        <div className="flex items-center">
                          <button
                            type="button"
                            onClick={() => {
                              triggerHaptic(10)
                              const delta = recordType === 'cardio' ? -0.5 : -2.5
                              setDraftInput(exerciseId, { weight: stepDecimal(draft.weight, delta) })
                            }}
                            className="w-8 h-10 bg-surface2 border border-border rounded-l-lg flex items-center justify-center active:bg-border transition-colors flex-shrink-0"
                            aria-label="减少"
                          >
                            <Minus size={14} className="text-text2" />
                          </button>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={draft.weight}
                            onChange={e => {
                              const v = e.target.value
                              if (v === '' || /^\d*\.?\d*$/.test(v)) {
                                setDraftInput(exerciseId, { weight: v })
                              }
                            }}
                            placeholder="0"
                            className="w-full min-w-0 h-10 bg-surface2 border-y border-border text-center text-text font-medium focus:outline-none focus:border-accent"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              triggerHaptic(10)
                              const delta = recordType === 'cardio' ? 0.5 : 2.5
                              setDraftInput(exerciseId, { weight: stepDecimal(draft.weight, delta) })
                            }}
                            className="w-8 h-10 bg-surface2 border border-border rounded-r-lg flex items-center justify-center active:bg-border transition-colors flex-shrink-0"
                            aria-label="增加"
                          >
                            <Plus size={14} className="text-text2" />
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="flex-1 min-w-0">
                      <label className="block text-xs text-text3 mb-1">
                        {recordType === 'duration'
                          ? '时长 (秒)'
                          : recordType === 'cardio'
                            ? '时长 (分钟)'
                            : '次数'}
                      </label>
                      <div className="flex items-center">
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic(10)
                            const delta = recordType === 'duration' ? -10 : recordType === 'cardio' ? -5 : -1
                            setDraftInput(exerciseId, { reps: stepInt(draft.reps, delta) })
                          }}
                          className="w-8 h-10 bg-surface2 border border-border rounded-l-lg flex items-center justify-center active:bg-border transition-colors flex-shrink-0"
                          aria-label="减少"
                        >
                          <Minus size={14} className="text-text2" />
                        </button>
                        <input
                          type="text"
                          inputMode="numeric"
                          ref={repsInputRef}
                          value={draft.reps}
                          onChange={e => {
                            const v = e.target.value
                            if (v === '' || /^\d+$/.test(v)) {
                              setDraftInput(exerciseId, { reps: v })
                            }
                          }}
                          onKeyDown={e => {
                            if (e.key === 'Enter') void handleAddSet(exerciseId, recordType)
                          }}
                          placeholder="0"
                          className="w-full min-w-0 h-10 bg-surface2 border-y border-border text-center text-text font-medium focus:outline-none focus:border-accent"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic(10)
                            const delta = recordType === 'duration' ? 10 : recordType === 'cardio' ? 5 : 1
                            setDraftInput(exerciseId, { reps: stepInt(draft.reps, delta) })
                          }}
                          className="w-8 h-10 bg-surface2 border border-border rounded-r-lg flex items-center justify-center active:bg-border transition-colors flex-shrink-0"
                          aria-label="增加"
                        >
                          <Plus size={14} className="text-text2" />
                        </button>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleAddSet(exerciseId, recordType)}
                      disabled={!canSubmitSet}
                      className="h-10 px-4 bg-accent text-on-accent font-semibold rounded-lg disabled:opacity-30 transition-all active:scale-95 flex-shrink-0"
                    >
                      完成
                    </button>
                  </div>
                </div>
              )}
            </div>
          )
        })}

        {activeExercises.length === 0 && (
          <div className="text-center py-10">
            <Dumbbell size={44} className="text-text3 mx-auto mb-3" />
            <p className="text-text2">选择训练项目或套用模板开始</p>
            <p className="text-xs text-text3 mt-1">顶部可自由设置组间歇倒计时时长</p>
          </div>
        )}
      </div>

      {/* Exercise Picker Modal with Search & Quick Create */}
      <Modal open={showPicker} onClose={closePicker} title="选择训练项目">
        <div className="relative mb-3">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-text3" />
          <input
            type="text"
            value={pickerQuery}
            onChange={e => setPickerQuery(e.target.value)}
            placeholder="搜索动作名称，或输入新动作直接创建..."
            className="w-full bg-surface2 border border-border rounded-xl pl-9 pr-8 py-2.5 text-sm text-text placeholder-text3 focus:outline-none focus:border-accent"
          />
          {pickerQuery && (
            <button
              type="button"
              onClick={() => setPickerQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-text3 hover:text-text"
              aria-label="清空搜索"
            >
              <X size={15} />
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5 mb-3">
          {[EXERCISE_TAG_ALL, EXERCISE_TAG_UNCATEGORIZED, ...pickerTags].map(tag => (
            <button
              key={tag}
              type="button"
              onClick={() => setPickerTag(tag)}
              className={`px-2.5 py-1 rounded-full text-xs border transition-colors ${
                pickerTag === tag
                  ? 'bg-accent text-on-accent border-accent'
                  : 'bg-surface2 text-text3 border-border hover:border-accent/50'
              }`}
            >
              {tag}
            </button>
          ))}
        </div>

        {canQuickCreate && (
          <div className="mb-2.5 p-3 rounded-xl bg-accent/10 border border-accent/40 space-y-2">
            <div className="flex flex-wrap gap-1.5">
              {([
                { id: 'weight_reps' as const, label: '负重×次数' },
                { id: 'reps_only' as const, label: '纯次数' },
                { id: 'duration' as const, label: '纯计时(秒)' },
                { id: 'cardio' as const, label: '有氧' },
              ]).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setQuickRecordType(opt.id)}
                  className={`px-2 py-0.5 rounded text-[11px] border ${
                    quickRecordType === opt.id
                      ? 'bg-accent text-on-accent border-accent font-medium'
                      : 'bg-surface text-text3 border-border'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {quickRecordType === 'weight_reps' && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-text2">重量类型：</span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setQuickWeightType('normal')}
                    className={`px-2 py-0.5 rounded text-[11px] border ${
                      quickWeightType === 'normal'
                        ? 'bg-accent text-on-accent border-accent font-medium'
                        : 'bg-surface text-text3 border-border'
                    }`}
                  >
                    越重越吃力
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuickWeightType('assisted')}
                    className={`px-2 py-0.5 rounded text-[11px] border ${
                      quickWeightType === 'assisted'
                        ? 'bg-warn/20 text-warn border-warn font-semibold'
                        : 'bg-surface text-text3 border-border'
                    }`}
                  >
                    越重越轻松
                  </button>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleQuickCreateAndSelect()}
              className="w-full py-2 px-3 rounded-lg bg-accent text-on-accent text-xs font-semibold flex items-center justify-between active:scale-[0.99]"
            >
              <span>+ 新建「{pickerQuery.trim()}」并加入训练</span>
              <ChevronRight size={15} />
            </button>
          </div>
        )}

        <div className="space-y-1 max-h-[45dvh] overflow-y-auto">
          {exercises.length === 0 && !canQuickCreate ? (
            <div className="text-center py-6">
              <p className="text-text3 text-sm">还没有训练项目</p>
              <p className="text-xs text-text3 mt-1">可在上方输入框直接输入名称创建，或前往项目页管理</p>
              <button
                type="button"
                onClick={() => {
                  closePicker()
                  navigate('/exercises')
                }}
                className="text-accent text-sm mt-3"
              >
                去项目页添加
              </button>
            </div>
          ) : filteredPickerExercises.length === 0 ? (
            <div className="text-center py-6">
              <p className="text-text3 text-sm">没有匹配的已有项目</p>
              {(pickerTag !== EXERCISE_TAG_ALL || pickerQuery) && (
                <button
                  type="button"
                  onClick={() => {
                    setPickerTag(EXERCISE_TAG_ALL)
                    setPickerQuery('')
                  }}
                  className="text-accent text-sm mt-2"
                >
                  清除筛选条件
                </button>
              )}
            </div>
          ) : (
            filteredPickerExercises.map((exercise) => {
              const alreadyAdded = activeExercises.some(ae => ae.exercise.id === exercise.id)
              const rType = getRecordType(exercise)
              const isAssisted = rType === 'weight_reps' && exercise.weightType === 'assisted'
              return (
                <button
                  key={exercise.id}
                  type="button"
                  onClick={() => !alreadyAdded && void handleSelectFromPicker(exercise.id!)}
                  disabled={alreadyAdded}
                  className={`w-full flex items-center justify-between p-3 rounded-lg transition-colors ${
                    alreadyAdded
                      ? 'bg-surface2 opacity-50'
                      : 'hover:bg-surface2 active:bg-border'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-accent/10 flex items-center justify-center flex-shrink-0">
                      <Dumbbell size={16} className="text-accent" />
                    </div>
                    <div className="text-left min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="text-sm font-medium text-text truncate">{exercise.name}</p>
                        {isAssisted && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] bg-warn/15 text-warn flex-shrink-0">
                            辅助
                          </span>
                        )}
                        {rType !== 'weight_reps' && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] bg-accent/10 text-accent flex-shrink-0">
                            {rType === 'reps_only' ? '纯次数' : rType === 'duration' ? '计时' : '有氧'}
                          </span>
                        )}
                      </div>
                      {exercise.tags && exercise.tags.length > 0 && (
                        <p className="text-[10px] text-accent mt-0.5 truncate">{exercise.tags.join(' · ')}</p>
                      )}
                      {rType === 'weight_reps' && exercise.workingWeight != null && (
                        <p className="text-xs text-text3">
                          {isAssisted ? '辅助 ' : ''}{exercise.workingWeight}kg {exercise.workingSets}×{exercise.workingReps}
                        </p>
                      )}
                    </div>
                  </div>
                  {alreadyAdded ? (
                    <span className="text-xs text-text3 flex-shrink-0">已添加</span>
                  ) : (
                    <ChevronRight size={16} className="text-text3 flex-shrink-0" />
                  )}
                </button>
              )
            })
          )}
        </div>
      </Modal>

      {/* Workout Templates Modal with Reordering */}
      <Modal
        open={showTemplatesModal}
        onClose={() => setShowTemplatesModal(false)}
        title="训练计划模板"
      >
        <div className="space-y-4">
          {isCreatingTemplate ? (
            <div className="rounded-xl bg-surface2 border border-border p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-text">
                  {editingTemplate ? '编辑计划模板' : '新建计划模板'}
                </p>
                {templates.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsCreatingTemplate(false)
                      setEditingTemplate(null)
                      setTemplateError('')
                    }}
                    className="text-xs text-text3"
                  >
                    返回列表
                  </button>
                )}
              </div>

              <input
                type="text"
                value={templateName}
                maxLength={20}
                onChange={e => {
                  setTemplateName(e.target.value)
                  setTemplateError('')
                }}
                placeholder="例如：推胸日、拉背日、下肢力量"
                className="w-full bg-surface border border-border rounded-lg px-3 py-2.5 text-sm text-text placeholder-text3 focus:outline-none focus:border-accent"
              />

              {/* 已选动作顺序调整 */}
              {templateExerciseIds.length > 1 && (
                <div className="rounded-lg bg-surface border border-border p-2.5 space-y-1.5">
                  <p className="text-[11px] text-text3">训练顺序（点箭头调整）</p>
                  <div className="space-y-1 max-h-28 overflow-y-auto">
                    {templateExerciseIds.map((id, idx) => (
                      <div key={id} className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-text truncate">
                          {idx + 1}. {exerciseNameMap.get(id) ?? '未知项目'}
                        </span>
                        <div className="flex items-center gap-1 flex-shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveTemplateExercise(id, -1)}
                            className="p-0.5 text-text3 hover:text-text disabled:opacity-25"
                          >
                            <ArrowUp size={12} />
                          </button>
                          <button
                            type="button"
                            disabled={idx === templateExerciseIds.length - 1}
                            onClick={() => moveTemplateExercise(id, 1)}
                            className="p-0.5 text-text3 hover:text-text disabled:opacity-25"
                          >
                            <ArrowDown size={12} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <p className="text-xs text-text3 mb-2">
                  勾选包含的动作（已选 {templateExerciseIds.length} 个）
                </p>
                {exercises.length === 0 ? (
                  <p className="text-xs text-text3 py-3">还没有训练项目，请先添加训练项目</p>
                ) : (
                  <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                    {exercises.map(ex => {
                      const exId = ex.id!
                      const checked = templateExerciseIds.includes(exId)
                      return (
                        <button
                          key={exId}
                          type="button"
                          onClick={() => toggleTemplateExercise(exId)}
                          className={`w-full px-3 py-2 rounded-lg border flex items-center justify-between text-left text-sm transition-colors ${
                            checked
                              ? 'bg-accent/12 border-accent text-text'
                              : 'bg-surface border-border text-text2'
                          }`}
                        >
                          <span className="truncate">{ex.name}</span>
                          <CheckCircle2
                            size={17}
                            className={checked ? 'text-accent flex-shrink-0' : 'text-text3 flex-shrink-0'}
                          />
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>

              {templateError && <p className="text-xs text-danger">{templateError}</p>}

              <button
                type="button"
                onClick={() => void handleSaveTemplate()}
                className="w-full py-2.5 rounded-lg bg-accent text-on-accent text-sm font-semibold active:scale-[0.99]"
              >
                {editingTemplate ? '保存模板修改' : '创建模板'}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setEditingTemplate(null)
                setIsCreatingTemplate(true)
                setTemplateName('')
                setTemplateExerciseIds(
                  activeExercises.map(ae => ae.exercise.id).filter((id): id is number => id != null),
                )
                setTemplateError('')
              }}
              className="w-full py-2.5 rounded-xl border border-dashed border-accent/60 text-accent text-sm font-medium hover:bg-accent/10 transition-colors"
            >
              + 新建训练模板
            </button>
          )}

          {!isCreatingTemplate && (
            <div className="space-y-2 max-h-[50dvh] overflow-y-auto">
              {templates.length === 0 ? (
                <p className="text-sm text-text3 text-center py-4">还没有保存过训练模板</p>
              ) : (
                templates.map(tpl => {
                  const names = tpl.exerciseIds
                    .map(id => exerciseNameMap.get(id))
                    .filter((item): item is string => Boolean(item))
                  return (
                    <div
                      key={tpl.id}
                      className="rounded-xl bg-surface2 border border-border p-3 flex items-center justify-between gap-2"
                    >
                      <button
                        type="button"
                        onClick={() => void handleApplyTemplate(tpl)}
                        className="flex-1 text-left min-w-0"
                      >
                        <p className="text-sm font-medium text-text truncate">{tpl.name}</p>
                        <p className="text-xs text-text3 mt-0.5 truncate">
                          {names.length > 0 ? names.join(' · ') : '包含的项目已被删除'}
                        </p>
                      </button>
                      <div className="flex items-center gap-1 flex-shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleApplyTemplate(tpl)}
                          className="px-2.5 py-1.5 rounded-lg bg-accent text-on-accent text-xs font-semibold"
                        >
                          载入
                        </button>
                        <button
                          type="button"
                          onClick={() => startEditTemplate(tpl)}
                          className="p-1.5 text-text3 hover:text-accent"
                          aria-label={`编辑模板 ${tpl.name}`}
                        >
                          <Edit3 size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={() => tpl.id != null && void deleteTemplate(tpl.id)}
                          className="p-1.5 text-text3 hover:text-danger"
                          aria-label={`删除模板 ${tpl.name}`}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          )}
        </div>
      </Modal>

      {/* Single Set Edit / Delete Modal */}
      <Modal
        open={editingSet !== null}
        onClose={() => setEditingSet(null)}
        title={editingSet ? `${editingSet.exerciseName} · 第 ${editingSet.set.setNumber} 组` : '编辑训练组'}
      >
        {editingSet && (
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              {SET_TAG_OPTIONS.map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setEditingSet(prev => (prev ? { ...prev, setTag: opt.id } : prev))}
                  className={`px-3 py-1 rounded-lg text-xs border transition-colors ${
                    editingSet.setTag === opt.id
                      ? 'bg-accent text-on-accent border-accent font-medium'
                      : 'bg-surface2 border-border text-text3'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className={editingSet.recordType === 'weight_reps' || editingSet.recordType === 'cardio' ? 'grid grid-cols-2 gap-3' : ''}>
              {(editingSet.recordType === 'weight_reps' || editingSet.recordType === 'cardio') && (
                <div>
                  <label className="block text-xs text-text3 mb-1.5">
                    {editingSet.recordType === 'cardio' ? '距离 (km)' : '重量 (kg)'}
                  </label>
                  <div className="flex items-center">
                    <button
                      type="button"
                      onClick={() =>
                        setEditingSet(prev =>
                          prev
                            ? {
                                ...prev,
                                weight: stepDecimal(prev.weight, prev.recordType === 'cardio' ? -0.5 : -2.5),
                              }
                            : prev,
                        )
                      }
                      className="w-9 h-11 bg-surface2 border border-border rounded-l-lg flex items-center justify-center active:bg-border"
                    >
                      <Minus size={15} className="text-text2" />
                    </button>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={editingSet.weight}
                      onChange={e => {
                        const v = e.target.value
                        if (v === '' || /^\d*\.?\d*$/.test(v)) {
                          setEditingSet(prev => (prev ? { ...prev, weight: v } : prev))
                        }
                      }}
                      className="w-full h-11 bg-surface2 border-y border-border text-center text-text font-medium focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setEditingSet(prev =>
                          prev
                            ? {
                                ...prev,
                                weight: stepDecimal(prev.weight, prev.recordType === 'cardio' ? 0.5 : 2.5),
                              }
                            : prev,
                        )
                      }
                      className="w-9 h-11 bg-surface2 border border-border rounded-r-lg flex items-center justify-center active:bg-border"
                    >
                      <Plus size={15} className="text-text2" />
                    </button>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs text-text3 mb-1.5">
                  {editingSet.recordType === 'duration'
                    ? '时长 (秒)'
                    : editingSet.recordType === 'cardio'
                      ? '时长 (分钟)'
                      : '次数'}
                </label>
                <div className="flex items-center">
                  <button
                    type="button"
                    onClick={() =>
                      setEditingSet(prev =>
                        prev
                          ? {
                              ...prev,
                              reps: stepInt(
                                prev.reps,
                                prev.recordType === 'duration' ? -10 : prev.recordType === 'cardio' ? -5 : -1,
                              ),
                            }
                          : prev,
                      )
                    }
                    className="w-9 h-11 bg-surface2 border border-border rounded-l-lg flex items-center justify-center active:bg-border"
                  >
                    <Minus size={15} className="text-text2" />
                  </button>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={editingSet.reps}
                    onChange={e => {
                      const v = e.target.value
                      if (v === '' || /^\d+$/.test(v)) {
                        setEditingSet(prev => (prev ? { ...prev, reps: v } : prev))
                      }
                    }}
                    className="w-full h-11 bg-surface2 border-y border-border text-center text-text font-medium focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setEditingSet(prev =>
                        prev
                          ? {
                              ...prev,
                              reps: stepInt(
                                prev.reps,
                                prev.recordType === 'duration' ? 10 : prev.recordType === 'cardio' ? 5 : 1,
                              ),
                            }
                          : prev,
                      )
                    }
                    className="w-9 h-11 bg-surface2 border border-border rounded-r-lg flex items-center justify-center active:bg-border"
                  >
                    <Plus size={15} className="text-text2" />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex gap-3 pt-1">
              <button
                type="button"
                onClick={() => void handleDeleteEditedSet()}
                className="px-4 py-3 rounded-lg bg-danger/15 text-danger border border-danger/30 font-medium flex items-center justify-center gap-1.5 active:opacity-80"
              >
                <Trash2 size={16} />
                删除该组
              </button>
              <button
                type="button"
                onClick={() => void handleSaveEditedSet()}
                disabled={
                  (editingSet.recordType === 'weight_reps' && editingSet.weight === '') ||
                  !editingSet.reps ||
                  Number(editingSet.reps) <= 0
                }
                className="flex-1 bg-accent text-on-accent font-semibold py-3 rounded-lg disabled:opacity-30 active:scale-[0.98] transition-transform"
              >
                保存修改
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Remove Active Exercise Confirmation */}
      <Modal
        open={removeExerciseTarget !== null}
        onClose={() => setRemoveExerciseTarget(null)}
        title="移除本次项目"
      >
        {removeExerciseTarget && (
          <div className="space-y-4">
            <p className="text-text2 text-sm">
              确定从本次训练中移除「{removeExerciseTarget.name}」及其已记录的 {removeExerciseTarget.setCount} 组数据吗？
            </p>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setRemoveExerciseTarget(null)}
                className="flex-1 bg-surface2 text-text border border-border py-3 rounded-lg font-medium"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmRemoveExercise()}
                className="flex-1 bg-danger text-white py-3 rounded-lg font-medium"
              >
                确认移除
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Finish Workout Summary & Note Modal */}
      <Modal open={showFinish} onClose={() => setShowFinish(false)} title="结束训练小结">
        <div className="space-y-4">
          {workoutSummary.totalSets > 0 ? (
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-surface2 border border-border p-2.5">
                <p className="text-[11px] text-text3">本次用时</p>
                <p className="text-sm font-semibold text-text mt-0.5">
                  {formatDurationMinutes(currentSession?.date, finishOpenedAtMs)}
                </p>
              </div>
              <div className="rounded-xl bg-surface2 border border-border p-2.5">
                <p className="text-[11px] text-text3">完成组数</p>
                <p className="text-sm font-semibold text-accent mt-0.5">
                  {workoutSummary.totalSets} 组
                </p>
              </div>
              <div className="rounded-xl bg-surface2 border border-border p-2.5">
                <p className="text-[11px] text-text3">负重容量</p>
                <p className="text-sm font-semibold text-warn mt-0.5">
                  {workoutSummary.totalVolume.toLocaleString()} kg
                </p>
              </div>
            </div>
          ) : (
            <p className="text-text2 text-sm">还没有完成任何组，确定要结束本次训练吗？</p>
          )}

          <div>
            <label className="block text-xs text-text3 mb-1.5">训练备注（可选）</label>
            <textarea
              rows={2}
              maxLength={120}
              value={sessionNote}
              onChange={e => setSessionNote(e.target.value)}
              placeholder="例如：今天状态很棒、左肩微酸下次注意热身..."
              className="w-full bg-surface2 border border-border rounded-xl px-3 py-2.5 text-sm text-text placeholder-text3 focus:outline-none focus:border-accent resize-none"
            />
          </div>

          <button
            type="button"
            onClick={() => void handleFinish()}
            className="w-full bg-accent text-on-accent font-semibold py-3 rounded-lg active:scale-[0.99]"
          >
            保存并结束
          </button>
          <button
            type="button"
            onClick={() => void handleDiscard()}
            className="w-full bg-surface2 text-danger border border-border py-3 rounded-lg font-medium"
          >
            丢弃本次训练
          </button>
        </div>
      </Modal>
    </div>
  )
}
