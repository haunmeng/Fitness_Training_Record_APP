import interconnect from '@blueos.bluexlink.connectionManager'
import file from '@blueos.storage.file'
import { exportAllData, getPreference, importSyncData, setPreference } from './db.js'

const PHONE_PACKAGE = 'com.gemn.fitness'
// 对应手机端 android/app/fitness-debug.keystore 的 SHA-256 指纹
const PHONE_FINGERPRINT = '6c0db1b4aa3142329ef30ac6591df4a7135968f1e5f5f8bd79b68f94d454313b'

const DATA_VERSION = 2
const SYNC_TIMEOUT_MS = 20000
const PING_TIMEOUT_MS = 10000
const CHUNK_CHAR_LIMIT = 1024
const CHUNK_DIRECT_THRESHOLD = 1200
const CHUNK_PACE_MS = 35
const LAST_SYNC_KEY = 'fitness_last_sync_at'

export const MSG_TYPE = {
  SYNC_PUSH: 'sync_push',
  SYNC_PULL: 'sync_pull',
  SYNC_DATA: 'sync_data',
  SYNC_ACK: 'sync_ack',
  SYNC_ERROR: 'sync_error',
  SYNC_PING: 'sync_ping',
  SYNC_PONG: 'sync_pong',
  SYNC_CHUNK: 'sync_chunk',
}

let localFallbackState = null

function getState() {
  const root = typeof global !== 'undefined' ? /** @type {Record<string, any>} */ (global) : null
  const existing = root ? root.__fitnessXlinkState : localFallbackState
  if (existing) return existing
  const initial = {
    conn: null,
    initialized: false,
    peerConnected: false,
    appConnected: false,
    phoneAppVersion: null,
    lastError: '',
    lastSyncAt: '',
    diagInfo: {
      peerDetail: '',
      readyDetail: '',
      versionDetail: '',
      rxCount: 0,
      txCount: 0,
      lastRxType: '',
    },
    statusListeners: [],
    dataListeners: [],
    pendingPush: null,
    pendingPull: null,
    pendingPing: null,
    chunkBuffers: {},
    recentMsgKeys: [],
  }
  if (root) {
    root.__fitnessXlinkState = initial
  } else {
    localFallbackState = initial
  }
  return initial
}

function notifyStatus() {
  const s = getState()
  const snapshot = getConnectionSnapshot()
  for (let i = 0; i < s.statusListeners.length; i++) {
    try {
      s.statusListeners[i](snapshot)
    } catch (_) {
      // ignore listener errors
    }
  }
}

function notifyDataUpdated(stats) {
  const s = getState()
  for (let i = 0; i < s.dataListeners.length; i++) {
    try {
      s.dataListeners[i](stats)
    } catch (_) {
      // ignore listener errors
    }
  }
}

export function getConnectionSnapshot() {
  const s = getState()
  return {
    initialized: s.initialized,
    peerConnected: s.peerConnected,
    appConnected: s.appConnected,
    phoneAppVersion: s.phoneAppVersion,
    lastError: s.lastError,
    lastSyncAt: s.lastSyncAt,
    diagInfo: {
      peerDetail: s.diagInfo.peerDetail,
      readyDetail: s.diagInfo.readyDetail,
      versionDetail: s.diagInfo.versionDetail,
      rxCount: s.diagInfo.rxCount,
      txCount: s.diagInfo.txCount,
      lastRxType: s.diagInfo.lastRxType,
    },
  }
}

function createMessage(type, payload) {
  return {
    type,
    version: DATA_VERSION,
    timestamp: new Date().toISOString(),
    payload: payload === undefined ? null : payload,
  }
}

function validateMessage(msg) {
  if (!msg || typeof msg !== 'object') return false
  return typeof msg.type === 'string' && typeof msg.version === 'number'
}

function validatePayload(payload) {
  if (!payload || typeof payload !== 'object') return false
  return (
    typeof payload.version === 'number' &&
    payload.version >= 1 &&
    Array.isArray(payload.exercises) &&
    Array.isArray(payload.workoutSessions) &&
    Array.isArray(payload.workoutSets)
  )
}

function unwrapCandidate(raw) {
  let current = raw
  for (let i = 0; i < 4 && current !== null && current !== undefined; i++) {
    if (typeof current === 'string') {
      const trimmed = current.trim()
      if (!trimmed) return null
      try {
        current = JSON.parse(trimmed)
      } catch (_) {
        return null
      }
    } else if (typeof current === 'object') {
      if (typeof current.type === 'string' && typeof current.version === 'number') {
        return current
      }
      if (current.data !== undefined) {
        current = current.data
      } else if (current.message !== undefined) {
        current = current.message
      } else {
        return current
      }
    } else {
      return null
    }
  }
  return null
}

