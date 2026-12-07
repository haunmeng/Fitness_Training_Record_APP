import file from '@blueos.storage.file'
import storage from '@blueos.storage.storage'
import { getRecordType, normalizeTags, RECORD_TYPES } from './format.js'

const DB_FILE_URI = 'internal://files/fitness_db_v2.json'
const DB_STORAGE_FALLBACK_KEY = 'fitness_db_v2_json'
const DB_SEEDED_KEY = 'fitness_db_seeded'
const DATA_VERSION = 2

const IO_TIMEOUT_MS = 1200

let dbCache = null
let localRev = 0
let initPromise = null
let writeChain = Promise.resolve()

function getSharedRaw() {
  if (typeof global !== 'undefined' && typeof global.__fitnessDbRaw === 'string') {
    return global.__fitnessDbRaw
  }
  return ''
}

function getSharedRev() {
  if (typeof global !== 'undefined' && typeof global.__fitnessDbRev === 'number') {
    return global.__fitnessDbRev
  }
  return 0
}

function publishSharedSnapshot(snapshot) {
  const nextRev = Math.max(localRev, getSharedRev()) + 1
  localRev = nextRev
  if (typeof global !== 'undefined') {
    global.__fitnessDbRaw = snapshot
    global.__fitnessDbRev = nextRev
  }
  return snapshot
}

function syncFromSharedIfNewer() {
  const sharedRev = getSharedRev()
  const sharedRaw = getSharedRaw()
  if (sharedRev > 0 && sharedRaw && (!dbCache || sharedRev !== localRev)) {
    try {
      dbCache = normalizeDbShape(JSON.parse(sharedRaw))
      localRev = sharedRev
      return true
    } catch (_) {
      return false
    }
  }
  return false
}

function isTodayOrRecentTimestamp(isoOrMs) {
  const ms = typeof isoOrMs === 'number' ? isoOrMs : new Date(isoOrMs).getTime()
  if (Number.isNaN(ms)) return false
  const now = new Date()
  const d = new Date(ms)
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  if (sameDay) return true
  const diff = now.getTime() - ms
  return diff >= 0 && diff < 12 * 3600 * 1000
}

function findMatchingSession(sessions, incomingMs, usedIds) {
  let exactMatch = null
  let closestMatch = null
  let closestDiff = 1001
  for (let i = 0; i < sessions.length; i++) {
    const candidate = sessions[i]
    if (!candidate || usedIds.has(candidate.id)) continue
    const diff = Math.abs(new Date(candidate.date).getTime() - incomingMs)
    if (diff === 0) {
      exactMatch = candidate
      break
    }
    if (diff < closestDiff) {
      closestDiff = diff
      closestMatch = candidate
    }
  }
  return exactMatch || closestMatch
}

function mergeUniquePositiveIds(existingIds, incomingIds) {
  const merged = []
  const seen = new Set()
  const appendList = list => {
    if (!Array.isArray(list)) return
    for (let i = 0; i < list.length; i++) {
      const id = list[i]
      if (Number.isInteger(id) && id > 0 && !seen.has(id)) {
        seen.add(id)
        merged.push(id)
      }
    }
  }
  appendList(existingIds)
  appendList(incomingIds)
  return merged
}

function createDefaultExercises(nowIso) {
  return [
    {
      id: 1,
      name: '杠铃卧推',
      tags: ['胸部', '力量'],
      recordType: RECORD_TYPES.WEIGHT_REPS,
      weightType: 'normal',
      restSeconds: 90,
      workingWeight: 60,
      workingReps: 10,
      workingSets: 4,
      createdAt: nowIso,
    },
    {
      id: 2,
      name: '杠铃深蹲',
      tags: ['腿部', '力量'],
      recordType: RECORD_TYPES.WEIGHT_REPS,
      weightType: 'normal',
      restSeconds: 120,
      workingWeight: 80,
      workingReps: 8,
      workingSets: 4,
      createdAt: nowIso,
    },
    {
      id: 3,
      name: '传统硬拉',
      tags: ['背部', '腿部', '力量'],
      recordType: RECORD_TYPES.WEIGHT_REPS,
      weightType: 'normal',
      restSeconds: 120,
      workingWeight: 100,
      workingReps: 5,
      workingSets: 3,
      createdAt: nowIso,
    },
    {
      id: 4,
      name: '引体向上',
      tags: ['背部'],
      recordType: RECORD_TYPES.REPS_ONLY,
      weightType: 'normal',
      restSeconds: 90,
      workingReps: 8,
      workingSets: 4,
      createdAt: nowIso,
    },
    {
      id: 5,
      name: '哑铃肩推',
      tags: ['肩部'],
      recordType: RECORD_TYPES.WEIGHT_REPS,
      weightType: 'normal',
      restSeconds: 90,
      workingWeight: 20,
      workingReps: 10,
      workingSets: 4,
      createdAt: nowIso,
    },
    {
      id: 6,
      name: '平板支撑',
      tags: ['核心'],
      recordType: RECORD_TYPES.DURATION,
      weightType: 'normal',
      restSeconds: 60,
      workingReps: 60,
      workingSets: 3,
      createdAt: nowIso,
    },
    {
      id: 7,
      name: '跑步机',
      tags: ['有氧'],
      recordType: RECORD_TYPES.CARDIO,
      weightType: 'normal',
      restSeconds: 60,
      workingWeight: 3,
      workingReps: 20,
      workingSets: 1,
      createdAt: nowIso,
    },
  ]
}

