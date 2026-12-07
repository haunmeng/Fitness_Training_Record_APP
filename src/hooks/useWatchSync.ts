/**
 * 手表同步 Hook
 * 通过 BlueXlink（vivo 智能终端设备 SDK）与手表端进行双向数据同步
 *
 * 与手表端 src/helper/xlink-sync.js 的同步协议保持一致。
 *
 * ⚠️ 前置依赖：
 *   手机端需集成 vivo 智能终端设备 SDK（device-rpc.aar）
 *   在 SDK 就绪前，使用 mockBridge 进行开发测试。
 */

import { useState, useCallback, useRef, useEffect } from 'react'
import { db } from '../db/database'
import {
  type SyncMessage,
  type SyncPayload,
  type SyncResult,
  type BidirectionalResult,
  type SyncStatus,
  type SyncStatusDetail,
  type WatchSyncDiagnostics,
  type StatusChangeCallback,
  MSG_TYPE,
  SYNC_STATUS,
  createMessage,
  validateMessage,
  validatePayload,
} from '../services/xlink-protocol'
import { blueXlinkBridge } from '../services/bluexlink-bridge'
import { getRecordType, normalizeExerciseTags, type RecordType, type WeightType } from '../types'

// ===================== 导出数据 =====================

function safeToIso(value: unknown): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString()
  const parsed = typeof value === 'string' || typeof value === 'number' ? new Date(value) : null
  return parsed && !Number.isNaN(parsed.getTime()) ? parsed.toISOString() : new Date().toISOString()
}

function safeToDate(value: unknown): Date {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value
  const parsed = typeof value === 'string' || typeof value === 'number' ? new Date(value) : null
  return parsed && !Number.isNaN(parsed.getTime()) ? parsed : new Date()
}

async function exportData(): Promise<SyncPayload> {
  const [exercises, customTags, workoutTemplates, workoutSessions, workoutSets] = await Promise.all([
    db.exercises.toArray(),
    db.customExerciseTags.toArray(),
    db.workoutTemplates.toArray(),
    db.workoutSessions.toArray(),
    db.workoutSets.toArray(),
  ])

  return {
    version: 2,
    exportedAt: new Date().toISOString(),
    exercises: exercises.map(e => ({
      ...e,
      tags: normalizeExerciseTags(e.tags),
      recordType: getRecordType(e),
      createdAt: safeToIso(e.createdAt),
    })),
    customExerciseTags: customTags.map(tag => ({
      ...tag,
      createdAt: safeToIso(tag.createdAt),
    })),
    workoutTemplates: workoutTemplates.map(tpl => ({
      ...tpl,
      createdAt: safeToIso(tpl.createdAt),
    })),
    workoutSessions: workoutSessions.map(s => ({
      ...s,
      date: safeToIso(s.date),
    })),
    workoutSets: workoutSets.map(s => ({ ...s })),
  }
}

function isIncomingBetterPr(
  matched: { maxWeight?: number; maxReps?: number },
  incoming: { maxWeight?: number; maxReps?: number },
  recordType: RecordType,
  weightType: WeightType,
): boolean {
  if (recordType === 'reps_only' || recordType === 'duration') {
    return (
      incoming.maxReps != null &&
      (matched.maxReps == null || incoming.maxReps > matched.maxReps)
    )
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
    recordType === 'cardio' &&
    incoming.maxReps != null &&
    (matched.maxReps == null || incoming.maxReps > matched.maxReps)
  )
}

// ===================== 导入数据（合并而非覆盖） =====================