function unwrapIncomingRaw(raw) {
  if (!raw) return Promise.resolve(null)
  if (typeof raw === 'object' && raw.isFileType && raw.fileUri) {
    return new Promise(resolve => {
      file.readText({
        uri: raw.fileUri,
        encoding: 'utf-8',
        success(res) {
          resolve(unwrapCandidate(res ? res.text : null))
        },
        fail() {
          resolve(null)
        },
      })
    })
  }
  return Promise.resolve(unwrapCandidate(raw))
}

function toErrMsg(e) {
  return e instanceof Error ? e.message : String(e)
}

function formatCallbackErr(prefix, data, code) {
  let resolvedCode = code
  let detail = data
  if (data && typeof data === 'object' && code === undefined) {
    if (data.code !== undefined) resolvedCode = data.code
    else if (data.errCode !== undefined) resolvedCode = data.errCode
    if (data.data !== undefined) detail = data.data
    else if (data.errMsg !== undefined) detail = data.errMsg
    else if (data.message !== undefined) detail = data.message
  }
  const codeText =
    resolvedCode !== undefined && resolvedCode !== null && resolvedCode !== ''
      ? String(resolvedCode)
      : '?'
  const detailText =
    detail === undefined || detail === null || detail === ''
      ? ''
      : typeof detail === 'string'
        ? detail
        : JSON.stringify(detail)
  return prefix + ' (' + codeText + ')' + (detailText ? ': ' + detailText : '')
}

function sendRawFrame(msg) {
  const s = getState()
  if (!s.conn) {
    return Promise.reject(new Error('互联实例尚未初始化'))
  }
  return new Promise((resolve, reject) => {
    try {
      s.conn.send({
        data: msg,
        success() {
          s.lastError = ''
          s.diagInfo.txCount = (s.diagInfo.txCount || 0) + 1
          notifyStatus()
          resolve(undefined)
        },
        fail(data, code) {
          const detail = formatCallbackErr('发送失败', data, code)
          s.lastError = detail
          notifyStatus()
          reject(new Error(detail))
        },
      })
    } catch (e) {
      const msgText = toErrMsg(e)
      s.lastError = msgText
      notifyStatus()
      reject(new Error(msgText))
    }
  })
}

async function sendMessage(msg) {
  const serialized = JSON.stringify(msg)
  if (serialized.length <= CHUNK_DIRECT_THRESHOLD) {
    return sendRawFrame(msg)
  }
  const transferId = 'w_' + Date.now() + '_' + Math.floor(Math.random() * 10000)
  const total = Math.ceil(serialized.length / CHUNK_CHAR_LIMIT)
  for (let i = 0; i < total; i++) {
    const slice = serialized.slice(i * CHUNK_CHAR_LIMIT, (i + 1) * CHUNK_CHAR_LIMIT)
    await sendRawFrame(
      createMessage(MSG_TYPE.SYNC_CHUNK, {
        transferId,
        index: i,
        total,
        data: slice,
      }),
    )
    if (i < total - 1) {
      await new Promise(resolve => setTimeout(resolve, CHUNK_PACE_MS))
    }
  }
}

function isDuplicateMessage(msg) {
  if (!msg || typeof msg.timestamp !== 'string' || !msg.timestamp) return false
  const key = msg.type + '|' + msg.timestamp + '|' + (msg.type === MSG_TYPE.SYNC_CHUNK && msg.payload ? msg.payload.index : '')
  const s = getState()
  const now = Date.now()
  s.recentMsgKeys = s.recentMsgKeys.filter(item => now - item.at < 2000)
  for (let i = 0; i < s.recentMsgKeys.length; i++) {
    if (s.recentMsgKeys[i].key === key) return true
  }
  s.recentMsgKeys.push({ key, at: now })
  if (s.recentMsgKeys.length > 30) {
    s.recentMsgKeys.shift()
  }
  return false
}