function createEmptyDb() {
  return {
    version: DATA_VERSION,
    nextIds: {
      exercise: 1,
      customTag: 1,
      template: 1,
      session: 1,
      set: 1,
    },
    exercises: /** @type {any[]} */ ([]),
    customExerciseTags: /** @type {any[]} */ ([]),
    workoutTemplates: /** @type {any[]} */ ([]),
    workoutSessions: /** @type {any[]} */ ([]),
    workoutSets: /** @type {any[]} */ ([]),
  }
}

function safeIso(value) {
  if (typeof value === 'string' && !Number.isNaN(new Date(value).getTime())) {
    return new Date(value).toISOString()
  }
  if (typeof value === 'number' && !Number.isNaN(new Date(value).getTime())) {
    return new Date(value).toISOString()
  }
  return new Date().toISOString()
}

function recomputeNextIds(db) {
  const maxId = list => {
    let max = 0
    for (let i = 0; i < list.length; i++) {
      const id = Number(list[i] && list[i].id) || 0
      if (id > max) max = id
    }
    return max + 1
  }
  db.nextIds = {
    exercise: maxId(db.exercises),
    customTag: maxId(db.customExerciseTags),
    template: maxId(db.workoutTemplates),
    session: maxId(db.workoutSessions),
    set: maxId(db.workoutSets),
  }
}

function normalizeDbShape(raw) {
  const base = createEmptyDb()
  if (!raw || typeof raw !== 'object') return base
  base.exercises = Array.isArray(raw.exercises) ? raw.exercises : []
  base.customExerciseTags = Array.isArray(raw.customExerciseTags) ? raw.customExerciseTags : []
  base.workoutTemplates = Array.isArray(raw.workoutTemplates) ? raw.workoutTemplates : []
  base.workoutSessions = Array.isArray(raw.workoutSessions) ? raw.workoutSessions : []
  base.workoutSets = Array.isArray(raw.workoutSets) ? raw.workoutSets : []
  recomputeNextIds(base)
  return base
}

function storageGetRaw(key) {
  return new Promise(resolve => {
    let settled = false
    const finish = val => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(val)
    }
    const timer = setTimeout(() => {
      finish('')
    }, IO_TIMEOUT_MS)
    try {
      storage.get({
        key,
        default: '',
        success(data) {
          if (data && typeof data === 'object' && 'data' in data) {
            finish(String(data.data || ''))
          } else if (data && typeof data === 'object' && 'value' in data) {
            finish(String(data.value || ''))
          } else {
            finish(typeof data === 'string' ? data : '')
          }
        },
        fail() {
          finish('')
        },
      })
    } catch (_) {
      finish('')
    }
  })
}

function storageSetRaw(key, value) {
  return new Promise((resolve, reject) => {
    let settled = false
    const finishOk = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(undefined)
    }
    const finishErr = err => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(err)
    }
    const timer = setTimeout(() => {
      finishErr(new Error('storage.set timeout'))
    }, IO_TIMEOUT_MS)
    try {
      storage.set({
        key,
        value: value == null ? '' : String(value),
        success() {
          finishOk()
        },
        fail(data, code) {
          finishErr(new Error('storage.set failed: ' + code + ' ' + JSON.stringify(data)))
        },
      })
    } catch (e) {
      finishErr(e)
    }
  })
}

