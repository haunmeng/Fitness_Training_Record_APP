import { useCallback } from 'react'
import { Capacitor } from '@capacitor/core'
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { db } from '../db/database'
import { normalizeExerciseTags, type RecordType, type SetTag, type WeightType } from '../types'

export type ImportMode = 'merge' | 'overwrite'

export interface ExportData {
  version: number
  exportedAt: string
  exercises: Array<{
    id?: number
    name: string
    recordType?: RecordType
    weightType?: WeightType
    restSeconds?: number
    maxWeight?: number
    maxReps?: number
    maxSets?: number
    workingWeight?: number
    workingReps?: number
    workingSets?: number
    tags: string[]
    createdAt: string
  }>
  customExerciseTags?: Array<{
    id?: number
    name: string
    color: string
    createdAt: string
  }>
  workoutTemplates?: Array<{
    id?: number
    name: string
    exerciseIds: number[]
    createdAt: string
  }>
  workoutSessions: Array<{
    id?: number
    date: string
    completed: boolean
    note?: string
    durationSeconds?: number
    plannedExerciseIds?: number[]
  }>
  workoutSets: Array<{
    id?: number
    sessionId: number
    exerciseId: number
    setNumber: number
    weight: number
    reps: number
    completed: boolean
    setTag?: SetTag
  }>
  bodyMetrics?: Array<{
    id?: number
    date: string
    weightKg: number
    bodyFat?: number
    note?: string
  }>
}

export interface ExportResult {
  isNative: boolean
  filename: string
  json: string
  counts: {
    exercises: number
    sessions: number
    sets: number
  }
  documentsSaved: boolean
  documentsPath?: string
  privateSaved: boolean
  shareUri?: string
  shared: boolean
  shareCanceled: boolean
  shareError?: string
}

export interface ImportResult {
  exercises: number
  sessions: number
  sets: number
}

function toSafeDate(value: unknown): Date {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value)
    if (!Number.isNaN(parsed.getTime())) {
      return parsed
    }
  }
  return new Date()
}

function toSafeIsoString(value: unknown): string {
  return toSafeDate(value).toISOString()
}

function buildBackupFilename(now = new Date()): string {
  const yyyy = now.getFullYear()
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const dd = String(now.getDate()).padStart(2, '0')
  const hh = String(now.getHours()).padStart(2, '0')
  const mi = String(now.getMinutes()).padStart(2, '0')
  const ss = String(now.getSeconds()).padStart(2, '0')
  return `fitness_backup_${yyyy}${mm}${dd}_${hh}${mi}${ss}.json`
}

function triggerBrowserDownload(json: string, filename: string) {
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

function getErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message
  if (err && typeof err === 'object' && 'message' in err) {
    return String((err as { message: unknown }).message)
  }
  return String(err)
}

function isShareCanceledError(err: unknown): boolean {
  const msg = getErrorMessage(err).toLowerCase()
  return msg.includes('cancel') || msg.includes('abort')
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // 某些 WebView 禁用 navigator.clipboard 时继续尝试 execCommand 兜底
  }

  try {
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.left = '-9999px'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    textarea.focus()
    textarea.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(textarea)
    return ok
  } catch {
    return false
  }
}