async function handleIncomingMessage(raw) {
  const msg = await unwrapIncomingRaw(raw)
  if (!validateMessage(msg)) return
  if (isDuplicateMessage(msg)) return

  const s = getState()
  s.diagInfo.rxCount = (s.diagInfo.rxCount || 0) + 1
  s.diagInfo.lastRxType = msg.type
  notifyStatus()

  if (msg.type === MSG_TYPE.SYNC_CHUNK) {
    const p = msg.payload
    if (!p || typeof p.transferId !== 'string' || typeof p.index !== 'number' || typeof p.total !== 'number' || typeof p.data !== 'string') {
      return
    }
    if (p.total <= 0 || p.total > 512 || p.index < 0 || p.index >= p.total) return
    let entry = s.chunkBuffers[p.transferId]
    if (!entry) {
      entry = { total: p.total, parts: new Array(p.total), count: 0, createdAt: Date.now() }
      s.chunkBuffers[p.transferId] = entry
    }
    if (entry.parts[p.index] === undefined) {
      entry.parts[p.index] = p.data
      entry.count++
    }
    if (entry.count >= entry.total) {
      delete s.chunkBuffers[p.transferId]
      const joined = entry.parts.join('')
      const inner = unwrapCandidate(joined)
      if (validateMessage(inner)) {
        await handleIncomingMessage(inner)
      }
    }
    return
  }

  switch (msg.type) {
    case MSG_TYPE.SYNC_PING: {
      await sendMessage(createMessage(MSG_TYPE.SYNC_PONG, null)).catch(() => {})
      break
    }

    case MSG_TYPE.SYNC_PONG: {
      if (s.pendingPing) {
        const resolvePing = s.pendingPing
        s.pendingPing = null
        resolvePing({ success: true })
      }
      break
    }

    case MSG_TYPE.SYNC_PUSH: {
      if (!validatePayload(msg.payload)) {
        await sendMessage(
          createMessage(MSG_TYPE.SYNC_ERROR, {
            error: '无效的同步数据载荷',
            originalType: MSG_TYPE.SYNC_PUSH,
          }),
        ).catch(() => {})
        return
      }
      try {
        const stats = await importSyncData(msg.payload)
        s.lastSyncAt = new Date().toISOString()
        await setPreference(LAST_SYNC_KEY, s.lastSyncAt).catch(() => {})
        await sendMessage(
          createMessage(MSG_TYPE.SYNC_ACK, {
            exportedAt: msg.payload.exportedAt || msg.timestamp,
          }),
        )
        notifyStatus()
        notifyDataUpdated(stats)
      } catch (e) {
        const errText = toErrMsg(e)
        s.lastError = errText
        notifyStatus()
        await sendMessage(
          createMessage(MSG_TYPE.SYNC_ERROR, {
            error: errText,
            originalType: MSG_TYPE.SYNC_PUSH,
          }),
        ).catch(() => {})
      }
      break
    }

    case MSG_TYPE.SYNC_PULL: {
      try {
        const payload = await exportAllData()
        await sendMessage(createMessage(MSG_TYPE.SYNC_DATA, payload))
      } catch (e) {
        const errText = toErrMsg(e)
        await sendMessage(
          createMessage(MSG_TYPE.SYNC_ERROR, {
            error: errText,
            originalType: MSG_TYPE.SYNC_PULL,
          }),
        ).catch(() => {})
      }
      break
    }

    case MSG_TYPE.SYNC_DATA: {
      if (!validatePayload(msg.payload)) {
        if (s.pendingPull) {
          const resolvePull = s.pendingPull
          s.pendingPull = null
          resolvePull({ success: false, error: '收到无效的数据格式' })
        }
        return
      }
      try {
        const stats = await importSyncData(msg.payload)
        s.lastSyncAt = new Date().toISOString()
        await setPreference(LAST_SYNC_KEY, s.lastSyncAt).catch(() => {})
        await sendMessage(
          createMessage(MSG_TYPE.SYNC_ACK, {
            exportedAt: msg.payload.exportedAt || msg.timestamp,
          }),
        ).catch(() => {})
        notifyStatus()
        notifyDataUpdated(stats)
        if (s.pendingPull) {
          const resolvePull = s.pendingPull
          s.pendingPull = null
          resolvePull({ success: true, stats })
        }
      } catch (e) {
        const errText = toErrMsg(e)
        if (s.pendingPull) {
          const resolvePull = s.pendingPull
          s.pendingPull = null
          resolvePull({ success: false, error: errText })
        }
      }
      break
    }

    case MSG_TYPE.SYNC_ACK: {
      s.lastSyncAt = new Date().toISOString()
      await setPreference(LAST_SYNC_KEY, s.lastSyncAt).catch(() => {})
      notifyStatus()
      if (s.pendingPush) {
        const resolvePush = s.pendingPush
        s.pendingPush = null
        resolvePush({ success: true })
      }
      break
    }

    case MSG_TYPE.SYNC_ERROR: {
      const errorText =
        msg.payload && typeof msg.payload === 'object' && msg.payload.error
          ? String(msg.payload.error)
          : '对端返回同步错误'
      s.lastError = errorText
      notifyStatus()
      if (s.pendingPush) {
        const resolvePush = s.pendingPush
        s.pendingPush = null
        resolvePush({ success: false, error: errorText })
      }
      if (s.pendingPull) {
        const resolvePull = s.pendingPull
        s.pendingPull = null
        resolvePull({ success: false, error: errorText })
      }
      if (s.pendingPing) {
        const resolvePing = s.pendingPing
        s.pendingPing = null
        resolvePing({ success: false, error: errorText })
      }
      break
    }
  }
}