function readDbText() {
  return new Promise(resolve => {
    let settled = false
    const fallbackToStorage = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      storageGetRaw(DB_STORAGE_FALLBACK_KEY).then(resolve)
    }
    const timer = setTimeout(() => {
      fallbackToStorage()
    }, IO_TIMEOUT_MS)
    try {
      file.readText({
        uri: DB_FILE_URI,
        encoding: 'utf-8',
        success(data) {
          if (settled) return
          const text = data && typeof data.text === 'string' ? data.text : ''
          if (text) {
            settled = true
            clearTimeout(timer)
            resolve(text)
          } else {
            fallbackToStorage()
          }
        },
        fail() {
          fallbackToStorage()
        },
      })
    } catch (_) {
      fallbackToStorage()
    }
  })
}

function writeDbText(text) {
  return new Promise(resolve => {
    let settled = false
    const fallbackToStorage = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      storageSetRaw(DB_STORAGE_FALLBACK_KEY, text).then(
        () => resolve(undefined),
        () => resolve(undefined),
      )
    }
    const timer = setTimeout(() => {
      fallbackToStorage()
    }, IO_TIMEOUT_MS)
    try {
      file.writeText({
        uri: DB_FILE_URI,
        text,
        encoding: 'utf-8',
        success() {
          if (settled) return
          settled = true
          clearTimeout(timer)
          storageSetRaw(DB_STORAGE_FALLBACK_KEY, text).catch(() => {})
          resolve(undefined)
        },
        fail() {
          fallbackToStorage()
        },
      })
    } catch (_) {
      fallbackToStorage()
    }
  })
}

function persistDb() {
  const snapshot = publishSharedSnapshot(JSON.stringify(dbCache || createEmptyDb()))
  const nextWrite = writeChain.then(
    () => writeDbText(snapshot),
    () => writeDbText(snapshot),
  )
  writeChain = nextWrite.catch(() => {})
  return nextWrite
}

export function getPreference(key) {
  return storageGetRaw(key)
}

export function setPreference(key, value) {
  return storageSetRaw(key, value)
}

export async function initDefaultData() {
  if (syncFromSharedIfNewer() && dbCache) return dbCache
  if (dbCache) return dbCache
  if (initPromise) return initPromise

  initPromise = (async () => {
    if (syncFromSharedIfNewer() && dbCache) return dbCache

    const [rawText, seeded] = await Promise.all([
      readDbText(),
      storageGetRaw(DB_SEEDED_KEY),
    ])

    if (syncFromSharedIfNewer() && dbCache) return dbCache

    let loaded = null
    if (rawText) {
      try {
        loaded = normalizeDbShape(JSON.parse(rawText))
      } catch (_) {
        loaded = null
      }
    }

    if (!loaded) {
      loaded = createEmptyDb()
    }

    if (loaded.exercises.length === 0 && !seeded) {
      loaded.exercises = createDefaultExercises(new Date().toISOString())
      recomputeNextIds(loaded)
      dbCache = loaded
      await persistDb()
      await storageSetRaw(DB_SEEDED_KEY, '1').catch(() => {})
    } else {
      dbCache = loaded
      publishSharedSnapshot(JSON.stringify(loaded))
    }

    return dbCache
  })()

  try {
    return await initPromise
  } finally {
    initPromise = null
  }
}

async function ensureDb() {
  syncFromSharedIfNewer()
  if (!dbCache) {
    await initDefaultData()
  }
  return dbCache
}

export async function reloadDb() {
  if (syncFromSharedIfNewer() && dbCache) {
    return dbCache
  }
  if (!dbCache) {
    return initDefaultData()
  }
  await writeChain.catch(() => {})
  if (syncFromSharedIfNewer() && dbCache) {
    return dbCache
  }
  const rawText = await readDbText()
  if (rawText) {
    try {
      const parsed = normalizeDbShape(JSON.parse(rawText))
      const nextSerialized = JSON.stringify(parsed)
      const currentSerialized = JSON.stringify(dbCache)
      if (nextSerialized !== currentSerialized) {
        dbCache = parsed
        publishSharedSnapshot(nextSerialized)
      }
    } catch (_) {
      // keep existing dbCache if disk text is invalid
    }
  }
  return dbCache
}

export async function getExercises() {
  const db = await ensureDb()
  return db.exercises.slice()
}

export async function getExerciseCount() {
  const db = await ensureDb()
  return db.exercises.length
}