async function importData(payload: SyncPayload): Promise<{ exercises: number; sessions: number; sets: number }> {
  if (!validatePayload(payload)) {
    throw new Error('无效的同步数据格式')
  }

  // 训练项目、标签、模板只从手机端流向手表端；手表向手机端只匹配已有项目并同步训练记录
  const [existingExercises, existingSessions, existingSets] = await Promise.all([
    db.exercises.toArray(),
    db.workoutSessions.toArray(),
    db.workoutSets.toArray(),
  ])

  const exerciseCount = 0
  let sessionCount = 0
  let setCount = 0

  await db.transaction(
    'rw',
    [db.exercises, db.workoutSessions, db.workoutSets],
    async () => {
      const exerciseByName = new Map(
        existingExercises.map(e => [e.name.trim().toLowerCase(), e]),
      )
      const exerciseIdMap: Record<number, number> = {}
      const unmatchedIncomingExerciseIds = new Set<number>()

      for (const e of payload.exercises) {
        const cleanName = typeof e?.name === 'string' ? e.name.trim() : ''
        if (!cleanName) {
          if (e?.id != null) unmatchedIncomingExerciseIds.add(e.id)
          continue
        }
        const nameKey = cleanName.toLowerCase()
        const matched = exerciseByName.get(nameKey)

        if (matched && matched.id != null) {
          if (e.id != null) exerciseIdMap[e.id] = matched.id
          const resolvedRecordType: RecordType = matched.recordType ?? 'weight_reps'
          const resolvedWeightType: WeightType = matched.weightType === 'assisted' ? 'assisted' : 'normal'
          if (isIncomingBetterPr(matched, e, resolvedRecordType, resolvedWeightType)) {
            await db.exercises.update(matched.id, {
              maxWeight: e.maxWeight,
              maxReps: e.maxReps,
              maxSets: e.maxSets,
            })
            matched.maxWeight = e.maxWeight
            matched.maxReps = e.maxReps
            matched.maxSets = e.maxSets
          }
        } else if (e?.id != null) {
          unmatchedIncomingExerciseIds.add(e.id)
        }
      }

      const matchedExistingSessionIds = new Set<number>()
      const findMatchingSession = (incomingMs: number) => {
        let closestMatch: (typeof existingSessions)[number] | undefined
        let closestDiff = 1001
        for (const item of existingSessions) {
          if (item.id == null || matchedExistingSessionIds.has(item.id)) continue
          const diff = Math.abs(new Date(item.date).getTime() - incomingMs)
          if (diff === 0) return item
          if (diff < closestDiff) {
            closestDiff = diff
            closestMatch = item
          }
        }
        return closestMatch
      }

      const mergePositiveIds = (existingIds?: number[], incomingIds?: number[]) => {
        const merged: number[] = []
        const seen = new Set<number>()
        for (const id of existingIds ?? []) {
          if (Number.isInteger(id) && id > 0 && !seen.has(id)) {
            seen.add(id)
            merged.push(id)
          }
        }
        for (const id of incomingIds ?? []) {
          if (Number.isInteger(id) && id > 0 && !seen.has(id)) {
            seen.add(id)
            merged.push(id)
          }
        }
        return merged
      }

      const validExerciseIds = new Set<number>()
      for (const ex of exerciseByName.values()) {
        if (ex.id != null) validExerciseIds.add(ex.id)
      }

      const rawSetSessionIds = new Set<number>()
      const validSetSessionIds = new Set<number>()
      for (const set of payload.workoutSets) {
        if (!set || set.sessionId == null) continue
        rawSetSessionIds.add(set.sessionId)
        if (unmatchedIncomingExerciseIds.has(set.exerciseId)) continue
        const mappedExId = exerciseIdMap[set.exerciseId]
        if (mappedExId != null && validExerciseIds.has(mappedExId)) {
          validSetSessionIds.add(set.sessionId)
        }
      }

      const sessionIdMap: Record<number, number> = {}
      for (const s of payload.workoutSessions) {
        if (!s) continue
        const safeDate = safeToDate(s.date)
        const incomingMs = safeDate.getTime()
        const matchedSession = findMatchingSession(incomingMs)
        const mappedPlannedIds = Array.isArray(s.plannedExerciseIds)
          ? [
              ...new Set(
                s.plannedExerciseIds
                  .filter(id => !unmatchedIncomingExerciseIds.has(id))
                  .map(id => exerciseIdMap[id])
                  .filter((id): id is number => id != null && Number.isInteger(id) && id > 0 && validExerciseIds.has(id)),
              ),
            ]
          : undefined

        if (matchedSession && matchedSession.id != null) {
          matchedExistingSessionIds.add(matchedSession.id)
          if (s.id != null) sessionIdMap[s.id] = matchedSession.id
          const incomingDuration =
            typeof s.durationSeconds === 'number' && s.durationSeconds >= 0
              ? Math.round(s.durationSeconds)
              : undefined
          const nextDuration =
            incomingDuration != null &&
            (matchedSession.durationSeconds == null || incomingDuration > matchedSession.durationSeconds)
              ? incomingDuration
              : matchedSession.durationSeconds
          const mergedPlanned =
            mappedPlannedIds && mappedPlannedIds.length > 0
              ? mergePositiveIds(matchedSession.plannedExerciseIds, mappedPlannedIds)
              : matchedSession.plannedExerciseIds
          await db.workoutSessions.update(matchedSession.id, {
            completed: matchedSession.completed || Boolean(s.completed),
            note: matchedSession.note || s.note,
            durationSeconds: nextDuration,
            ...(mergedPlanned && mergedPlanned.length > 0 ? { plannedExerciseIds: mergedPlanned } : {}),
          })
        } else {
          if (s.id != null && rawSetSessionIds.has(s.id) && !validSetSessionIds.has(s.id)) {
            continue
          }
          const { id, ...rest } = s
          const newId = await db.workoutSessions.add({
            ...rest,
            completed: Boolean(rest.completed),
            date: safeDate,
            ...(mappedPlannedIds && mappedPlannedIds.length > 0 ? { plannedExerciseIds: mappedPlannedIds } : {}),
          })
          matchedExistingSessionIds.add(newId)
          if (id != null) sessionIdMap[id] = newId
          sessionCount++
        }
      }

      const existingSetByKey = new Map<string, (typeof existingSets)[number]>()
      for (const s of existingSets) {
        const k = `${s.sessionId}_${s.exerciseId}_${s.setNumber}`
        if (!existingSetByKey.has(k)) {
          existingSetByKey.set(k, s)
        }
      }

      for (const set of payload.workoutSets) {
        if (!set) continue
        if (unmatchedIncomingExerciseIds.has(set.exerciseId)) continue
        const mappedSessionId = sessionIdMap[set.sessionId] ?? set.sessionId
        const mappedExerciseId = exerciseIdMap[set.exerciseId]
        if (mappedExerciseId == null || !validExerciseIds.has(mappedExerciseId)) continue
        const setNumber = Number(set.setNumber) || 1
        const setKey = `${mappedSessionId}_${mappedExerciseId}_${setNumber}`
        const incomingWeight = Number(set.weight) || 0
        const incomingReps = Number(set.reps) || 0
        const incomingCompleted = Boolean(set.completed)
        const existingSet = existingSetByKey.get(setKey)

        if (!existingSet) {
          const newSetPayload = {
            sessionId: mappedSessionId,
            exerciseId: mappedExerciseId,
            setNumber,
            weight: incomingWeight,
            reps: incomingReps,
            completed: incomingCompleted,
            ...(set.setTag ? { setTag: set.setTag } : {}),
          }
          const newSetId = await db.workoutSets.add(newSetPayload)
          existingSetByKey.set(setKey, { ...newSetPayload, id: newSetId })
          setCount++
        } else if (existingSet.id != null) {
          const upgradedCompletion = !existingSet.completed && incomingCompleted
          const filledEmpty =
            existingSet.completed === incomingCompleted &&
            (Number(existingSet.weight) || 0) === 0 &&
            (Number(existingSet.reps) || 0) === 0 &&
            (incomingWeight > 0 || incomingReps > 0)
          if (upgradedCompletion || filledEmpty) {
            await db.workoutSets.update(existingSet.id, {
              weight: incomingWeight,
              reps: incomingReps,
              completed: incomingCompleted,
              setTag: set.setTag,
            })
            existingSet.weight = incomingWeight
            existingSet.reps = incomingReps
            existingSet.completed = incomingCompleted
            existingSet.setTag = set.setTag
            setCount++
          }
        }
      }
    },
  )

  return { exercises: exerciseCount, sessions: sessionCount, sets: setCount }
}