export function initSync() {
  const s = getState()
  if (!s.lastSyncAt) {
    getPreference(LAST_SYNC_KEY)
      .then(val => {
        if (val) {
          s.lastSyncAt = val
          notifyStatus()
        }
      })
      .catch(() => {})
  }

  if (s.conn) return s.conn

  try {
    const instanceConn = interconnect.instance({
      package: PHONE_PACKAGE,
      fingerprint: PHONE_FINGERPRINT,
    })
    s.conn = instanceConn

    const handleOpen = () => {
      s.appConnected = true
      s.peerConnected = true
      s.lastError = ''
      notifyStatus()
    }
    const handleClose = () => {
      s.appConnected = false
      notifyStatus()
    }
    const handleError = (data, code) => {
      s.appConnected = false
      s.lastError = formatCallbackErr('连接异常', data, code)
      notifyStatus()
    }
    const handleMsg = raw => {
      handleIncomingMessage(raw).catch(() => {})
    }

    instanceConn.onOpen = handleOpen
    instanceConn.onClose = handleClose
    instanceConn.onError = handleError
    instanceConn.onMessage = handleMsg

    const rawConn = /** @type {any} */ (instanceConn)
    if (typeof rawConn.onopen !== 'function') rawConn.onopen = handleOpen
    if (typeof rawConn.onclose !== 'function') rawConn.onclose = handleClose
    if (typeof rawConn.onerror !== 'function') rawConn.onerror = handleError
    if (typeof rawConn.onmessage !== 'function') rawConn.onmessage = handleMsg

    s.initialized = true
    refreshConnectionStatus().catch(() => {})
  } catch (e) {
    s.initialized = false
    s.lastError = toErrMsg(e)
    notifyStatus()
  }

  return s.conn
}

export function refreshConnectionStatus() {
  const s = getState()
  initSync()
  return new Promise(resolve => {
    let finished = 0
    const total = s.conn ? 3 : 1
    const done = () => {
      finished++
      if (finished >= total) {
        notifyStatus()
        resolve(getConnectionSnapshot())
      }
    }

    try {
      interconnect.getPeerDeviceStatus({
        success(res) {
          s.peerConnected = Boolean(res && res.status === 1)
          s.diagInfo.peerDetail = 'status=' + (res ? res.status : '?')
        },
        fail(data, code) {
          s.peerConnected = false
          const text = formatCallbackErr('蓝牙通道未就绪', data, code)
          s.diagInfo.peerDetail = text
          s.lastError = text
        },
        complete: done,
      })
    } catch (_) {
      s.peerConnected = false
      s.diagInfo.peerDetail = 'exception'
      done()
    }

    if (!s.conn) return

    try {
      s.conn.getReadyState({
        success(res) {
          s.appConnected = Boolean(res && res.status === 1)
          s.diagInfo.readyDetail = 'ready=' + (res ? res.status : '?')
        },
        fail(data, code) {
          s.appConnected = false
          s.diagInfo.readyDetail = formatCallbackErr('readyFail', data, code)
        },
        complete: done,
      })
    } catch (_) {
      s.diagInfo.readyDetail = 'readyEx'
      done()
    }

    try {
      s.conn.getPeerDeviceClientVersion({
        success(res) {
          s.phoneAppVersion = res && typeof res.version === 'number' ? res.version : null
          s.diagInfo.versionDetail = 'ver=' + (s.phoneAppVersion == null ? '?' : s.phoneAppVersion)
        },
        fail(data, code) {
          s.phoneAppVersion = null
          s.diagInfo.versionDetail = formatCallbackErr('verFail', data, code)
        },
        complete: done,
      })
    } catch (_) {
      s.diagInfo.versionDetail = 'verEx'
      done()
    }
  })
}