export async function getExerciseById(id) {
  const db = await ensureDb()
  for (let i = 0; i < db.exercises.length; i++) {
    if (db.exercises[i].id === id) return db.exercises[i]
  }
  return null
}

function removeExerciseRecords(db, exerciseId) {
  db.exercises = db.exercises.filter(e => e.id !== exerciseId)
  db.workoutSets = db.workoutSets.filter(s => s.exerciseId !== exerciseId)

  const nextTemplates = []
  for (let i = 0; i < db.workoutTemplates.length; i++) {
    const tpl = db.workoutTemplates[i]
    if (!tpl) continue
    if (!Array.isArray(tpl.exerciseIds)) {
      nextTemplates.push(tpl)
      continue
    }
    const filteredIds = tpl.exerciseIds.filter(id => id !== exerciseId)
    if (filteredIds.length > 0) {
      tpl.exerciseIds = filteredIds
      nextTemplates.push(tpl)
    }
  }
  db.workoutTemplates = nextTemplates

  for (let i = 0; i < db.workoutSessions.length; i++) {
    const s = db.workoutSessions[i]
    if (s && Array.isArray(s.plannedExerciseIds)) {
      s.plannedExerciseIds = s.plannedExerciseIds.filter(id => id !== exerciseId)
    }
  }
}

export async function deleteExercise(exerciseId) {
  const db = await ensureDb()
  let exists = false
  for (let i = 0; i < db.exercises.length; i++) {
    if (db.exercises[i].id === exerciseId) {
      exists = true
      break
    }
  }
  if (!exists) return false
  removeExerciseRecords(db, exerciseId)
  recomputeNextIds(db)
  await persistDb()
  await storageSetRaw(DB_SEEDED_KEY, '1').catch(() => {})
  return true
}

export async function getCustomTags() {
  const db = await ensureDb()
  return db.customExerciseTags.slice()
}

export async function getTemplates() {
  const db = await ensureDb()
  return db.workoutTemplates.slice()
}

export async function getSessions() {
  const db = await ensureDb()
  return db.workoutSessions.slice()
}

export async function getSessionById(sessionId) {
  const db = await ensureDb()
  for (let i = 0; i < db.workoutSessions.length; i++) {
    if (db.workoutSessions[i].id === sessionId) return db.workoutSessions[i]
  }
  return null
}

export async function getRecentSessions(limit) {
  const db = await ensureDb()
  const sorted = db.workoutSessions.slice().sort((a, b) => {
    return new Date(b.date).getTime() - new Date(a.date).getTime()
  })
  return typeof limit === 'number' && limit > 0 ? sorted.slice(0, limit) : sorted
}

export async function getTodayCompletedCount() {
  const db = await ensureDb()
  const now = new Date()
  let count = 0
  for (let i = 0; i < db.workoutSessions.length; i++) {
    const s = db.workoutSessions[i]
    if (!s.completed) continue
    const d = new Date(s.date)
    if (
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate()
    ) {
      count++
    }
  }
  return count
}

export async function getTodaySession() {
  const db = await ensureDb()
  for (let i = db.workoutSessions.length - 1; i >= 0; i--) {
    const s = db.workoutSessions[i]
    if (!s.completed && isTodayOrRecentTimestamp(s.date)) {
      return s
    }
  }
  return null
}

export async function createSession(plannedExerciseIds) {
  const db = await ensureDb()
  const active = await getTodaySession()
  if (active) {
    if (Array.isArray(plannedExerciseIds) && plannedExerciseIds.length > 0) {
      const hasSets = db.workoutSets.some(st => st.sessionId === active.id)
      if (!hasSets) {
        active.plannedExerciseIds = mergeUniquePositiveIds([], plannedExerciseIds)
        active.date = new Date().toISOString()
        await persistDb()
      } else {
        const mergedPlanned = mergeUniquePositiveIds(active.plannedExerciseIds, plannedExerciseIds)
        const currentLen = Array.isArray(active.plannedExerciseIds) ? active.plannedExerciseIds.length : 0
        if (mergedPlanned.length > currentLen) {
          active.plannedExerciseIds = mergedPlanned
          await persistDb()
        }
      }
    }
    return active.id
  }
  const id = db.nextIds.session++
  const cleanPlanned = mergeUniquePositiveIds([], plannedExerciseIds)
  const session = {
    id,
    date: new Date().toISOString(),
    completed: false,
    ...(cleanPlanned.length > 0 ? { plannedExerciseIds: cleanPlanned } : {}),
  }
  db.workoutSessions.push(session)
  await persistDb()
  return id
}

