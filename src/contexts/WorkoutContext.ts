import { createContext } from 'react'
import type { ActiveExercise, ActiveSet, Exercise, PrAchievement, SetTag, WorkoutSession } from '../types'
import type { TimerMode } from './WorkoutConfig'

export interface ExerciseDraftInput {
  weight: string
  reps: string
  setTag?: SetTag
}

export interface WorkoutContextValue {
  sessionId: number | null
  currentSession: WorkoutSession | undefined
  activeExercises: ActiveExercise[]
  selectedExerciseId: number | null
  draftInputs: Record<number, ExerciseDraftInput>
  previousSetsByExercise: Record<number, ActiveSet[]>
  latestPr: PrAchievement | null
  clearLatestPr: () => void

  // Session & exercise actions
  startSession: () => Promise<number>
  resumeSession: (targetSessionId: number) => Promise<boolean>
  selectExercise: (exerciseId: number | null) => void
  setDraftInput: (exerciseId: number, patch: Partial<ExerciseDraftInput>) => void
  addExerciseToSession: (exercise: Exercise) => Promise<void>
  loadExercisesIntoSession: (exerciseIds: readonly number[]) => Promise<number>
  moveActiveExercise: (exerciseId: number, direction: -1 | 1) => Promise<void>
  removeActiveExercise: (exerciseId: number) => Promise<void>
  saveWorkingReference: (exerciseId: number, weight: number, reps: number, setsCount?: number) => Promise<void>
  finishSession: (note?: string) => Promise<void>
  discardSession: () => Promise<void>

  // Set actions (add / edit / delete)
  addSet: (exerciseId: number, weight: number, reps: number, setTag?: SetTag) => Promise<number | undefined>
  updateSet: (setId: number, exerciseId: number, weight: number, reps: number, setTag?: SetTag) => Promise<void>
  deleteSet: (setId: number, exerciseId: number) => Promise<void>

  // Rest timer state & controls
  timerMode: TimerMode
  timerTargetSeconds: number
  timerCustomSeconds: number
  timerSeconds: number
  timerRunning: boolean
  timerFinished: boolean
  timerSoundEnabled: boolean
  setTimerSoundEnabled: (enabled: boolean) => void
  toggleTimer: () => void
  resetTimer: () => void
  startRestTimer: (overrideSeconds?: number, exerciseName?: string) => void
  setTimerPreset: (mode: TimerMode, targetSeconds?: number) => void
  setCustomCountdown: (seconds: number) => void
  adjustTimerSeconds: (deltaSeconds: number) => void
}

export const WorkoutContext = createContext<WorkoutContextValue | null>(null)