// ===================== Mock Bridge（SDK 就绪前使用） =====================

interface BlueXlinkBridge {
  init: (packageName: string, encryStr?: string) => Promise<void>
  connect: () => Promise<string | void>
  disconnect: () => Promise<void>
  getStatus?: () => Promise<{ initialized: boolean; connected: boolean; diagnostics?: WatchSyncDiagnostics }>
  getDiagnostics?: () => WatchSyncDiagnostics | undefined
  send: (message: SyncMessage) => Promise<void>
  sendRequest?: (message: SyncMessage) => Promise<{
    success: boolean
    code?: number
    responseData?: string
    error?: string
    diagnostics?: WatchSyncDiagnostics
  }>
  onMessage: ((callback: (msg: SyncMessage) => void) => void) | null
  onStatusChange: ((callback: StatusChangeCallback) => void) | null
  isAvailable: boolean
  cleanup?: () => void
}

function createMockBridge(): BlueXlinkBridge {
  let messageCallback: ((msg: SyncMessage) => void) | null = null
  let statusCallback: StatusChangeCallback | null = null
  let connected = false

  return {
    isAvailable: false, // mock 模式下不可用

    init: async (packageName: string) => {
      console.log('[BlueXlink Mock] init:', packageName)
    },

    connect: async () => {
      console.log('[BlueXlink Mock] connecting...')
      await new Promise(resolve => setTimeout(resolve, 400))
      connected = true
      statusCallback?.(SYNC_STATUS.CONNECTED, { package: 'com.gemn.fitness' })
      return SYNC_STATUS.CONNECTED
    },

    getStatus: async () => ({ initialized: true, connected }),

    disconnect: async () => {
      connected = false
      statusCallback?.(SYNC_STATUS.DISCONNECTED, { reason: 'disconnected' })
    },

    send: async (message: SyncMessage) => {
      console.log('[BlueXlink Mock] send:', message.type)
      if (!connected) throw new Error('Not connected')

      // 模拟对端响应
      await new Promise(resolve => setTimeout(resolve, 300))

      switch (message.type) {
        case MSG_TYPE.SYNC_PULL: {
          // 模拟：作为"手表"，导出数据并返回
          const payload = await exportData()
          const resp = createMessage(MSG_TYPE.SYNC_DATA, payload)
          setTimeout(() => messageCallback?.(resp), 100)
          break
        }
        case MSG_TYPE.SYNC_PUSH: {
          // 模拟：确认接收
          const ack = createMessage(MSG_TYPE.SYNC_ACK, {
            exportedAt: message.payload && typeof message.payload === 'object' && 'exportedAt' in message.payload
              ? (message.payload as SyncPayload).exportedAt
              : message.timestamp,
          })
          setTimeout(() => messageCallback?.(ack), 100)
          break
        }
        case MSG_TYPE.SYNC_PING: {
          const pong = createMessage(MSG_TYPE.SYNC_PONG, null)
          setTimeout(() => messageCallback?.(pong), 100)
          break
        }
      }
    },

    onMessage: (callback: (msg: SyncMessage) => void) => {
      messageCallback = callback
    },

    onStatusChange: (callback: StatusChangeCallback) => {
      statusCallback = callback
    },

    cleanup: () => {
      messageCallback = null
      statusCallback = null
    },

  }
}

