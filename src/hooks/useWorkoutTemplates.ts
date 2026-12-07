import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/database'
import type { WorkoutTemplate } from '../types'

function normalizeIds(ids: readonly number[]): number[] {
  return [...new Set(ids.filter(id => Number.isInteger(id) && id > 0))]
}

export function useWorkoutTemplates() {
  const templates = useLiveQuery(() =>
    db.workoutTemplates.orderBy('createdAt').reverse().toArray(),
  ) ?? []

  const addTemplate = async (name: string, exerciseIds: readonly number[]) => {
    const template: WorkoutTemplate = {
      name: name.trim(),
      exerciseIds: normalizeIds(exerciseIds),
      createdAt: new Date(),
    }
    return db.workoutTemplates.add(template)
  }

  const updateTemplate = async (id: number, name: string, exerciseIds: readonly number[]) => {
    return db.workoutTemplates.update(id, {
      name: name.trim(),
      exerciseIds: normalizeIds(exerciseIds),
    })
  }

  const deleteTemplate = async (id: number) => {
    return db.workoutTemplates.delete(id)
  }

  return { templates, addTemplate, updateTemplate, deleteTemplate }
}