export function useDataIO() {
  const exportData = useCallback(async (): Promise<ExportData> => {
    const [exercises, customTags, templates, workoutSessions, workoutSets, bodyMetrics] = await Promise.all([
      db.exercises.toArray(),
      db.customExerciseTags.toArray(),
      db.workoutTemplates.toArray(),
      db.workoutSessions.toArray(),
      db.workoutSets.toArray(),
      db.bodyMetrics.toArray(),
    ])

    return {
      version: 4,
      exportedAt: new Date().toISOString(),
      exercises: exercises.map(e => ({
        ...e,
        tags: normalizeExerciseTags(e.tags),
        createdAt: toSafeIsoString(e.createdAt),
      })),
      customExerciseTags: customTags.map(tag => ({
        ...tag,
        createdAt: toSafeIsoString(tag.createdAt),
      })),
      workoutTemplates: templates.map(tpl => ({
        ...tpl,
        createdAt: toSafeIsoString(tpl.createdAt),
      })),
      workoutSessions: workoutSessions.map(s => ({
        ...s,
        date: toSafeIsoString(s.date),
      })),
      workoutSets: workoutSets.map(s => ({ ...s })),
      bodyMetrics: bodyMetrics.map(m => ({
        ...m,
        date: toSafeIsoString(m.date),
      })),
    }
  }, [])

  const shareBackupFile = useCallback(async (shareUri: string) => {
    await Share.share({
      title: '健身训练记录备份',
      files: [shareUri],
      dialogTitle: '保存或分享训练数据',
    })
  }, [])

  const downloadJSON = useCallback(async (): Promise<ExportResult> => {
    const data = await exportData()
    const json = JSON.stringify(data, null, 2)
    const filename = buildBackupFilename()
    const counts = {
      exercises: data.exercises.length,
      sessions: data.workoutSessions.length,
      sets: data.workoutSets.length,
    }

    if (!Capacitor.isNativePlatform()) {
      triggerBrowserDownload(json, filename)
      return {
        isNative: false,
        filename,
        json,
        counts,
        documentsSaved: false,
        privateSaved: false,
        shared: true,
        shareCanceled: false,
      }
    }

    let shareUri: string | undefined
    let privateSaved = false

    // 1. 写入 Cache 目录用于系统 FileProvider 安全分享（无需存储权限，所有 Android 版本稳定）
    try {
      const cacheResult = await Filesystem.writeFile({
        path: filename,
        data: json,
        directory: Directory.Cache,
        encoding: Encoding.UTF8,
      })
      shareUri = cacheResult.uri
    } catch (e) {
      console.warn('写入缓存目录失败:', e)
    }

    // 2. 同时写入应用私有 Data 目录留存最近一份副本
    try {
      const dataResult = await Filesystem.writeFile({
        path: 'fitness_data.json',
        data: json,
        directory: Directory.Data,
        encoding: Encoding.UTF8,
      })
      privateSaved = true
      if (!shareUri) shareUri = dataResult.uri
    } catch (e) {
      console.warn('写入应用私有目录失败:', e)
    }

    // 3. 写入公共 Documents/FitnessRecord/（文件管理可见，且卸载 App 后不丢失）
    const documentsRelPath = `FitnessRecord/${filename}`
    let documentsSaved = false
    try {
      await Filesystem.writeFile({
        path: documentsRelPath,
        data: json,
        directory: Directory.Documents,
        encoding: Encoding.UTF8,
        recursive: true,
      })
      documentsSaved = true
    } catch (e) {
      console.warn('写入公共 Documents 目录失败:', e)
    }

    if (!shareUri && !documentsSaved) {
      throw new Error('无法写入设备存储，请检查存储权限或使用复制备份文本')
    }

    // 4. 调起系统分享面板（纯文件分享，不混入 EXTRA_TEXT 以免微信等应用识别异常）
    let shared = false
    let shareCanceled = false
    let shareError: string | undefined

    if (shareUri) {
      try {
        await shareBackupFile(shareUri)
        shared = true
      } catch (e) {
        if (isShareCanceledError(e)) {
          shareCanceled = true
        } else {
          shareError = getErrorMessage(e)
        }
      }
    }

    return {
      isNative: true,
      filename,
      json,
      counts,
      documentsSaved,
      documentsPath: documentsSaved ? `Documents/${documentsRelPath}` : undefined,
      privateSaved,
      shareUri,
      shared,
      shareCanceled,
      shareError,
    }
  }, [exportData, shareBackupFile])

  const importData = useCallback(async (
    input: File | string,
    mode: ImportMode = 'merge',
  ): Promise<ImportResult> => {
    const rawText = typeof input === 'string' ? input : await input.text()
    const cleanedText = rawText.replace(/^\uFEFF/, '').trim()
    if (!cleanedText) {
      throw new Error('文件内容为空')
    }

    let data: ExportData
    try {
      data = JSON.parse(cleanedText) as ExportData
    } catch {
      throw new Error('无法解析 JSON，请确认选择或粘贴的是完整的训练备份文件')
    }

    if (!Array.isArray(data.exercises) || !Array.isArray(data.workoutSessions) || !Array.isArray(data.workoutSets)) {
      throw new Error('无效的数据文件格式：缺少必要字段')
    }

    let exerciseCount = 0
    let sessionCount = 0
    let setCount = 0

    await db.transaction(
      'rw',
      [db.exercises, db.customExerciseTags, db.workoutTemplates, db.workoutSessions, db.workoutSets, db.bodyMetrics],
      async () => {
        if (mode === 'overwrite') {
          await db.workoutSets.clear()
          await db.workoutSessions.clear()
          await db.workoutTemplates.clear()
          await db.customExerciseTags.clear()
          await db.exercises.clear()
          await db.bodyMetrics.clear()

          if (Array.isArray(data.customExerciseTags)) {
            for (const tag of data.customExerciseTags) {
              const name = typeof tag?.name === 'string' ? tag.name.trim() : ''
              if (!name) continue
              await db.customExerciseTags.add({
                name,
                color: tag.color || '#4ade80',
                createdAt: toSafeDate(tag.createdAt),
              })
            }
          }

          const exerciseIdMap: Record<number, number> = {}
          for (const e of data.exercises) {
            const cleanName = typeof e?.name === 'string' ? e.name.trim() : ''
            if (!cleanName) continue
            const { id, createdAt, ...rest } = e
            const newId = await db.exercises.add({
              ...rest,
              name: cleanName,
              tags: normalizeExerciseTags(rest.tags),
              createdAt: toSafeDate(createdAt),
            })
            if (id != null) exerciseIdMap[id] = newId
            exerciseCount++
          }

          if (Array.isArray(data.workoutTemplates)) {
            for (const tpl of data.workoutTemplates) {
              const cleanName = typeof tpl?.name === 'string' ? tpl.name.trim() : ''
              if (!cleanName) continue
              const mappedIds = (tpl.exerciseIds ?? [])
                .map(oldId => exerciseIdMap[oldId] ?? oldId)
                .filter(id => Number.isInteger(id) && id > 0)
              if (mappedIds.length > 0) {
                await db.workoutTemplates.add({
                  name: cleanName,
                  exerciseIds: [...new Set(mappedIds)],
                  createdAt: toSafeDate(tpl.createdAt),
                })
              }
            }
          }

          const sessionIdMap: Record<number, number> = {}
          for (const s of data.workoutSessions) {
            if (!s) continue
            const { id, date, ...rest } = s
            const newId = await db.workoutSessions.add({
              ...rest,
              completed: Boolean(rest.completed),
              date: toSafeDate(date),
            })
            if (id != null) sessionIdMap[id] = newId
            sessionCount++
          }

          for (const set of data.workoutSets) {
            if (!set) continue
            await db.workoutSets.add({
              sessionId: sessionIdMap[set.sessionId] ?? set.sessionId,
              exerciseId: exerciseIdMap[set.exerciseId] ?? set.exerciseId,
              setNumber: Number(set.setNumber) || 1,
              weight: Number(set.weight) || 0,
              reps: Number(set.reps) || 0,
              completed: Boolean(set.completed),
              ...(set.setTag ? { setTag: set.setTag } : {}),
            })
            setCount++
          }

          if (Array.isArray(data.bodyMetrics)) {
            for (const m of data.bodyMetrics) {
              if (!m || !Number.isFinite(Number(m.weightKg))) continue
              await db.bodyMetrics.add({
                date: toSafeDate(m.date),
                weightKg: Number(m.weightKg),
                ...(m.bodyFat != null ? { bodyFat: Number(m.bodyFat) } : {}),
                ...(m.note ? { note: m.note } : {}),
              })
            }
          }
          return
        }

        // ===== 合并模式（保留现有数据，按名称和时间戳去重合并） =====
        const [existingTags, existingExercises, existingTemplates, existingSessions, existingSets, existingMetrics] =
          await Promise.all([
            db.customExerciseTags.toArray(),
            db.exercises.toArray(),
            db.workoutTemplates.toArray(),
            db.workoutSessions.toArray(),
            db.workoutSets.toArray(),
            db.bodyMetrics.toArray(),
          ])

        const existingTagNames = new Set(existingTags.map(t => t.name.trim().toLowerCase()))
        if (Array.isArray(data.customExerciseTags)) {
          for (const tag of data.customExerciseTags) {
            const name = typeof tag?.name === 'string' ? tag.name.trim() : ''
            if (!name || existingTagNames.has(name.toLowerCase())) continue
            await db.customExerciseTags.add({
              name,
              color: tag.color || '#4ade80',
              createdAt: toSafeDate(tag.createdAt),
            })
            existingTagNames.add(name.toLowerCase())
          }
        }

        const exerciseByName = new Map(
          existingExercises.map(e => [e.name.trim().toLowerCase(), e]),
        )
        const exerciseIdMap: Record<number, number> = {}

        for (const e of data.exercises) {
          const cleanName = typeof e?.name === 'string' ? e.name.trim() : ''
          if (!cleanName) continue
          const key = cleanName.toLowerCase()
          const matched = exerciseByName.get(key)

          if (matched && matched.id != null) {
            if (e.id != null) exerciseIdMap[e.id] = matched.id
            const resolvedWeightType: WeightType =
              (matched.weightType ?? e.weightType) === 'assisted' ? 'assisted' : 'normal'
            const mergedTags = normalizeExerciseTags([...(matched.tags ?? []), ...(e.tags ?? [])])
            const incomingBetterMax =
              e.maxWeight != null &&
              (matched.maxWeight == null ||
                (resolvedWeightType === 'assisted'
                  ? e.maxWeight < matched.maxWeight
                  : e.maxWeight > matched.maxWeight))
            await db.exercises.update(matched.id, {
              tags: mergedTags,
              recordType: matched.recordType ?? e.recordType ?? 'weight_reps',
              weightType: resolvedWeightType,
              restSeconds: matched.restSeconds ?? e.restSeconds,
              maxWeight: incomingBetterMax ? e.maxWeight : matched.maxWeight,
              maxReps: incomingBetterMax ? e.maxReps : matched.maxReps,
              maxSets: incomingBetterMax ? e.maxSets : matched.maxSets,
              workingWeight: matched.workingWeight ?? e.workingWeight,
              workingReps: matched.workingReps ?? e.workingReps,
              workingSets: matched.workingSets ?? e.workingSets,
            })
          } else {
            const { id, createdAt, ...rest } = e
            const safeCreated = toSafeDate(createdAt)
            const newId = await db.exercises.add({
              ...rest,
              name: cleanName,
              tags: normalizeExerciseTags(rest.tags),
              createdAt: safeCreated,
            })
            if (id != null) exerciseIdMap[id] = newId
            exerciseByName.set(key, { ...rest, id: newId, name: cleanName, createdAt: safeCreated })
            exerciseCount++
          }
        }

        if (Array.isArray(data.workoutTemplates)) {
          const existingTemplateNames = new Set(existingTemplates.map(t => t.name.trim().toLowerCase()))
          for (const tpl of data.workoutTemplates) {
            const cleanName = typeof tpl?.name === 'string' ? tpl.name.trim() : ''
            if (!cleanName || existingTemplateNames.has(cleanName.toLowerCase())) continue
            const mappedIds = (tpl.exerciseIds ?? [])
              .map(oldId => exerciseIdMap[oldId] ?? oldId)
              .filter(id => Number.isInteger(id) && id > 0)
            if (mappedIds.length > 0) {
              await db.workoutTemplates.add({
                name: cleanName,
                exerciseIds: [...new Set(mappedIds)],
                createdAt: toSafeDate(tpl.createdAt),
              })
              existingTemplateNames.add(cleanName.toLowerCase())
            }
          }
        }

        const sessionIdMap: Record<number, number> = {}
        for (const s of data.workoutSessions) {
          if (!s) continue
          const safeDate = toSafeDate(s.date)
          const incomingMs = safeDate.getTime()
          const matchedSession = existingSessions.find(
            item => item.id != null && Math.abs(new Date(item.date).getTime() - incomingMs) < 60_000,
          )
          if (matchedSession && matchedSession.id != null) {
            if (s.id != null) sessionIdMap[s.id] = matchedSession.id
            await db.workoutSessions.update(matchedSession.id, {
              completed: matchedSession.completed || Boolean(s.completed),
              note: matchedSession.note || s.note,
              durationSeconds: matchedSession.durationSeconds ?? s.durationSeconds,
            })
          } else {
            const { id, ...rest } = s
            const newId = await db.workoutSessions.add({
              ...rest,
              completed: Boolean(rest.completed),
              date: safeDate,
            })
            if (id != null) sessionIdMap[id] = newId
            sessionCount++
          }
        }

        const existingSetKeys = new Set(
          existingSets.map(s => `${s.sessionId}_${s.exerciseId}_${s.setNumber}`),
        )
        for (const set of data.workoutSets) {
          if (!set) continue
          const mappedSessionId = sessionIdMap[set.sessionId] ?? set.sessionId
          const mappedExerciseId = exerciseIdMap[set.exerciseId] ?? set.exerciseId
          const setNumber = Number(set.setNumber) || 1
          const key = `${mappedSessionId}_${mappedExerciseId}_${setNumber}`
          if (!existingSetKeys.has(key)) {
            await db.workoutSets.add({
              sessionId: mappedSessionId,
              exerciseId: mappedExerciseId,
              setNumber,
              weight: Number(set.weight) || 0,
              reps: Number(set.reps) || 0,
              completed: Boolean(set.completed),
              ...(set.setTag ? { setTag: set.setTag } : {}),
            })
            existingSetKeys.add(key)
            setCount++
          }
        }

        if (Array.isArray(data.bodyMetrics)) {
          for (const m of data.bodyMetrics) {
            if (!m || !Number.isFinite(Number(m.weightKg))) continue
            const incomingMs = toSafeDate(m.date).getTime()
            const exists = existingMetrics.some(
              item => Math.abs(new Date(item.date).getTime() - incomingMs) < 60_000,
            )
            if (!exists) {
              await db.bodyMetrics.add({
                date: toSafeDate(m.date),
                weightKg: Number(m.weightKg),
                ...(m.bodyFat != null ? { bodyFat: Number(m.bodyFat) } : {}),
                ...(m.note ? { note: m.note } : {}),
              })
            }
          }
        }
      },
    )

    return { exercises: exerciseCount, sessions: sessionCount, sets: setCount }
  }, [])

  return { exportData, downloadJSON, shareBackupFile, importData }
}