export async function pingPhone() {
  const s = getState()
  await refreshConnectionStatus()
  if (!s.conn) {
    return { success: false, error: s.lastError || '互联模块不可用' }
  }
  const started = Date.now()
  return new Promise(resolve => {
    const timer = setTimeout(() => {
      s.pendingPing = null
      const diagParts = []
      if (!s.peerConnected) diagParts.push('蓝牙未连')
      if (!s.appConnected) diagParts.push('App未就绪')
      if (s.phoneAppVersion === -1) diagParts.push('未检测到手机App/签名不匹配')
      if (s.diagInfo.readyDetail) diagParts.push(s.diagInfo.readyDetail)
      if (s.diagInfo.versionDetail) diagParts.push(s.diagInfo.versionDetail)
      diagParts.push('rx=' + (s.diagInfo.rxCount || 0) + ',tx=' + (s.diagInfo.txCount || 0))
      const diagSuffix = diagParts.length > 0 ? ' [' + diagParts.join(', ') + ']' : ''
      resolve({ success: false, error: '握手超时' + diagSuffix + ' — 请确认手机端已开启应用并进入手表同步' })
    }, PING_TIMEOUT_MS)

    s.pendingPing = res => {
      clearTimeout(timer)
      resolve(res.success ? { success: true, rttMs: Date.now() - started } : res)
    }

    sendMessage(createMessage(MSG_TYPE.SYNC_PING, null)).catch(err => {
      clearTimeout(timer)
      s.pendingPing = null
      resolve({ success: false, error: err && err.message ? err.message : String(err) })
    })
  })
}

export async function pushToPhone() {
  const s = getState()
  if (s.pendingPush) {
    return { success: false, error: '已有同步正在进行' }
  }
  await refreshConnectionStatus()
  if (!s.conn) {
    return { success: false, error: s.lastError || '未连接手机' }
  }
  return new Promise(resolve => {
    const timer = setTimeout(() => {
      s.pendingPush = null
      resolve({ success: false, error: '推送超时 — 未收到手机确认' })
    }, SYNC_TIMEOUT_MS)

    s.pendingPush = res => {
      clearTimeout(timer)
      resolve(res)
    }

    exportAllData()
      .then(payload => sendMessage(createMessage(MSG_TYPE.SYNC_PUSH, payload)))
      .catch(err => {
        clearTimeout(timer)
        s.pendingPush = null
        resolve({ success: false, error: err && err.message ? err.message : String(err) })
      })
  })
}

export function trySilentPushToPhone() {
  const s = getState()
  if (!s.initialized) initSync()
  if (!s.conn || (!s.appConnected && !s.peerConnected) || s.pendingPush) {
    return Promise.resolve({ success: false, skipped: true })
  }
  return pushToPhone().catch(() => ({ success: false, skipped: true }))
}

export async function pullFromPhone() {
  const s = getState()
  await refreshConnectionStatus()
  if (!s.conn) {
    return { success: false, error: s.lastError || '未连接手机' }
  }
  return new Promise(resolve => {
    const timer = setTimeout(() => {
      s.pendingPull = null
      resolve({ success: false, error: '拉取超时 — 未收到手机响应' })
    }, SYNC_TIMEOUT_MS)

    s.pendingPull = res => {
      clearTimeout(timer)
      resolve(res)
    }

    sendMessage(createMessage(MSG_TYPE.SYNC_PULL, null)).catch(err => {
      clearTimeout(timer)
      s.pendingPull = null
      resolve({ success: false, error: err && err.message ? err.message : String(err) })
    })
  })
}

export async function syncBidirectional() {
  const pushRes = await pushToPhone()
  if (!pushRes.success) {
    return { success: false, error: pushRes.error, push: pushRes }
  }
  const pullRes = await pullFromPhone()
  return {
    success: pullRes.success,
    error: pullRes.error,
    push: pushRes,
    pull: pullRes,
  }
}

export function onSyncStatusChange(callback) {
  const s = getState()
  s.statusListeners.push(callback)
  return () => {
    s.statusListeners = s.statusListeners.filter(fn => fn !== callback)
  }
}

export function onSyncDataUpdated(callback) {
  const s = getState()
  s.dataListeners.push(callback)
  return () => {
    s.dataListeners = s.dataListeners.filter(fn => fn !== callback)
  }
}

export function closeSync() {
  const s = getState()
  if (!s.conn) return
  try {
    s.conn.close({})
  } catch (_) {
    // ignore close error
  }
  s.conn = null
  s.initialized = false
  s.appConnected = false
}