// 真实 Android 插件适配器；浏览器没有原生插件时仍使用上面的 Mock。
function createNativeBridge(): BlueXlinkBridge {
  return {
    isAvailable: blueXlinkBridge.isAvailable,
    init: (packageName, encryStr) => blueXlinkBridge.init(packageName, encryStr),
    connect: () => blueXlinkBridge.connect(),
    disconnect: () => blueXlinkBridge.disconnect(),
    getStatus: () => blueXlinkBridge.getStatus(),
    getDiagnostics: () => blueXlinkBridge.getDiagnostics(),
    send: (message) => blueXlinkBridge.send(message),
    sendRequest: (message) => blueXlinkBridge.sendRequest(message),
    onMessage: (callback) => blueXlinkBridge.onMessage(callback),
    onStatusChange: (callback) => blueXlinkBridge.onStatusChange((status, detail) => {
      const normalizedStatus = Object.values(SYNC_STATUS).includes(status as SyncStatus)
        ? status as SyncStatus
        : SYNC_STATUS.ERROR
      callback(normalizedStatus, detail)
    }),
    cleanup: () => blueXlinkBridge.cleanup(),
  }
}

function createBridge(): BlueXlinkBridge {
  return blueXlinkBridge.isAvailable ? createNativeBridge() : createMockBridge()
}

// ===================== Hook =====================