export async function finishSession(sessionId, durationSeconds) {
  const db = await ensureDb()
  for (let i = 0; i < db.workoutSessions.length; i++) {
    if (db.workoutSessions[i].id === sessionId) {
      db.workoutSessions[i].completed = true
      if (typeof durationSeconds === 'number' && durationSeconds >= 0) {
        db.workoutSessions[i].durationSeconds = Math.round(durationSeconds)
      }
      await persistDb()
      return
    }
  }
}

export async function discardSession(sessionId) {
  const db = await ensureDb()
  db.workoutSessions = db.workoutSessions.filter(s => s.id !== sessionId)
  db.workoutSets = db.workoutSets.filter(s => s.sessionId !== sessionId)
  await persistDb()
}

export async function getWorkoutSets() {
  const db = await ensureDb()
  return db.workoutSets.slice()
}

export async function getSessionSets(sessionId) {
  const db = await ensureDb()
  return db.workoutSets.filter(s => s.sessionId === sessionId)
}

export async function getPreviousExerciseSets(exerciseId, excludeSessionId) {
  const db = await ensureDb()
  const completedIds = new Set()
  const sessionsDesc = db.workoutSessions
    .filter(s => s.completed && s.id !== excludeSessionId)
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())

  for (let i = 0; i < sessionsDesc.length; i++) {
    const sid = sessionsDesc[i].id
    const sets = db.workoutSets.filter(s => s.sessionId === sid && s.exerciseId === exerciseId)
    if (sets.length > 0) return sets
    completedIds.add(sid)
  }
  return []
}

function maybeUpdateExercisePr(exercise, weight, reps, setTag) {
  if (!exercise || setTag === 'warmup') return
  const recordType = getRecordType(exercise)
  const weightType = exercise.weightType === 'assisted' ? 'assisted' : 'normal'
  let isPr = false

  if (recordType === RECORD_TYPES.REPS_ONLY || recordType === RECORD_TYPES.DURATION) {
    isPr = reps > 0 && (exercise.maxReps == null || reps > exercise.maxReps)
  } else if (recordType === RECORD_TYPES.CARDIO) {
    isPr =
      (weight > 0 && (exercise.maxWeight == null || weight > exercise.maxWeight)) ||
      (reps > 0 && (exercise.maxReps == null || reps > exercise.maxReps))
  } else {
    if (weightType === 'assisted') {
      isPr =
        exercise.maxWeight == null ||
        weight < exercise.maxWeight ||
        (weight === exercise.maxWeight && reps > (exercise.maxReps || 0))
    } else {
      isPr =
        exercise.maxWeight == null ||
        weight > exercise.maxWeight ||
        (weight === exercise.maxWeight && reps > (exercise.maxReps || 0))
    }
  }

  if (isPr) {
    exercise.maxWeight = weight
    exercise.maxReps = reps
  }
}

export async function addWorkoutSet(sessionId, exerciseId, weight, reps, setTag) {
  const db = await ensureDb()
  let maxSetNumber = 0
  for (let i = 0; i < db.workoutSets.length; i++) {
    const s = db.workoutSets[i]
    if (s.sessionId === sessionId && s.exerciseId === exerciseId && s.setNumber > maxSetNumber) {
      maxSetNumber = s.setNumber
    }
  }
  const nextSet = {
    id: db.nextIds.set++,
    sessionId,
    exerciseId,
    setNumber: maxSetNumber + 1,
    weight: Number(weight) || 0,
    reps: Number(reps) || 0,
    completed: true,
    ...(setTag && setTag !== 'normal' ? { setTag } : {}),
  }
  db.workoutSets.push(nextSet)

  const exercise = await getExerciseById(exerciseId)
  maybeUpdateExercisePr(exercise, nextSet.weight, nextSet.reps, setTag || 'normal')

  await persistDb()
  return nextSet
}

export async function deleteLastExerciseSet(sessionId, exerciseId) {
  const db = await ensureDb()
  let targetIndex = -1
  let maxNum = -1
  for (let i = 0; i < db.workoutSets.length; i++) {
    const s = db.workoutSets[i]
    if (s.sessionId === sessionId && s.exerciseId === exerciseId && s.setNumber >= maxNum) {
      maxNum = s.setNumber
      targetIndex = i
    }
  }
  if (targetIndex === -1) return null
  const removed = db.workoutSets.splice(targetIndex, 1)[0]
  await persistDb()
  return removed
}

