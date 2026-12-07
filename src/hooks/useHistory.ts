import { useCallback } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/database'
import {
  computeSetVolumeKg,
  getRecordType,
  type Exercise,
  type RecordType,
  type WeightType,
  type WorkoutSession,
  type WorkoutSet,
} from '../types'

export interface ExerciseGroupDetail {
  name: string
  tags: string[]
  recordType: RecordType
  weightType: WeightType
  exists: boolean
  sets: WorkoutSet[]
}

export interface EnrichedWorkoutSession extends WorkoutSession {
  exerciseGroups: Record<number, ExerciseGroupDetail>
  orderedExerciseIds: number[]
  totalSets: number
  totalVolume: number
}

function buildEnrichedSession(
  session: WorkoutSession,
  sets: WorkoutSet[],
  exerciseMap: Map<number, Exercise>,
): EnrichedWorkoutSession {
  const exerciseGroups: Record<number, ExerciseGroupDetail> = {}
  const orderedExerciseIds: number[] = []
  let totalSets = 0
  let totalVolume = 0

  const sortedSets = [...sets].sort((a, b) => a.setNumber - b.setNumber)

  for (const set of sortedSets) {
    const exercise = exerciseMap.get(set.exerciseId)
    const recordType = getRecordType(exercise)

    if (!exerciseGroups[set.exerciseId]) {
      exerciseGroups[set.exerciseId] = {
        name: exercise?.name ?? '已删除',
        tags: exercise?.tags ?? [],
        recordType,
        weightType: exercise?.weightType === 'assisted' ? 'assisted' : 'normal',
        exists: Boolean(exercise),
        sets: [],
      }
      if (exercise?.id != null) {
        orderedExerciseIds.push(exercise.id)
      }
    }
    exerciseGroups[set.exerciseId].sets.push(set)
    if (set.completed) {
      totalSets++
      totalVolume += computeSetVolumeKg(set, recordType)
    }
  }

  if (orderedExerciseIds.length === 0 && session.plannedExerciseIds?.length) {
    for (const pId of session.plannedExerciseIds) {
      const ex = exerciseMap.get(pId)
      if (ex?.id != null && !orderedExerciseIds.includes(ex.id)) {
        orderedExerciseIds.push(ex.id)
      }
    }
  }

  return {
    ...session,
    exerciseGroups,
    orderedExerciseIds,
    totalSets,
    totalVolume: Math.round(totalVolume * 10) / 10,
  }
}

export function useHistory() {
  const sessions = useLiveQuery(async (): Promise<EnrichedWorkoutSession[]> => {
    const [allSessions, allSets, allExercises] = await Promise.all([
      db.workoutSessions.orderBy('date').reverse().toArray(),
      db.workoutSets.toArray(),
      db.exercises.toArray(),
    ])

    const exerciseMap = new Map<number, Exercise>()
    for (const exercise of allExercises) {
      if (exercise.id != null) exerciseMap.set(exercise.id, exercise)
    }

    const setsBySession = new Map<number, WorkoutSet[]>()
    for (const set of allSets) {
      const list = setsBySession.get(set.sessionId)
      if (list) {
        list.push(set)
      } else {
        setsBySession.set(set.sessionId, [set])
      }
    }

    return allSessions.map(session =>
      buildEnrichedSession(
        session,
        session.id != null ? (setsBySession.get(session.id) ?? []) : [],
        exerciseMap,
      ),
    )
  }) ?? []

  const deleteSession = useCallback(async (id: number) => {
    await db.workoutSets.where('sessionId').equals(id).delete()
    await db.workoutSessions.delete(id)
  }, [])

  const markSessionCompleted = useCallback(async (id: number) => {
    await db.workoutSessions.update(id, { completed: true })
  }, [])

  return { sessions, deleteSession, markSessionCompleted }
}

export function useSessionDetail(sessionId: number) {
  return useLiveQuery(async () => {
    const [session, sets, allExercises] = await Promise.all([
      db.workoutSessions.get(sessionId),
      db.workoutSets.where('sessionId').equals(sessionId).toArray(),
      db.exercises.toArray(),
    ])
    if (!session) return null

    const exerciseMap = new Map<number, Exercise>()
    for (const exercise of allExercises) {
      if (exercise.id != null) exerciseMap.set(exercise.id, exercise)
    }

    return buildEnrichedSession(session, sets, exerciseMap)
  }, [sessionId])
}
