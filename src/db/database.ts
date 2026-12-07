import Dexie, { type Table } from 'dexie'
import type {
  BodyMetric,
  CustomExerciseTag,
  Exercise,
  WorkoutSession,
  WorkoutSet,
  WorkoutTemplate,
} from '../types'

class FitnessDB extends Dexie {
  exercises!: Table<Exercise, number>;
  customExerciseTags!: Table<CustomExerciseTag, number>;
  workoutTemplates!: Table<WorkoutTemplate, number>;
  workoutSessions!: Table<WorkoutSession, number>;
  workoutSets!: Table<WorkoutSet, number>;
  bodyMetrics!: Table<BodyMetric, number>;

  constructor() {
    super('FitnessDB')
    this.version(1).stores({
      exercises: '++id, name, createdAt',
      workoutSessions: '++id, date, completed',
      workoutSets: '++id, sessionId, exerciseId, setNumber',
    })
    this.version(2).stores({
      exercises: '++id, name, createdAt',
      customExerciseTags: '++id, name, createdAt',
      workoutSessions: '++id, date, completed',
      workoutSets: '++id, sessionId, exerciseId, setNumber',
    })
    this.version(3).stores({
      exercises: '++id, name, createdAt',
      customExerciseTags: '++id, name, createdAt',
      workoutTemplates: '++id, name, createdAt',
      workoutSessions: '++id, date, completed',
      workoutSets: '++id, sessionId, exerciseId, setNumber',
    })
    this.version(4).stores({
      exercises: '++id, name, createdAt',
      customExerciseTags: '++id, name, createdAt',
      workoutTemplates: '++id, name, createdAt',
      workoutSessions: '++id, date, completed',
      workoutSets: '++id, sessionId, exerciseId, setNumber',
      bodyMetrics: '++id, date',
    })
  }
}

export const db = new FitnessDB()