export async function exportAllData() {
  const db = await reloadDb()
  return {
    version: DATA_VERSION,
    exportedAt: new Date().toISOString(),
    exercises: db.exercises.map(e => ({
      ...e,
      tags: normalizeTags(e.tags),
      recordType: getRecordType(e),
      createdAt: safeIso(e.createdAt),
    })),
    customExerciseTags: db.customExerciseTags.map(t => ({
      ...t,
      createdAt: safeIso(t.createdAt),
    })),
    workoutTemplates: db.workoutTemplates.map(t => ({
      ...t,
      createdAt: safeIso(t.createdAt),
    })),
    workoutSessions: db.workoutSessions.map(s => ({
      ...s,
      date: safeIso(s.date),
    })),
    workoutSets: db.workoutSets.map(s => ({ ...s })),
  }
}

function isIncomingBetterPr(matched, incoming, recordType, weightType) {
  if (recordType === RECORD_TYPES.REPS_ONLY || recordType === RECORD_TYPES.DURATION) {
    return incoming.maxReps != null && (matched.maxReps == null || incoming.maxReps > matched.maxReps)
  }
  if (incoming.maxWeight != null) {
    if (matched.maxWeight == null) return true
    if (weightType === 'assisted') return incoming.maxWeight < matched.maxWeight
    if (incoming.maxWeight > matched.maxWeight) return true
    if (incoming.maxWeight === matched.maxWeight && incoming.maxReps != null) {
      return matched.maxReps == null || incoming.maxReps > matched.maxReps
    }
    return false
  }
  return (
    recordType === RECORD_TYPES.CARDIO &&
    incoming.maxReps != null &&
    (matched.maxReps == null || incoming.maxReps > matched.maxReps)
  )
}

