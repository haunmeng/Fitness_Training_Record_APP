import { useCallback } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/database'

export function useBodyMetrics() {
  const metrics = useLiveQuery(() =>
    db.bodyMetrics.orderBy('date').reverse().toArray(),
  ) ?? []

  const addBodyMetric = useCallback(async (weightKg: number, bodyFat?: number, note?: string) => {
    const cleanWeight = Math.round(weightKg * 10) / 10
    if (!Number.isFinite(cleanWeight) || cleanWeight <= 0) return undefined
    const cleanFat = bodyFat != null && Number.isFinite(bodyFat) && bodyFat > 0
      ? Math.round(bodyFat * 10) / 10
      : undefined
    const cleanNote = note?.trim() || undefined

    return db.bodyMetrics.add({
      date: new Date(),
      weightKg: cleanWeight,
      ...(cleanFat !== undefined ? { bodyFat: cleanFat } : {}),
      ...(cleanNote ? { note: cleanNote } : {}),
    })
  }, [])

  const deleteBodyMetric = useCallback(async (id: number) => {
    await db.bodyMetrics.delete(id)
  }, [])

  return {
    metrics,
    latestMetric: metrics[0] ?? null,
    addBodyMetric,
    deleteBodyMetric,
  }
}
