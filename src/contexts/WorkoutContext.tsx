import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/database'
import {
  getRecordType,
  type ActiveExercise,
  type ActiveSet,
  type Exercise,
  type PrAchievement,
  type SetTag,
  type WeightType,
  type WorkoutSession,
  type WorkoutSet,
} from '../types'
import {
  DEFAULT_REST_TIMER_STATE,
  MAX_STOPWATCH_MS,
  REST_TIMER_STORAGE_KEY,
  loadRestTimerState,
  loadTimerSoundEnabled,
  playRestEndChime,
  primeRestAudio,
  saveTimerSoundEnabled,
  triggerHaptic,
  type RestTimerState,
  type TimerMode,
} from './WorkoutConfig'
import { WorkoutContext, type ExerciseDraftInput } from './WorkoutContext'
import {
  cancelNativeRestNotification,
  scheduleNativeRestNotification,
} from '../services/app-native-bridge'

function getRecommendedDraft(exercise: Exercise, sets: ActiveSet[]): ExerciseDraftInput {
  const recordType = getRecordType(exercise)
  if (sets.length > 0) {
    const lastSet = sets[sets.length - 1]
    return {
      weight: recordType === 'reps_only' || recordType === 'duration' ? '0' : String(lastSet.weight),
      reps: String(lastSet.reps),
      setTag: 'normal',
    }
  }
  return {
    weight:
      recordType === 'reps_only' || recordType === 'duration'
        ? '0'
        : exercise.workingWeight != null
          ? String(exercise.workingWeight)
          : '',
    reps: exercise.workingReps != null ? String(exercise.workingReps) : '',
    setTag: 'normal',
  }
}

async function evaluateAndSavePrOnAdd(
  exerciseId: number,
  weight: number,
  reps: number,
  setTag: SetTag = 'normal',
): Promise<PrAchievement | null> {
  // 热身组不参与最佳表现刷新
  if (setTag === 'warmup' || reps <= 0) return null
  const exercise = await db.exercises.get(exerciseId)
  if (!exercise) return null

  const recordType = getRecordType(exercise)
  const weightType: WeightType = exercise.weightType === 'assisted' ? 'assisted' : 'normal'

  if (recordType === 'reps_only' || recordType === 'duration') {
    const hadBaseline = (exercise.maxReps ?? 0) > 0
    const currentBest = exercise.maxReps ?? 0
    if (exercise.maxReps == null || reps > currentBest) {
      await db.exercises.update(exerciseId, {
        maxReps: reps,
        maxSets: exercise.maxSets ?? 1,
      })
      return hadBaseline
        ? { exerciseId, exerciseName: exercise.name, weight: 0, reps, recordType, weightType }
        : null
    }
    return null
  }

  if (recordType === 'cardio') {
    return null
  }

  if (weightType === 'assisted') {
    if (weight < 0) return null
    const hadBaseline = exercise.maxWeight != null
    const currentBest = exercise.maxWeight
    const currentReps = exercise.maxReps ?? 0

    if (currentBest == null || weight < currentBest) {
      await db.exercises.update(exerciseId, {
        maxWeight: weight,
        maxReps: reps,
        maxSets: exercise.maxSets ?? 1,
      })
      return hadBaseline
        ? { exerciseId, exerciseName: exercise.name, weight, reps, recordType, weightType }
        : null
    }

    if (weight === currentBest && reps > currentReps) {
      await db.exercises.update(exerciseId, { maxReps: reps })
      return hadBaseline
        ? { exerciseId, exerciseName: exercise.name, weight, reps, recordType, weightType }
        : null
    }
    return null
  }

  if (weight <= 0) return null
  const hadBaseline = (exercise.maxWeight ?? 0) > 0
  const currentMaxWeight = exercise.maxWeight ?? 0
  const currentMaxReps = exercise.maxReps ?? 0

  if (exercise.maxWeight == null || weight > currentMaxWeight) {
    await db.exercises.update(exerciseId, {
      maxWeight: weight,
      maxReps: reps,
      maxSets: exercise.maxSets ?? 1,
    })
    return hadBaseline
      ? { exerciseId, exerciseName: exercise.name, weight, reps, recordType, weightType }
      : null
  }

  if (weight === currentMaxWeight && reps > currentMaxReps) {
    await db.exercises.update(exerciseId, { maxReps: reps })
    return hadBaseline
      ? { exerciseId, exerciseName: exercise.name, weight, reps, recordType, weightType }
      : null
  }

  return null
}