export function useWatchSync() {
  const [status, setStatus] = useState<SyncStatus>(SYNC_STATUS.DISCONNECTED)
  const [statusDetail, setStatusDetail] = useState<SyncStatusDetail>({})
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null)
  const [isSyncing, setIsSyncing] = useState(false)

  const [isBridgeAvailable] = useState(() => blueXlinkBridge.isAvailable)
  const bridgeRef = useRef<BlueXlinkBridge | null>(null)
  const getBridge = useCallback((): BlueXlinkBridge => {
    if (!bridgeRef.current) {
      bridgeRef.current = createBridge()
    }
    return bridgeRef.current
  }, [])
  const statusRef = useRef<SyncStatus>(SYNC_STATUS.DISCONNECTED)
  const pullResolverRef = useRef<((result: SyncResult) => void) | null>(null)
  const pushResolverRef = useRef<((result: SyncResult) => void) | null>(null)
  const pongResolverRef = useRef<((result: { success: boolean; error?: string }) => void) | null>(null)
  const preferredTransportRef = useRef<'notify' | 'request'>('notify')
  const chunkBuffersRef = useRef<Record<string, { total: number; parts: (string | undefined)[]; count: number }>>({})

  const updateDetail = useCallback((patch: Partial<SyncStatusDetail>) => {
    setStatusDetail(prev => {
      const mergedDiag = patch.diagnostics || prev.diagnostics
        ? {
            ...(prev.diagnostics || {}),
            ...(patch.diagnostics || {}),
            preferredTransport: preferredTransportRef.current,
          }
        : undefined
      return {
        ...prev,
        ...patch,
        diagnostics: mergedDiag,
      }
    })
  }, [])

  const sendFramed = useCallback(async (msg: SyncMessage, overrideTransport?: 'notify' | 'request'): Promise<void> => {
    const bridge = getBridge()
    const mode = overrideTransport ?? preferredTransportRef.current
    const sendSingle = async (frame: SyncMessage) => {
      if (mode === 'request' && bridge.sendRequest) {
        const res = await bridge.sendRequest(frame)
        if (res.diagnostics) {
          updateDetail({ diagnostics: res.diagnostics })
        }
        if (!res.success && res.code !== 7) {
          throw new Error(res.error || `RPC code=${res.code ?? -1}`)
        }
        return
      }
      await bridge.send(frame)
    }

    const serialized = JSON.stringify(msg)
    if (serialized.length <= 1200) {
      await sendSingle(msg)
      return
    }
    const transferId = `p_${Date.now()}_${Math.floor(Math.random() * 10000)}`
    const chunkSize = 1024
    const total = Math.ceil(serialized.length / chunkSize)
    for (let i = 0; i < total; i++) {
      await sendSingle(createMessage(MSG_TYPE.SYNC_CHUNK, {
        transferId,
        index: i,
        total,
        data: serialized.slice(i * chunkSize, (i + 1) * chunkSize),
      }))
      if (i < total - 1) {
        await new Promise(resolve => setTimeout(resolve, 35))
      }
    }
  }, [getBridge, updateDetail])

  const dispatchMessage = useCallback(async (msg: SyncMessage) => {
    switch (msg.type) {
      case MSG_TYPE.SYNC_PUSH: {
        // 手表推送数据过来 → 合并导入
        if (msg.payload && validatePayload(msg.payload)) {
          try {
            const stats = await importData(msg.payload)
            const ack = createMessage(MSG_TYPE.SYNC_ACK, {
              exportedAt: msg.payload.exportedAt || msg.timestamp,
            })
            await sendFramed(ack)
            setLastSyncAt(new Date().toISOString())
            updateDetail({ lastSync: msg.timestamp, direction: 'pull' })
            console.log('[WatchSync] 从手表导入完成:', stats)
          } catch (e) {
            const err = createMessage(MSG_TYPE.SYNC_ERROR, {
              error: e instanceof Error ? e.message : String(e),
              originalType: MSG_TYPE.SYNC_PUSH,
            })
            await sendFramed(err)
          }
        }
        break
      }

      case MSG_TYPE.SYNC_PULL: {
        // 手表请求数据 → 导出并发送
        try {
          const payload = await exportData()
          const resp = createMessage(MSG_TYPE.SYNC_DATA, payload)
          await sendFramed(resp)
        } catch (e) {
          const err = createMessage(MSG_TYPE.SYNC_ERROR, {
            error: e instanceof Error ? e.message : String(e),
            originalType: MSG_TYPE.SYNC_PULL,
          })
          await sendFramed(err)
        }
        break
      }

      case MSG_TYPE.SYNC_DATA: {
        // 响应我们的 pull 请求
        if (msg.payload && validatePayload(msg.payload)) {
          try {
            const stats = await importData(msg.payload)
            const ack = createMessage(MSG_TYPE.SYNC_ACK, {
              exportedAt: msg.payload.exportedAt || msg.timestamp,
            })
            await sendFramed(ack)
            setLastSyncAt(new Date().toISOString())
            updateDetail({ lastSync: msg.timestamp, direction: 'pull' })
            pullResolverRef.current?.({
              success: true,
              exportedAt: msg.payload.exportedAt,
              stats,
            })
          } catch (e) {
            pullResolverRef.current?.({
              success: false,
              error: e instanceof Error ? e.message : String(e),
            })
          }
          pullResolverRef.current = null
        }
        break
      }

      case MSG_TYPE.SYNC_ACK: {
        setLastSyncAt(new Date().toISOString())
        updateDetail({ lastSync: msg.timestamp, direction: 'push' })
        pushResolverRef.current?.({ success: true, exportedAt: msg.timestamp })
        pushResolverRef.current = null
        break
      }

      case MSG_TYPE.SYNC_ERROR: {
        const errorMsg = (msg.payload && typeof msg.payload === 'object' && 'error' in msg.payload)
          ? String((msg.payload as Record<string, unknown>).error)
          : 'Unknown sync error'
        pullResolverRef.current?.({ success: false, error: errorMsg })
        pushResolverRef.current?.({ success: false, error: errorMsg })
        pongResolverRef.current?.({ success: false, error: errorMsg })
        pullResolverRef.current = null
        pushResolverRef.current = null
        pongResolverRef.current = null
        updateDetail({ error: errorMsg })
        break
      }

      case MSG_TYPE.SYNC_PING: {
        const pong = createMessage(MSG_TYPE.SYNC_PONG, null)
        await sendFramed(pong)
        break
      }

      case MSG_TYPE.SYNC_PONG: {
        pongResolverRef.current?.({ success: true })
        pongResolverRef.current = null
        break
      }
    }
  }, [sendFramed, updateDetail])

  // 处理来自手表的同步消息（含分片重组）
  const handleMessage = useCallback(async (msg: SyncMessage) => {
    if (!validateMessage(msg)) return

    if (msg.type === MSG_TYPE.SYNC_CHUNK) {
      const p = msg.payload as Record<string, unknown> | null
      if (
        !p ||
        typeof p.transferId !== 'string' ||
        typeof p.index !== 'number' ||
        typeof p.total !== 'number' ||
        typeof p.data !== 'string'
      ) {
        return
      }
      if (p.total <= 0 || p.total > 512 || p.index < 0 || p.index >= p.total) return
      let entry = chunkBuffersRef.current[p.transferId]
      if (!entry) {
        entry = { total: p.total, parts: new Array(p.total), count: 0 }
        chunkBuffersRef.current[p.transferId] = entry
      }
      if (entry.parts[p.index] === undefined) {
        entry.parts[p.index] = p.data
        entry.count++
      }
      if (entry.count >= entry.total) {
        delete chunkBuffersRef.current[p.transferId]
        try {
          const parsed = JSON.parse(entry.parts.join('')) as unknown
          if (validateMessage(parsed) && parsed.type !== MSG_TYPE.SYNC_CHUNK) {
            await dispatchMessage(parsed)
          }
        } catch {
          // ignore malformed reassembled chunk payload
        }
      }
      return
    }

    await dispatchMessage(msg)
  }, [dispatchMessage])

  // 初始化
  const initConnection = useCallback(async (
    packageName = 'com.gemn.fitness.watch',
    encryStr?: string,
  ) => {
    statusRef.current = SYNC_STATUS.CONNECTING
    setStatus(SYNC_STATUS.CONNECTING)
    setStatusDetail(prev => ({ package: packageName, diagnostics: prev.diagnostics }))

    const bridge = getBridge()
    try {
      await bridge.init(packageName, encryStr)
      bridge.onMessage?.(handleMessage)

      let connectedFromEvent = false
      bridge.onStatusChange?.((newStatus, detail) => {
        statusRef.current = newStatus
        if (newStatus === SYNC_STATUS.CONNECTED) {
          connectedFromEvent = true
        }
        setStatus(newStatus)
        updateDetail(detail)
      })

      const connectResult = await bridge.connect()
      const initialDiag = bridge.getDiagnostics?.()
      if (initialDiag) {
        updateDetail({ diagnostics: initialDiag, error: undefined })
      }
      if (connectResult === SYNC_STATUS.CONNECTED || connectedFromEvent) {
        statusRef.current = SYNC_STATUS.CONNECTED
        setStatus(SYNC_STATUS.CONNECTED)
        return true
      }

      // 若原生 SDK 刚发起连接尚未立即就绪，短暂轮询确认连接状态
      const deadline = Date.now() + 3500
      while (Date.now() < deadline) {
        if (connectedFromEvent) return true
        if (bridge.getStatus) {
          const st = await bridge.getStatus()
          if (st.diagnostics) {
            updateDetail({ diagnostics: st.diagnostics })
          }
          if (st.connected) {
            statusRef.current = SYNC_STATUS.CONNECTED
            setStatus(SYNC_STATUS.CONNECTED)
            return true
          }
        }
        await new Promise(resolve => setTimeout(resolve, 350))
      }

      if (!connectedFromEvent) {
        statusRef.current = SYNC_STATUS.DISCONNECTED
        setStatus(SYNC_STATUS.DISCONNECTED)
        updateDetail({
          error: '未检测到 vivo 运动健康通道就绪，请确认 vivo 运动健康已安装并配对连接手表',
          diagnostics: bridge.getDiagnostics?.(),
        })
        return false
      }
      return true
    } catch (e) {
      const errDiag = (e as { diagnostics?: WatchSyncDiagnostics } | null)?.diagnostics ?? bridge.getDiagnostics?.()
      statusRef.current = SYNC_STATUS.ERROR
      setStatus(SYNC_STATUS.ERROR)
      updateDetail({
        error: e instanceof Error ? e.message : String(e),
        diagnostics: errDiag,
      })
      return false
    }
  }, [getBridge, handleMessage, updateDetail])

  // 推送数据到手表
  const pushToWatch = useCallback(async (): Promise<SyncResult> => {
    if (statusRef.current !== SYNC_STATUS.CONNECTED) {
      return { success: false, error: '未连接到手表' }
    }

    setIsSyncing(true)
    statusRef.current = SYNC_STATUS.SYNCING
    setStatus(SYNC_STATUS.SYNCING)
    updateDetail({ direction: 'push', error: undefined })

    return new Promise<SyncResult>(resolve => {
      const PUSH_TIMEOUT = 20000
      const timeout = setTimeout(() => {
        pushResolverRef.current = null
        setIsSyncing(false)
        statusRef.current = SYNC_STATUS.CONNECTED
        setStatus(SYNC_STATUS.CONNECTED)
        resolve({ success: false, error: '推送超时 — 未收到手表确认' })
      }, PUSH_TIMEOUT)

      pushResolverRef.current = (result: SyncResult) => {
        clearTimeout(timeout)
        setIsSyncing(false)
        statusRef.current = SYNC_STATUS.CONNECTED
        setStatus(SYNC_STATUS.CONNECTED)
        resolve(result)
      }

      void (async () => {
        try {
          const payload = await exportData()
          const msg = createMessage(MSG_TYPE.SYNC_PUSH, payload)
          await sendFramed(msg)
        } catch (e) {
          clearTimeout(timeout)
          pushResolverRef.current = null
          setIsSyncing(false)
          statusRef.current = SYNC_STATUS.CONNECTED
          setStatus(SYNC_STATUS.CONNECTED)
          resolve({ success: false, error: e instanceof Error ? e.message : String(e) })
        }
      })()
    })
  }, [sendFramed, updateDetail])

  // 从手表拉取数据
  const pullFromWatch = useCallback(async (): Promise<SyncResult> => {
    if (statusRef.current !== SYNC_STATUS.CONNECTED) {
      return { success: false, error: '未连接到手表' }
    }

    setIsSyncing(true)
    statusRef.current = SYNC_STATUS.SYNCING
    setStatus(SYNC_STATUS.SYNCING)
    updateDetail({ direction: 'pull', error: undefined })

    return new Promise<SyncResult>(resolve => {
      const PULL_TIMEOUT = 20000
      const timeout = setTimeout(() => {
        pullResolverRef.current = null
        setIsSyncing(false)
        statusRef.current = SYNC_STATUS.CONNECTED
        setStatus(SYNC_STATUS.CONNECTED)
        resolve({ success: false, error: '拉取超时 — 未收到手表响应' })
      }, PULL_TIMEOUT)

      pullResolverRef.current = (result: SyncResult) => {
        clearTimeout(timeout)
        setIsSyncing(false)
        statusRef.current = SYNC_STATUS.CONNECTED
        setStatus(SYNC_STATUS.CONNECTED)
        resolve(result)
      }

      void (async () => {
        try {
          const msg = createMessage(MSG_TYPE.SYNC_PULL, null)
          await sendFramed(msg)
        } catch (e) {
          clearTimeout(timeout)
          pullResolverRef.current = null
          setIsSyncing(false)
          statusRef.current = SYNC_STATUS.CONNECTED
          setStatus(SYNC_STATUS.CONNECTED)
          resolve({ success: false, error: e instanceof Error ? e.message : String(e) })
        }
      })()
    })
  }, [sendFramed, updateDetail])

  // 双向同步：先推后拉
  const syncBidirectional = useCallback(async (): Promise<BidirectionalResult> => {
    try {
      const pushResult = await pushToWatch()
      if (!pushResult.success) {
        return { success: false, error: pushResult.error, push: pushResult }
      }
      const pullResult = await pullFromWatch()
      return { success: pullResult.success, push: pushResult, pull: pullResult }
    } catch (e) {
      return { success: false, error: e instanceof Error ? e.message : String(e) }
    }
  }, [pushToWatch, pullFromWatch])

  // 心跳握手测试（先发 Notify，若 3.5 秒内无响应则自动探测 Request 通道并采集返回码）
  const pingWatch = useCallback(async (): Promise<{ success: boolean; rttMs?: number; error?: string }> => {
    if (statusRef.current !== SYNC_STATUS.CONNECTED) {
      return { success: false, error: '未连接到手表' }
    }
    const bridge = getBridge()
    const startedAt = Date.now()
    let usedFallbackRequest = false
    let requestProbeSummary = ''
    let settled = false

    return new Promise(resolve => {
      let fallbackTimer: ReturnType<typeof setTimeout> | null = null
      const cleanupTimers = () => {
        clearTimeout(timeout)
        if (fallbackTimer) clearTimeout(fallbackTimer)
      }

      const timeout = setTimeout(() => {
        if (settled) return
        settled = true
        pongResolverRef.current = null
        cleanupTimers()
        void (async () => {
          let hint = ''
          try {
            const st = await bridge.getStatus?.()
            const diag = st?.diagnostics
            if (diag) {
              updateDetail({ diagnostics: diag })
              if (diag.deviceInfoCode === 4) {
                hint = ' (vivo 健康: 手表未连接 code=4)'
              } else if (diag.deviceInfoCode === 6) {
                hint = ' (vivo 健康: 设备不存在 code=6)'
              } else if (diag.boundWatchCount === 0) {
                hint = ' (boundWatchCount=0)'
              }
            }
          } catch {
            // ignore diagnostic fetch errors
          }
          const reqHint = requestProbeSummary ? ` [${requestProbeSummary}]` : ''
          resolve({
            success: false,
            error: `握手超时 — 未收到手表 Pong 响应${hint}${reqHint}，请确认手表“项目与同步”页打开且亮屏`,
          })
        })()
      }, 10000)

      pongResolverRef.current = (res) => {
        if (settled) return
        settled = true
        cleanupTimers()
        if (res.success && usedFallbackRequest) {
          preferredTransportRef.current = 'request'
          updateDetail({})
        }
        resolve(res.success ? { success: true, rttMs: Date.now() - startedAt } : res)
      }

      fallbackTimer = setTimeout(() => {
        if (settled || !bridge.sendRequest) return
        usedFallbackRequest = true
        void bridge.sendRequest(createMessage(MSG_TYPE.SYNC_PING, null)).then(res => {
          if (res.diagnostics) {
            updateDetail({ diagnostics: res.diagnostics })
          }
          requestProbeSummary = `Req=${res.code ?? '?'}` + (res.responseData ? `:${res.responseData}` : '')
        }).catch(err => {
          requestProbeSummary = `ReqErr:${err instanceof Error ? err.message : String(err)}`
        })
      }, 3500)

      void (async () => {
        try {
          await bridge.send(createMessage(MSG_TYPE.SYNC_PING, null))
        } catch (e) {
          if (settled) return
          settled = true
          cleanupTimers()
          pongResolverRef.current = null
          resolve({ success: false, error: e instanceof Error ? e.message : String(e) })
        }
      })()
    })
  }, [getBridge, updateDetail])

  // 断开连接
  const disconnect = useCallback(async () => {
    await getBridge().disconnect()
    statusRef.current = SYNC_STATUS.DISCONNECTED
    setStatus(SYNC_STATUS.DISCONNECTED)
    setStatusDetail({})
  }, [getBridge])

  // 启动时读取一次原生 SDK 诊断状态，并在卸载时清理
  useEffect(() => {
    const activeBridge = getBridge()
    if (activeBridge.isAvailable && activeBridge.getStatus) {
      void activeBridge.getStatus().then(st => {
        if (st.diagnostics) {
          updateDetail({ diagnostics: st.diagnostics })
        }
      }).catch(() => {})
    }
    return () => {
      const cleanupBridge = bridgeRef.current
      if (cleanupBridge) {
        void cleanupBridge.disconnect()
        cleanupBridge.cleanup?.()
      }
    }
  }, [getBridge, updateDetail])

  return {
    status,
    statusDetail,
    lastSyncAt,
    isSyncing,
    isConnected: status === SYNC_STATUS.CONNECTED,
    isBridgeAvailable,
    initConnection,
    pushToWatch,
    pullFromWatch,
    syncBidirectional,
    pingWatch,
    disconnect,
  }
}