export async function importSyncData(payload) {
  if (
    !payload ||
    typeof payload !== 'object' ||
    !Array.isArray(payload.exercises) ||
    !Array.isArray(payload.workoutSessions) ||
    !Array.isArray(payload.workoutSets)
  ) {
    throw new Error('无效的同步数据格式')
  }

  const db = await ensureDb()
  let exerciseAdded = 0
  let sessionAdded = 0
  let setAdded = 0

  // 训练项目、自定义标签与训练模板完全以手机端为主库（镜像同步）；训练记录与组数双向增量合并
  if (Array.isArray(payload.customExerciseTags)) {
    const nextTags = []
    const seenTagNames = new Set()
    for (let i = 0; i < payload.customExerciseTags.length; i++) {
      const tag = payload.customExerciseTags[i]
      const cleanTag = tag && typeof tag.name === 'string' ? tag.name.trim() : ''
      if (!cleanTag || seenTagNames.has(cleanTag.toLowerCase())) continue
      seenTagNames.add(cleanTag.toLowerCase())
      nextTags.push({
        id: db.nextIds.customTag++,
        name: cleanTag,
        color: tag.color || '#4ade80',
        createdAt: safeIso(tag.createdAt),
      })
    }
    db.customExerciseTags = nextTags
  }

  const exerciseByName = new Map()
  for (let i = 0; i < db.exercises.length; i++) {
    exerciseByName.set(db.exercises[i].name.trim().toLowerCase(), db.exercises[i])
  }
  const exerciseIdMap = {}
  const keptLocalExerciseIds = new Set()

  for (let i = 0; i < payload.exercises.length; i++) {
    const e = payload.exercises[i]
    const cleanName = e && typeof e.name === 'string' ? e.name.trim() : ''
    if (!cleanName) continue
    const key = cleanName.toLowerCase()
    const matched = exerciseByName.get(key)

    if (matched) {
      keptLocalExerciseIds.add(matched.id)
      if (e.id != null) exerciseIdMap[e.id] = matched.id
      const resolvedRecordType = e.recordType || RECORD_TYPES.WEIGHT_REPS
      const resolvedWeightType = e.weightType === 'assisted' ? 'assisted' : 'normal'
      const betterPr = isIncomingBetterPr(matched, e, resolvedRecordType, resolvedWeightType)

      matched.name = cleanName
      matched.tags = normalizeTags(e.tags)
      matched.recordType = resolvedRecordType
      matched.weightType = resolvedWeightType
      matched.restSeconds = e.restSeconds
      if (betterPr) {
        matched.maxWeight = e.maxWeight
        matched.maxReps = e.maxReps
        matched.maxSets = e.maxSets
      }
      matched.workingWeight = e.workingWeight
      matched.workingReps = e.workingReps
      matched.workingSets = e.workingSets
    } else {
      const newId = db.nextIds.exercise++
      const item = {
        id: newId,
        name: cleanName,
        tags: normalizeTags(e.tags),
        recordType: e.recordType || RECORD_TYPES.WEIGHT_REPS,
        weightType: e.weightType === 'assisted' ? 'assisted' : 'normal',
        restSeconds: e.restSeconds,
        maxWeight: e.maxWeight,
        maxReps: e.maxReps,
        maxSets: e.maxSets,
        workingWeight: e.workingWeight,
        workingReps: e.workingReps,
        workingSets: e.workingSets,
        createdAt: safeIso(e.createdAt),
      }
      db.exercises.push(item)
      keptLocalExerciseIds.add(newId)
      if (e.id != null) exerciseIdMap[e.id] = newId
      exerciseByName.set(key, item)
      exerciseAdded++
    }
  }

  const staleLocalExerciseIds = []
  for (let i = 0; i < db.exercises.length; i++) {
    if (!keptLocalExerciseIds.has(db.exercises[i].id)) {
      staleLocalExerciseIds.push(db.exercises[i].id)
    }
  }
  for (let i = 0; i < staleLocalExerciseIds.length; i++) {
    removeExerciseRecords(db, staleLocalExerciseIds[i])
  }

  if (Array.isArray(payload.workoutTemplates)) {
    const nextTemplates = []
    const seenTplNames = new Set()
    for (let i = 0; i < payload.workoutTemplates.length; i++) {
      const tpl = payload.workoutTemplates[i]
      const cleanTpl = tpl && typeof tpl.name === 'string' ? tpl.name.trim() : ''
      if (!cleanTpl || seenTplNames.has(cleanTpl.toLowerCase())) continue
      const rawIds = Array.isArray(tpl.exerciseIds) ? tpl.exerciseIds : []
      const mappedIds = []
      const seenId = new Set()
      for (let j = 0; j < rawIds.length; j++) {
        const mapped = exerciseIdMap[rawIds[j]]
        if (mapped != null && keptLocalExerciseIds.has(mapped) && !seenId.has(mapped)) {
          seenId.add(mapped)
          mappedIds.push(mapped)
        }
      }
      if (mappedIds.length > 0) {
        nextTemplates.push({
          id: db.nextIds.template++,
          name: cleanTpl,
          exerciseIds: mappedIds,
          createdAt: safeIso(tpl.createdAt),
        })
        seenTplNames.add(cleanTpl.toLowerCase())
      }
    }
    db.workoutTemplates = nextTemplates
  }

  const rawSetSessionIds = new Set()
  const validSetSessionIds = new Set()
  for (let i = 0; i < payload.workoutSets.length; i++) {
    const set = payload.workoutSets[i]
    if (!set || set.sessionId == null) continue
    rawSetSessionIds.add(set.sessionId)
    const mappedExId = exerciseIdMap[set.exerciseId]
    if (mappedExId != null && keptLocalExerciseIds.has(mappedExId)) {
      validSetSessionIds.add(set.sessionId)
    }
  }

  const sessionIdMap = {}
  const matchedExistingSessionIds = new Set()
  for (let i = 0; i < payload.workoutSessions.length; i++) {
    const s = payload.workoutSessions[i]
    if (!s) continue
    const isoDate = safeIso(s.date)
    const incomingMs = new Date(isoDate).getTime()
    const matchedSession = findMatchingSession(
      db.workoutSessions,
      incomingMs,
      matchedExistingSessionIds,
    )
    const mappedPlanned = Array.isArray(s.plannedExerciseIds)
      ? mergeUniquePositiveIds(
          [],
          s.plannedExerciseIds
            .map(id => exerciseIdMap[id])
            .filter(id => id != null && keptLocalExerciseIds.has(id)),
        )
      : undefined

    if (matchedSession) {
      matchedExistingSessionIds.add(matchedSession.id)
      if (s.id != null) sessionIdMap[s.id] = matchedSession.id
      matchedSession.completed = matchedSession.completed || Boolean(s.completed)
      if (!matchedSession.note && s.note) matchedSession.note = s.note
      if (
        typeof s.durationSeconds === 'number' &&
        s.durationSeconds >= 0 &&
        (matchedSession.durationSeconds == null || s.durationSeconds > matchedSession.durationSeconds)
      ) {
        matchedSession.durationSeconds = Math.round(s.durationSeconds)
      }
      if (mappedPlanned && mappedPlanned.length > 0) {
        const mergedPlanned = mergeUniquePositiveIds(matchedSession.plannedExerciseIds, mappedPlanned)
        if (mergedPlanned.length > 0) {
          matchedSession.plannedExerciseIds = mergedPlanned
        }
      }
    } else {
      if (s.id != null && rawSetSessionIds.has(s.id) && !validSetSessionIds.has(s.id)) {
        continue
      }
      const newId = db.nextIds.session++
      matchedExistingSessionIds.add(newId)
      db.workoutSessions.push({
        id: newId,
        date: isoDate,
        completed: Boolean(s.completed),
        ...(s.note ? { note: s.note } : {}),
        ...(typeof s.durationSeconds === 'number' && s.durationSeconds >= 0
          ? { durationSeconds: Math.round(s.durationSeconds) }
          : {}),
        ...(mappedPlanned && mappedPlanned.length > 0 ? { plannedExerciseIds: mappedPlanned } : {}),
      })
      if (s.id != null) sessionIdMap[s.id] = newId
      sessionAdded++
    }
  }

  const exerciseByIdMap = new Map()
  for (let i = 0; i < db.exercises.length; i++) {
    exerciseByIdMap.set(db.exercises[i].id, db.exercises[i])
  }

  const existingSetByKey = new Map()
  for (let i = 0; i < db.workoutSets.length; i++) {
    const existingSet = db.workoutSets[i]
    const k = existingSet.sessionId + '_' + existingSet.exerciseId + '_' + existingSet.setNumber
    if (!existingSetByKey.has(k)) {
      existingSetByKey.set(k, existingSet)
    }
  }

  for (let i = 0; i < payload.workoutSets.length; i++) {
    const set = payload.workoutSets[i]
    if (!set) continue
    const mappedSessionId = sessionIdMap[set.sessionId] || set.sessionId
    const mappedExerciseId = exerciseIdMap[set.exerciseId]
    if (mappedExerciseId == null || !exerciseByIdMap.has(mappedExerciseId)) continue
    const setNumber = Number(set.setNumber) || 1
    const key = mappedSessionId + '_' + mappedExerciseId + '_' + setNumber
    const incomingWeight = Number(set.weight) || 0
    const incomingReps = Number(set.reps) || 0
    const incomingCompleted = Boolean(set.completed)
    const existingSet = existingSetByKey.get(key)

    if (!existingSet) {
      const inserted = {
        id: db.nextIds.set++,
        sessionId: mappedSessionId,
        exerciseId: mappedExerciseId,
        setNumber,
        weight: incomingWeight,
        reps: incomingReps,
        completed: incomingCompleted,
        ...(set.setTag ? { setTag: set.setTag } : {}),
      }
      db.workoutSets.push(inserted)
      existingSetByKey.set(key, inserted)
      setAdded++
      if (incomingCompleted) {
        maybeUpdateExercisePr(
          exerciseByIdMap.get(mappedExerciseId),
          incomingWeight,
          incomingReps,
          set.setTag || 'normal',
        )
      }
    } else {
      const upgradedCompletion = !existingSet.completed && incomingCompleted
      const filledEmpty =
        existingSet.completed === incomingCompleted &&
        (Number(existingSet.weight) || 0) === 0 &&
        (Number(existingSet.reps) || 0) === 0 &&
        (incomingWeight > 0 || incomingReps > 0)
      if (upgradedCompletion || filledEmpty) {
        existingSet.weight = incomingWeight
        existingSet.reps = incomingReps
        existingSet.completed = incomingCompleted
        if (set.setTag) {
          existingSet.setTag = set.setTag
        } else if ('setTag' in existingSet) {
          delete existingSet.setTag
        }
        setAdded++
        if (incomingCompleted) {
          maybeUpdateExercisePr(
            exerciseByIdMap.get(mappedExerciseId),
            incomingWeight,
            incomingReps,
            set.setTag || 'normal',
          )
        }
      }
    }
  }

  recomputeNextIds(db)
  await persistDb()
  await storageSetRaw(DB_SEEDED_KEY, '1').catch(() => {})

  return {
    exercises: exerciseAdded,
    sessions: sessionAdded,
    sets: setAdded,
  }
}