async function recalibrateExerciseMaxRecord(
  exerciseId: number,
  affectedWeight: number,
): Promise<PrAchievement | null> {
  const exercise = await db.exercises.get(exerciseId)
  if (!exercise) return null

  const recordType = getRecordType(exercise)
  const weightType: WeightType = exercise.weightType === 'assisted' ? 'assisted' : 'normal'
  const allSets = await db.workoutSets.where('exerciseId').equals(exerciseId).toArray()

  if (recordType === 'cardio') return null

  if (recordType === 'reps_only' || recordType === 'duration') {
    const validSets = allSets.filter(item => item.completed && item.setTag !== 'warmup' && item.reps > 0)
    const currentBestReps = exercise.maxReps ?? 0
    if (validSets.length === 0) {
      await db.exercises.update(exerciseId, { maxReps: undefined })
      return null
    }
    const bestReps = validSets.reduce((best, item) => Math.max(best, item.reps), 0)
    await db.exercises.update(exerciseId, { maxReps: bestReps, maxSets: exercise.maxSets ?? 1 })
    if (bestReps > currentBestReps && currentBestReps > 0) {
      return { exerciseId, exerciseName: exercise.name, weight: 0, reps: bestReps, recordType, weightType }
    }
    return null
  }

  if (weightType === 'assisted') {
    const validSets = allSets.filter(
      item => item.completed && item.setTag !== 'warmup' && item.weight >= 0 && item.reps > 0,
    )
    const currentBest = exercise.maxWeight

    if (validSets.length === 0) {
      if (currentBest != null && affectedWeight <= currentBest) {
        await db.exercises.update(exerciseId, {
          maxWeight: undefined,
          maxReps: undefined,
        })
      }
      return null
    }

    let bestWeight = validSets[0].weight
    let bestReps = validSets[0].reps
    for (const item of validSets) {
      if (item.weight < bestWeight) {
        bestWeight = item.weight
        bestReps = item.reps
      } else if (item.weight === bestWeight && item.reps > bestReps) {
        bestReps = item.reps
      }
    }

    if (currentBest == null || bestWeight < currentBest) {
      const hadBaseline = currentBest != null
      await db.exercises.update(exerciseId, {
        maxWeight: bestWeight,
        maxReps: bestReps,
        maxSets: exercise.maxSets ?? 1,
      })
      return hadBaseline
        ? { exerciseId, exerciseName: exercise.name, weight: bestWeight, reps: bestReps, recordType, weightType }
        : null
    }

    if (affectedWeight <= currentBest) {
      await db.exercises.update(exerciseId, {
        maxWeight: bestWeight,
        maxReps: bestReps,
      })
    }
    return null
  }

  const currentMaxWeight = exercise.maxWeight ?? 0
  const completedSets = allSets.filter(
    item => item.completed && item.setTag !== 'warmup' && item.weight > 0 && item.reps > 0,
  )

  if (completedSets.length === 0) {
    if (affectedWeight >= currentMaxWeight && currentMaxWeight > 0) {
      await db.exercises.update(exerciseId, {
        maxWeight: undefined,
        maxReps: undefined,
      })
    }
    return null
  }

  let bestWeight = 0
  let bestReps = 0
  for (const item of completedSets) {
    if (item.weight > bestWeight) {
      bestWeight = item.weight
      bestReps = item.reps
    } else if (item.weight === bestWeight && item.reps > bestReps) {
      bestReps = item.reps
    }
  }

  if (bestWeight > currentMaxWeight) {
    const hadBaseline = currentMaxWeight > 0
    await db.exercises.update(exerciseId, {
      maxWeight: bestWeight,
      maxReps: bestReps,
      maxSets: exercise.maxSets ?? 1,
    })
    return hadBaseline
      ? { exerciseId, exerciseName: exercise.name, weight: bestWeight, reps: bestReps, recordType, weightType }
      : null
  }

  if (affectedWeight >= currentMaxWeight) {
    await db.exercises.update(exerciseId, {
      maxWeight: bestWeight,
      maxReps: bestReps,
    })
  }

  return null
}

async function buildHydratedSessionData(session: WorkoutSession) {
  const sets = await db.workoutSets.where('sessionId').equals(session.id!).toArray()
  sets.sort((a, b) => a.setNumber - b.setNumber)

  const orderedIds = [
    ...new Set([
      ...(session.plannedExerciseIds ?? []),
      ...sets.map(item => item.exerciseId),
    ]),
  ]

  const restored: ActiveExercise[] = []
  const initialDrafts: Record<number, ExerciseDraftInput> = {}

  for (const eId of orderedIds) {
    const exercise = await db.exercises.get(eId)
    if (!exercise) continue
    const mappedSets: ActiveSet[] = sets
      .filter(item => item.exerciseId === eId)
      .map(item => ({
        id: item.id,
        setNumber: item.setNumber,
        weight: item.weight,
        reps: item.reps,
        completed: item.completed,
        setTag: item.setTag,
      }))
    restored.push({ exercise, sets: mappedSets })
    initialDrafts[eId] = getRecommendedDraft(exercise, mappedSets)
  }

  return { restored, initialDrafts }
}

