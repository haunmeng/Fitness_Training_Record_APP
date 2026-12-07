import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/database'
import { normalizeExerciseTags, type Exercise } from '../types'

export function useExercises() {
  const exercises = useLiveQuery(() =>
    db.exercises.orderBy('createdAt').reverse().toArray(),
  ) ?? []

  const addExercise = async (name: string, data: Partial<Exercise> = {}) => {
    const exercise: Exercise = {
      name: name.trim(),
      weightType: 'normal',
      createdAt: new Date(),
      ...data,
      tags: normalizeExerciseTags(data.tags),
    }
    return db.exercises.add(exercise)
  }

  const updateExercise = async (id: number, data: Partial<Exercise>) => {
    return db.exercises.update(id, {
      ...data,
      ...(data.tags !== undefined ? { tags: normalizeExerciseTags(data.tags) } : {}),
    })
  }

  const deleteExercise = async (id: number) => {
    await db.transaction('rw', [db.exercises, db.workoutSets, db.workoutTemplates], async () => {
      await db.workoutSets.where('exerciseId').equals(id).delete()

      const affectedTemplates = await db.workoutTemplates
        .filter(tpl => tpl.exerciseIds.includes(id))
        .toArray()

      for (const tpl of affectedTemplates) {
        if (tpl.id == null) continue
        const nextIds = tpl.exerciseIds.filter(itemId => itemId !== id)
        if (nextIds.length === 0) {
          await db.workoutTemplates.delete(tpl.id)
        } else {
          await db.workoutTemplates.update(tpl.id, { exerciseIds: nextIds })
        }
      }

      await db.exercises.delete(id)
    })
  }

  return { exercises, addExercise, updateExercise, deleteExercise }
}

export function useExercise(id: number) {
  return useLiveQuery(() => db.exercises.get(id), [id])
}