export function WorkoutProvider({ children }: { children: ReactNode }) {
  const [sessionId, setSessionId] = useState<number | null>(null)
  const [activeExercises, setActiveExercises] = useState<ActiveExercise[]>([])
  const [selectedExerciseId, setSelectedExerciseId] = useState<number | null>(null)
  const [draftInputs, setDraftInputs] = useState<Record<number, ExerciseDraftInput>>({})
  const [latestPr, setLatestPr] = useState<PrAchievement | null>(null)
  const prTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [timer, setTimer] = useState<RestTimerState>(loadRestTimerState)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [timerSoundEnabled, setTimerSoundEnabledState] = useState<boolean>(loadTimerSoundEnabled)
  const soundEnabledRef = useRef(timerSoundEnabled)

  const setTimerSoundEnabled = useCallback((enabled: boolean) => {
    soundEnabledRef.current = enabled
    setTimerSoundEnabledState(enabled)
    saveTimerSoundEnabled(enabled)
    if (enabled) primeRestAudio()
  }, [])

  const showPrBanner = useCallback((pr: PrAchievement | null) => {
    if (!pr) return
    setLatestPr(pr)
    if (prTimeoutRef.current) clearTimeout(prTimeoutRef.current)
    prTimeoutRef.current = setTimeout(() => {
      setLatestPr(null)
    }, 3500)
  }, [])

  const clearLatestPr = useCallback(() => {
    if (prTimeoutRef.current) clearTimeout(prTimeoutRef.current)
    setLatestPr(null)
  }, [])

  useEffect(() => {
    return () => {
      if (prTimeoutRef.current) clearTimeout(prTimeoutRef.current)
    }
  }, [])

  const liveExercises = useLiveQuery(() => db.exercises.toArray(), [])

  const mergedActiveExercises = useMemo(() => {
    if (!liveExercises) return activeExercises
    const exerciseMap = new Map<number, Exercise>()
    for (const item of liveExercises) {
      if (item.id != null) exerciseMap.set(item.id, item)
    }
    return activeExercises
      .filter(ae => ae.exercise.id != null && exerciseMap.has(ae.exercise.id))
      .map(ae => ({
        ...ae,
        exercise: exerciseMap.get(ae.exercise.id!)!,
      }))
  }, [activeExercises, liveExercises])

  const currentSession = useLiveQuery(
    async () => (sessionId != null ? db.workoutSessions.get(sessionId) : undefined),
    [sessionId],
  )

  // 查询当前活跃项目各自最近一次已完成训练的每组明细，用于训练时直观对照
  const allCompletedSessions = useLiveQuery(
    () => db.workoutSessions.orderBy('date').reverse().filter(s => s.completed).toArray(),
    [],
  )
  const allSetsSnapshot = useLiveQuery(() => db.workoutSets.toArray(), [])

  const previousSetsByExercise = useMemo(() => {
    const result: Record<number, ActiveSet[]> = {}
    if (!allCompletedSessions || !allSetsSnapshot) return result

    const setsBySession = new Map<number, WorkoutSet[]>()
    for (const set of allSetsSnapshot) {
      const arr = setsBySession.get(set.sessionId)
      if (arr) arr.push(set)
      else setsBySession.set(set.sessionId, [set])
    }

    for (const ae of mergedActiveExercises) {
      const eId = ae.exercise.id
      if (eId == null) continue

      for (const session of allCompletedSessions) {
        if (session.id == null || session.id === sessionId) continue
        const sessionSets = setsBySession.get(session.id)
        if (!sessionSets) continue
        const matched = sessionSets
          .filter(s => s.exerciseId === eId && s.completed)
          .sort((a, b) => a.setNumber - b.setNumber)
        if (matched.length > 0) {
          result[eId] = matched.map(s => ({
            id: s.id,
            setNumber: s.setNumber,
            weight: s.weight,
            reps: s.reps,
            completed: s.completed,
            setTag: s.setTag,
          }))
          break
        }
      }
    }
    return result
  }, [allCompletedSessions, allSetsSnapshot, mergedActiveExercises, sessionId])

  useEffect(() => {
    let cancelled = false

    async function restoreRecentIncompleteSession() {
      const now = new Date()
      const todayStart = new Date(now)
      todayStart.setHours(0, 0, 0, 0)
      const tomorrowStart = new Date(todayStart)
      tomorrowStart.setDate(tomorrowStart.getDate() + 1)

      let session = await db.workoutSessions
        .where('date')
        .between(todayStart, tomorrowStart, true, false)
        .and(item => !item.completed)
        .first()

      if (!session) {
        const twelveHoursAgo = new Date(now.getTime() - 12 * 60 * 60 * 1000)
        session = await db.workoutSessions
          .where('date')
          .between(twelveHoursAgo, tomorrowStart, true, false)
          .and(item => !item.completed)
          .last()
      }

      if (cancelled || !session?.id) return

      const { restored, initialDrafts } = await buildHydratedSessionData(session)
      if (cancelled) return

      setSessionId(session.id)
      setActiveExercises(restored)
      setDraftInputs(prev => ({ ...initialDrafts, ...prev }))
      setSelectedExerciseId(prev => prev ?? restored[restored.length - 1]?.exercise.id ?? null)
    }

    void restoreRecentIncompleteSession()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem(REST_TIMER_STORAGE_KEY, JSON.stringify(timer))
    } catch {
      // 忽略存储异常
    }
  }, [timer])

  useEffect(() => {
    if (!timer.running) return

    const syncClock = () => {
      const current = Date.now()
      setNowMs(current)
      setTimer(prev => {
        if (!prev.running) return prev
        const elapsed = prev.accumulatedMs + (prev.startedAtMs ? Math.max(0, current - prev.startedAtMs) : 0)

        if (prev.mode === 'stopwatch' && elapsed >= MAX_STOPWATCH_MS) {
          return {
            ...prev,
            running: false,
            startedAtMs: null,
            accumulatedMs: 0,
            alertedFinished: false,
          }
        }

        if (prev.mode === 'countdown' && !prev.alertedFinished && elapsed >= prev.targetSeconds * 1000) {
          triggerHaptic([200, 100, 200])
          if (soundEnabledRef.current) {
            playRestEndChime()
          }
          void cancelNativeRestNotification()
          return {
            ...prev,
            running: false,
            startedAtMs: null,
            accumulatedMs: prev.targetSeconds * 1000,
            alertedFinished: true,
          }
        }
        return prev
      })
    }

    const intervalId = setInterval(syncClock, 250)
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncClock()
      }
    }
    document.addEventListener('visibilitychange', handleVisibility)

    return () => {
      clearInterval(intervalId)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [timer.running])

  const elapsedMs = useMemo(() => {
    const liveDelta = timer.running && timer.startedAtMs != null
      ? Math.max(0, nowMs - timer.startedAtMs)
      : 0
    return timer.accumulatedMs + liveDelta
  }, [nowMs, timer.accumulatedMs, timer.running, timer.startedAtMs])

  const timerSeconds = useMemo(() => {
    if (timer.mode === 'countdown') {
      const remainingMs = Math.max(0, timer.targetSeconds * 1000 - elapsedMs)
      return Math.ceil(remainingMs / 1000)
    }
    return Math.min(Math.floor(MAX_STOPWATCH_MS / 1000), Math.floor(elapsedMs / 1000))
  }, [elapsedMs, timer.mode, timer.targetSeconds])

  const timerFinished = timer.mode === 'countdown' && timer.alertedFinished && timerSeconds === 0

  const toggleTimer = useCallback(() => {
    const current = Date.now()
    setNowMs(current)
    triggerHaptic(15)
    primeRestAudio()
    setTimer(prev => {
      if (prev.running) {
        const delta = prev.startedAtMs ? Math.max(0, current - prev.startedAtMs) : 0
        void cancelNativeRestNotification()
        return {
          ...prev,
          running: false,
          startedAtMs: null,
          accumulatedMs: prev.accumulatedMs + delta,
        }
      }
      const shouldRestartCountdown =
        prev.mode === 'countdown' && prev.accumulatedMs >= prev.targetSeconds * 1000
      const nextAccumulated = shouldRestartCountdown ? 0 : prev.accumulatedMs
      if (prev.mode === 'countdown') {
        const remainSec = Math.ceil((prev.targetSeconds * 1000 - nextAccumulated) / 1000)
        if (remainSec >= 2) {
          void scheduleNativeRestNotification(remainSec)
        }
      }
      return {
        ...prev,
        running: true,
        startedAtMs: current,
        accumulatedMs: nextAccumulated,
        alertedFinished: false,
      }
    })
  }, [])

  const resetTimer = useCallback(() => {
    const current = Date.now()
    setNowMs(current)
    triggerHaptic(15)
    void cancelNativeRestNotification()
    setTimer(prev => ({
      ...prev,
      running: false,
      startedAtMs: null,
      accumulatedMs: 0,
      alertedFinished: false,
    }))
  }, [])

  const startRestTimer = useCallback((overrideSeconds?: number, exerciseName?: string) => {
    const current = Date.now()
    setNowMs(current)
    primeRestAudio()
    setTimer(prev => {
      if (overrideSeconds != null && overrideSeconds >= 5) {
        const clamped = Math.min(3600, Math.round(overrideSeconds))
        void scheduleNativeRestNotification(
          clamped,
          '组间休息结束',
          exerciseName ? `「${exerciseName}」休息时间到，准备下一组！` : undefined,
        )
        return {
          ...prev,
          mode: 'countdown',
          targetSeconds: clamped,
          running: true,
          startedAtMs: current,
          accumulatedMs: 0,
          alertedFinished: false,
        }
      }
      if (prev.mode === 'countdown') {
        void scheduleNativeRestNotification(
          prev.targetSeconds,
          '组间休息结束',
          exerciseName ? `「${exerciseName}」休息时间到，准备下一组！` : undefined,
        )
      } else {
        void cancelNativeRestNotification()
      }
      return {
        ...prev,
        running: true,
        startedAtMs: current,
        accumulatedMs: 0,
        alertedFinished: false,
      }
    })
  }, [])

  const setTimerPreset = useCallback((mode: TimerMode, targetSeconds?: number) => {
    const current = Date.now()
    setNowMs(current)
    triggerHaptic(15)
    primeRestAudio()
    setTimer(prev => {
      const nextTarget = targetSeconds ?? prev.targetSeconds
      if (prev.running && mode === 'countdown') {
        void scheduleNativeRestNotification(nextTarget)
      } else {
        void cancelNativeRestNotification()
      }
      return {
        ...prev,
        mode,
        targetSeconds: nextTarget,
        running: prev.running,
        startedAtMs: prev.running ? current : null,
        accumulatedMs: 0,
        alertedFinished: false,
      }
    })
  }, [])

  const setCustomCountdown = useCallback((seconds: number) => {
    const clamped = Math.min(3600, Math.max(5, Math.round(seconds)))
    const current = Date.now()
    setNowMs(current)
    triggerHaptic(15)
    primeRestAudio()
    setTimer(prev => {
      if (prev.running) {
        void scheduleNativeRestNotification(clamped)
      }
      return {
        ...prev,
        mode: 'countdown',
        targetSeconds: clamped,
        customSeconds: clamped,
        running: prev.running,
        startedAtMs: prev.running ? current : null,
        accumulatedMs: 0,
        alertedFinished: false,
      }
    })
  }, [])

  const adjustTimerSeconds = useCallback((deltaSeconds: number) => {
    const current = Date.now()
    setNowMs(current)
    triggerHaptic(15)
    primeRestAudio()
    setTimer(prev => {
      const currentElapsed = prev.accumulatedMs + (prev.running && prev.startedAtMs ? Math.max(0, current - prev.startedAtMs) : 0)
      if (prev.mode === 'countdown') {
        const currentRemainingMs = Math.max(0, prev.targetSeconds * 1000 - currentElapsed)
        const nextRemainingMs = Math.max(0, currentRemainingMs + deltaSeconds * 1000)
        const nextAccumulatedMs = prev.targetSeconds * 1000 - nextRemainingMs
        const shouldRun = nextRemainingMs > 0 && (prev.running || prev.alertedFinished)
        if (shouldRun) {
          void scheduleNativeRestNotification(Math.ceil(nextRemainingMs / 1000))
        } else {
          void cancelNativeRestNotification()
        }
        return {
          ...prev,
          running: shouldRun,
          startedAtMs: shouldRun ? current : null,
          accumulatedMs: nextAccumulatedMs,
          alertedFinished: nextRemainingMs === 0 ? prev.alertedFinished : false,
        }
      }
      const nextElapsedMs = Math.max(0, currentElapsed + deltaSeconds * 1000)
      return {
        ...prev,
        startedAtMs: prev.running ? current : null,
        accumulatedMs: nextElapsedMs,
      }
    })
  }, [])

  const syncPlannedExerciseIds = useCallback(async (sid: number, ids: number[]) => {
    const unique = [...new Set(ids.filter(id => Number.isInteger(id) && id > 0))]
    await db.workoutSessions.update(sid, { plannedExerciseIds: unique })
  }, [])

  const startSession = useCallback(async () => {
    if (sessionId != null) {
      const existing = await db.workoutSessions.get(sessionId)
      if (existing && !existing.completed) return sessionId
    }

    const now = new Date()
    const today = new Date(now)
    today.setHours(0, 0, 0, 0)
    const tomorrow = new Date(today)
    tomorrow.setDate(tomorrow.getDate() + 1)

    let session = await db.workoutSessions
      .where('date')
      .between(today, tomorrow, true, false)
      .and(item => !item.completed)
      .first()

    if (!session) {
      const twelveHoursAgo = new Date(now.getTime() - 12 * 60 * 60 * 1000)
      session = await db.workoutSessions
        .where('date')
        .between(twelveHoursAgo, tomorrow, true, false)
        .and(item => !item.completed)
        .last()
    }

    if (!session) {
      const id = await db.workoutSessions.add({
        date: now,
        completed: false,
        plannedExerciseIds: [],
      })
      session = { id, date: now, completed: false, plannedExerciseIds: [] }
    }

    setSessionId(session.id!)
    return session.id!
  }, [sessionId])

  const resumeSession = useCallback(async (targetSessionId: number): Promise<boolean> => {
    const session = await db.workoutSessions.get(targetSessionId)
    if (!session || session.id == null) return false

    if (session.completed) {
      await db.workoutSessions.update(targetSessionId, { completed: false })
    }

    const { restored, initialDrafts } = await buildHydratedSessionData(session)
    setSessionId(session.id)
    setActiveExercises(restored)
    setDraftInputs(initialDrafts)
    setSelectedExerciseId(restored[restored.length - 1]?.exercise.id ?? null)
    triggerHaptic(20)
    return true
  }, [])

  const setDraftInput = useCallback((exerciseId: number, patch: Partial<ExerciseDraftInput>) => {
    setDraftInputs(prev => {
      const current = prev[exerciseId] ?? { weight: '', reps: '', setTag: 'normal' as SetTag }
      return {
        ...prev,
        [exerciseId]: { ...current, ...patch },
      }
    })
  }, [])

  const selectExercise = useCallback((exerciseId: number | null) => {
    setSelectedExerciseId(exerciseId)
    if (exerciseId == null) return

    setDraftInputs(prev => {
      const existingDraft = prev[exerciseId]
      if (existingDraft && (existingDraft.weight !== '' || existingDraft.reps !== '')) {
        return prev
      }
      const target = mergedActiveExercises.find(item => item.exercise.id === exerciseId)
      if (!target) return prev
      return {
        ...prev,
        [exerciseId]: getRecommendedDraft(target.exercise, target.sets),
      }
    })
  }, [mergedActiveExercises])

  const addExerciseToSession = useCallback(async (exercise: Exercise) => {
    const activeId = sessionId ?? await startSession()
    if (!activeId || exercise.id == null) return

    const exerciseId = exercise.id
    let nextIds: number[] = []
    setActiveExercises(prev => {
      const next = prev.some(item => item.exercise.id === exerciseId)
        ? prev
        : [...prev, { exercise, sets: [] }]
      nextIds = next.map(item => item.exercise.id).filter((id): id is number => id != null)
      return next
    })
    setDraftInputs(prev => {
      if (prev[exerciseId] && (prev[exerciseId].weight !== '' || prev[exerciseId].reps !== '')) {
        return prev
      }
      return {
        ...prev,
        [exerciseId]: getRecommendedDraft(exercise, []),
      }
    })
    setSelectedExerciseId(exerciseId)

    const currentDoc = await db.workoutSessions.get(activeId)
    const mergedPlanned = [...new Set([...(currentDoc?.plannedExerciseIds ?? []), ...nextIds, exerciseId])]
    await syncPlannedExerciseIds(activeId, mergedPlanned)
  }, [sessionId, startSession, syncPlannedExerciseIds])

  const loadExercisesIntoSession = useCallback(async (exerciseIds: readonly number[]) => {
    const uniqueIds = [...new Set(exerciseIds.filter(id => Number.isInteger(id) && id > 0))]
    if (uniqueIds.length === 0) return 0

    const activeId = sessionId ?? await startSession()
    if (!activeId) return 0

    const records = await db.exercises.bulkGet(uniqueIds)
    const validExercises = records.filter((item): item is Exercise => Boolean(item && item.id != null))
    if (validExercises.length === 0) return 0

    setActiveExercises(prev => {
      const existingIds = new Set(prev.map(item => item.exercise.id))
      const toAppend = validExercises
        .filter(item => !existingIds.has(item.id))
        .map(exercise => ({ exercise, sets: [] as ActiveSet[] }))
      return toAppend.length > 0 ? [...prev, ...toAppend] : prev
    })

    setDraftInputs(prev => {
      const next = { ...prev }
      for (const exercise of validExercises) {
        const eId = exercise.id!
        if (!next[eId] || (next[eId].weight === '' && next[eId].reps === '')) {
          next[eId] = getRecommendedDraft(exercise, [])
        }
      }
      return next
    })

    setSelectedExerciseId(prev => prev ?? validExercises[0]?.id ?? null)

    const currentDoc = await db.workoutSessions.get(activeId)
    const mergedPlanned = [
      ...new Set([
        ...(currentDoc?.plannedExerciseIds ?? []),
        ...validExercises.map(e => e.id!),
      ]),
    ]
    await syncPlannedExerciseIds(activeId, mergedPlanned)

    triggerHaptic(20)
    return validExercises.length
  }, [sessionId, startSession, syncPlannedExerciseIds])

  const moveActiveExercise = useCallback(async (exerciseId: number, direction: -1 | 1) => {
    let reorderedIds: number[] = []
    setActiveExercises(prev => {
      const index = prev.findIndex(item => item.exercise.id === exerciseId)
      const targetIndex = index + direction
      if (index < 0 || targetIndex < 0 || targetIndex >= prev.length) return prev
      const next = [...prev]
      const [moved] = next.splice(index, 1)
      next.splice(targetIndex, 0, moved)
      reorderedIds = next.map(item => item.exercise.id).filter((id): id is number => id != null)
      return next
    })
    triggerHaptic(10)
    if (sessionId != null && reorderedIds.length > 0) {
      await syncPlannedExerciseIds(sessionId, reorderedIds)
    }
  }, [sessionId, syncPlannedExerciseIds])

  const saveWorkingReference = useCallback(async (
    exerciseId: number,
    weight: number,
    reps: number,
    setsCount?: number,
  ) => {
    const existing = await db.exercises.get(exerciseId)
    if (!existing) return
    await db.exercises.update(exerciseId, {
      workingWeight: weight,
      workingReps: reps,
      workingSets: setsCount && setsCount > 0 ? setsCount : (existing.workingSets ?? 4),
    })
    triggerHaptic(20)
  }, [])

  const addSet = useCallback(async (
    exerciseId: number,
    weight: number,
    reps: number,
    setTag: SetTag = 'normal',
  ) => {
    if (!sessionId) return undefined

    const [existingSets, exercise] = await Promise.all([
      db.workoutSets.where({ sessionId, exerciseId }).toArray(),
      db.exercises.get(exerciseId),
    ])

    const newSet: WorkoutSet = {
      sessionId,
      exerciseId,
      setNumber: existingSets.length + 1,
      weight,
      reps,
      completed: true,
      setTag,
    }

    const setId = await db.workoutSets.add(newSet)

    setActiveExercises(prev =>
      prev.map(ae => {
        if (ae.exercise.id === exerciseId) {
          return {
            ...ae,
            sets: [
              ...ae.sets,
              { id: setId, setNumber: newSet.setNumber, weight, reps, completed: true, setTag },
            ],
          }
        }
        return ae
      }),
    )

    // 热身组录入后顺手自动切换回正式组标记，正式组保持正式组
    setDraftInputs(prev => ({
      ...prev,
      [exerciseId]: {
        weight: String(weight),
        reps: String(reps),
        setTag: setTag === 'warmup' ? 'normal' : setTag,
      },
    }))

    const pr = await evaluateAndSavePrOnAdd(exerciseId, weight, reps, setTag)
    if (pr) {
      triggerHaptic([35, 50, 75])
      showPrBanner(pr)
    } else {
      triggerHaptic(25)
    }

    startRestTimer(exercise?.restSeconds, exercise?.name)
    return setId
  }, [sessionId, showPrBanner, startRestTimer])

  const updateSet = useCallback(async (
    setId: number,
    exerciseId: number,
    weight: number,
    reps: number,
    setTag: SetTag = 'normal',
  ) => {
    const previous = await db.workoutSets.get(setId)
    await db.workoutSets.update(setId, { weight, reps, setTag })

    setActiveExercises(prev =>
      prev.map(ae => {
        if (ae.exercise.id !== exerciseId) return ae
        return {
          ...ae,
          sets: ae.sets.map(item =>
            item.id === setId ? { ...item, weight, reps, setTag } : item,
          ),
        }
      }),
    )

    const exercise = await db.exercises.get(exerciseId)
    const isAssisted = exercise?.weightType === 'assisted'
    const affectedCandidate = previous
      ? (isAssisted ? Math.min(previous.weight, weight) : Math.max(previous.weight, weight))
      : weight

    const pr = await recalibrateExerciseMaxRecord(exerciseId, affectedCandidate)
    if (pr) {
      triggerHaptic([35, 50, 75])
      showPrBanner(pr)
    } else {
      triggerHaptic(20)
    }
  }, [showPrBanner])

  const deleteSet = useCallback(async (setId: number, exerciseId: number) => {
    if (!sessionId) return
    const previous = await db.workoutSets.get(setId)

    let reindexed: ActiveSet[] = []
    await db.transaction('rw', db.workoutSets, async () => {
      await db.workoutSets.delete(setId)
      const remaining = await db.workoutSets
        .where({ sessionId, exerciseId })
        .toArray()
      remaining.sort((a, b) => a.setNumber - b.setNumber)

      await Promise.all(
        remaining.map((item, idx) => {
          const nextNumber = idx + 1
          return item.id != null && item.setNumber !== nextNumber
            ? db.workoutSets.update(item.id, { setNumber: nextNumber })
            : Promise.resolve(0)
        }),
      )

      reindexed = remaining.map((item, idx) => ({
        id: item.id,
        setNumber: idx + 1,
        weight: item.weight,
        reps: item.reps,
        completed: item.completed,
        setTag: item.setTag,
      }))
    })

    setActiveExercises(prev =>
      prev.map(ae => (ae.exercise.id === exerciseId ? { ...ae, sets: reindexed } : ae)),
    )

    if (previous) {
      await recalibrateExerciseMaxRecord(exerciseId, previous.weight)
    }
    triggerHaptic(20)
  }, [sessionId])

  const removeActiveExercise = useCallback(async (exerciseId: number) => {
    if (!sessionId) return
    const [existing, exercise, sessionDoc] = await Promise.all([
      db.workoutSets.where({ sessionId, exerciseId }).toArray(),
      db.exercises.get(exerciseId),
      db.workoutSessions.get(sessionId),
    ])

    await db.workoutSets.where({ sessionId, exerciseId }).delete()
    if (existing.length > 0) {
      const isAssisted = exercise?.weightType === 'assisted'
      const extremeRemoved = existing.reduce(
        (acc, item) => (isAssisted ? Math.min(acc, item.weight) : Math.max(acc, item.weight)),
        existing[0].weight,
      )
      await recalibrateExerciseMaxRecord(exerciseId, extremeRemoved)
    }

    if (sessionDoc?.plannedExerciseIds) {
      await syncPlannedExerciseIds(
        sessionId,
        sessionDoc.plannedExerciseIds.filter(id => id !== exerciseId),
      )
    }

    setActiveExercises(prev => {
      const next = prev.filter(ae => ae.exercise.id !== exerciseId)
      setSelectedExerciseId(currentSelected =>
        currentSelected === exerciseId
          ? (next[next.length - 1]?.exercise.id ?? null)
          : currentSelected,
      )
      return next
    })
    setDraftInputs(prev => {
      const next = { ...prev }
      delete next[exerciseId]
      return next
    })
  }, [sessionId, syncPlannedExerciseIds])

  const finishSession = useCallback(async (note?: string) => {
    if (!sessionId) return
    const existing = await db.workoutSessions.get(sessionId)
    const durationSeconds = existing?.date
      ? Math.max(0, Math.round((Date.now() - new Date(existing.date).getTime()) / 1000))
      : undefined
    const cleanedNote = note?.trim()

    await db.workoutSessions.update(sessionId, {
      completed: true,
      ...(cleanedNote ? { note: cleanedNote } : {}),
      ...(durationSeconds !== undefined ? { durationSeconds } : {}),
    })
    void cancelNativeRestNotification()
    setSessionId(null)
    setActiveExercises([])
    setSelectedExerciseId(null)
    setDraftInputs({})
    setTimer(prev => ({
      ...DEFAULT_REST_TIMER_STATE,
      mode: prev.mode,
      targetSeconds: prev.targetSeconds,
      customSeconds: prev.customSeconds,
    }))
    triggerHaptic([30, 50, 30])
  }, [sessionId])

  const discardSession = useCallback(async () => {
    if (!sessionId) return
    const [sessionSets, allExercises] = await Promise.all([
      db.workoutSets.where('sessionId').equals(sessionId).toArray(),
      db.exercises.toArray(),
    ])
    const typeMap = new Map(allExercises.map(e => [e.id, e.weightType]))
    const affectedByExercise = new Map<number, number>()

    for (const item of sessionSets) {
      const prevExtreme = affectedByExercise.get(item.exerciseId)
      const isAssisted = typeMap.get(item.exerciseId) === 'assisted'
      if (prevExtreme === undefined) {
        affectedByExercise.set(item.exerciseId, item.weight)
      } else {
        affectedByExercise.set(
          item.exerciseId,
          isAssisted ? Math.min(prevExtreme, item.weight) : Math.max(prevExtreme, item.weight),
        )
      }
    }

    await db.workoutSets.where('sessionId').equals(sessionId).delete()
    await db.workoutSessions.delete(sessionId)

    for (const [eId, extremeRemoved] of affectedByExercise.entries()) {
      await recalibrateExerciseMaxRecord(eId, extremeRemoved)
    }

    void cancelNativeRestNotification()
    setSessionId(null)
    setActiveExercises([])
    setSelectedExerciseId(null)
    setDraftInputs({})
    setTimer(prev => ({
      ...DEFAULT_REST_TIMER_STATE,
      mode: prev.mode,
      targetSeconds: prev.targetSeconds,
      customSeconds: prev.customSeconds,
    }))
  }, [sessionId])

  const value = useMemo(
    () => ({
      sessionId,
      currentSession,
      activeExercises: mergedActiveExercises,
      selectedExerciseId,
      draftInputs,
      previousSetsByExercise,
      latestPr,
      clearLatestPr,
      startSession,
      resumeSession,
      selectExercise,
      setDraftInput,
      addExerciseToSession,
      loadExercisesIntoSession,
      moveActiveExercise,
      removeActiveExercise,
      saveWorkingReference,
      finishSession,
      discardSession,
      addSet,
      updateSet,
      deleteSet,
      timerMode: timer.mode,
      timerTargetSeconds: timer.targetSeconds,
      timerCustomSeconds: timer.customSeconds,
      timerSeconds,
      timerRunning: timer.running,
      timerFinished,
      timerSoundEnabled,
      setTimerSoundEnabled,
      toggleTimer,
      resetTimer,
      startRestTimer,
      setTimerPreset,
      setCustomCountdown,
      adjustTimerSeconds,
    }),
    [
      sessionId,
      currentSession,
      mergedActiveExercises,
      selectedExerciseId,
      draftInputs,
      previousSetsByExercise,
      latestPr,
      clearLatestPr,
      startSession,
      resumeSession,
      selectExercise,
      setDraftInput,
      addExerciseToSession,
      loadExercisesIntoSession,
      moveActiveExercise,
      removeActiveExercise,
      saveWorkingReference,
      finishSession,
      discardSession,
      addSet,
      updateSet,
      deleteSet,
      timer.mode,
      timer.targetSeconds,
      timer.customSeconds,
      timerSeconds,
      timer.running,
      timerFinished,
      timerSoundEnabled,
      setTimerSoundEnabled,
      toggleTimer,
      resetTimer,
      startRestTimer,
      setTimerPreset,
      setCustomCountdown,
      adjustTimerSeconds,
    ],
  )

  return <WorkoutContext.Provider value={value}>{children}</WorkoutContext.Provider>
}
