/**
 * BlueXlink Capacitor 插件 — TypeScript 桥接层
 *
 * 调用 Android 原生 BlueXlinkPlugin.java
 * SDK 就绪前使用 mock 模式进行开发测试。
 */

import type { SyncStatusDetail, SyncMessage, WatchSyncDiagnostics } from './xlink-protocol'

// ===================== Capacitor 插件接口 =====================

interface BlueXlinkPluginInterface {
  init(options: { package: string; encryStr?: string }): Promise<{
    success: boolean
    message?: string
    error?: string
    diagnostics?: WatchSyncDiagnostics
  }>
  connect(): Promise<{
    success: boolean
    status?: string
    error?: string
    diagnostics?: WatchSyncDiagnostics
  }>
  disconnect(): Promise<{ success: boolean }>
  send(options: Record<string, unknown>): Promise<{
    success: boolean
    message?: string
    error?: string
    diagnostics?: WatchSyncDiagnostics
  }>
  sendRequest?(options: Record<string, unknown>): Promise<{
    success: boolean
    code?: number
    responseData?: string
    error?: string
    diagnostics?: WatchSyncDiagnostics
  }>
  getStatus(): Promise<{
    initialized: boolean
    connected: boolean
    diagnostics?: WatchSyncDiagnostics
  }>
  addListener(
    event: 'connectionStatusChange',
    callback: (data: { status: string; diagnostics?: WatchSyncDiagnostics }) => void,
  ): void
  addListener(event: 'messageReceived', callback: (data: { data: SyncMessage | unknown }) => void): void
  removeAllListeners(): void
}

function unwrapIncomingMessage(raw: unknown): SyncMessage | null {
  let current: unknown = raw
  for (let i = 0; i < 4 && current !== null && current !== undefined; i++) {
    if (typeof current === 'string') {
      try {
        current = JSON.parse(current)
      } catch {
        return null
      }
    } else if (typeof current === 'object') {
      const obj = current as Record<string, unknown>
      if (typeof obj.type === 'string' && typeof obj.version === 'number') {
        return obj as unknown as SyncMessage
      }
      if ('data' in obj) {
        current = obj.data
      } else {
        return null
      }
    } else {
      return null
    }
  }
  return null
}

// ===================== 动态加载插件 =====================

function getPlugin(): BlueXlinkPluginInterface | null {
  try {
    // Capacitor 插件通过 @CapacitorPlugin 注解自动注册
    // 在 window 上暴露为 Capacitor.Plugins.BlueXlink
    const win = window as unknown as Record<string, unknown>
    const capacitor = win.Capacitor as Record<string, unknown> | undefined
    if (capacitor?.Plugins) {
      const plugins = capacitor.Plugins as Record<string, unknown>
      if (plugins.BlueXlink) {
        return plugins.BlueXlink as BlueXlinkPluginInterface
      }
    }
  } catch {
    // 非原生环境（浏览器开发）
  }
  return null
}

// ===================== Mock Bridge =====================

function createMockBridge(): BlueXlinkPluginInterface {
  let statusListener: ((data: { status: string }) => void) | null = null
  let connected = false

  return {
    init: async (options) => {
      console.log('[BlueXlink Bridge Mock] init:', options)
      return { success: true, message: 'SDK initialized (mock)' }
    },
    connect: async () => {
      console.log('[BlueXlink Bridge Mock] connecting...')
      await new Promise(r => setTimeout(r, 500))
      connected = true
      statusListener?.({ status: 'connected' })
      return { success: true, status: 'connected' }
    },
    disconnect: async () => {
      connected = false
      statusListener?.({ status: 'disconnected' })
      return { success: true }
    },
    send: async () => {
      if (!connected) return { success: false, error: 'Not connected' }
      return { success: true, message: 'sent (mock)' }
    },
    getStatus: async () => {
      return { initialized: true, connected }
    },
    addListener: (event, callback) => {
      if (event === 'connectionStatusChange') {
        statusListener = callback as typeof statusListener
      }
    },
    removeAllListeners: () => {
      statusListener = null
    },
  }
}

// ===================== 对外 API =====================

class BridgeError extends Error {
  diagnostics?: WatchSyncDiagnostics

  constructor(message: string, diagnostics?: WatchSyncDiagnostics) {
    super(message)
    this.diagnostics = diagnostics
  }
}

class BlueXlinkBridge {
  private plugin: BlueXlinkPluginInterface
  private isMock: boolean
  private messageHandler: ((msg: SyncMessage) => void) | null = null
  private statusHandler: ((status: string, detail: SyncStatusDetail) => void) | null = null
  private listenersBound = false
  private lastDiagnostics: WatchSyncDiagnostics | undefined

  constructor() {
    const native = getPlugin()
    if (native) {
      this.plugin = native
      this.isMock = false
    } else {
      this.plugin = createMockBridge()
      this.isMock = true
    }
  }

  get isAvailable(): boolean {
    return !this.isMock
  }

  getDiagnostics(): WatchSyncDiagnostics | undefined {
    return this.lastDiagnostics
  }

  private ensureListenersBound(): void {
    if (this.listenersBound) return
    this.listenersBound = true
    this.plugin.addListener('messageReceived', (data) => {
      const msg = unwrapIncomingMessage(data?.data)
      if (msg) this.messageHandler?.(msg)
    })
    this.plugin.addListener('connectionStatusChange', (data) => {
      if (data.diagnostics) {
        this.lastDiagnostics = data.diagnostics
      }
      this.statusHandler?.(data.status, {
        diagnostics: data.diagnostics ?? this.lastDiagnostics,
      })
    })
  }

  async init(packageName: string, encryStr?: string): Promise<void> {
    const result = await this.plugin.init({
      package: packageName,
      encryStr: encryStr || undefined,
    })
    if (result.diagnostics) {
      this.lastDiagnostics = result.diagnostics
    }
    if (!result.success) throw new BridgeError(result.error || 'Init failed', result.diagnostics)
  }

  async connect(): Promise<string> {
    this.ensureListenersBound()
    const result = await this.plugin.connect()
    if (result.diagnostics) {
      this.lastDiagnostics = result.diagnostics
    }
    if (!result.success) throw new BridgeError(result.error || 'Connect failed', result.diagnostics)
    return result.status || 'connecting'
  }

  async disconnect(): Promise<void> {
    await this.plugin.disconnect()
  }

  async send(data: SyncMessage): Promise<void> {
    const result = await this.plugin.send(data as unknown as Record<string, unknown>)
    if (result.diagnostics) {
      this.lastDiagnostics = result.diagnostics
    }
    if (!result.success) throw new BridgeError(result.error || 'Send failed', result.diagnostics)
  }

  async sendRequest(data: SyncMessage): Promise<{
    success: boolean
    code?: number
    responseData?: string
    error?: string
    diagnostics?: WatchSyncDiagnostics
  }> {
    if (!this.plugin.sendRequest) {
      await this.send(data)
      return { success: true, code: 0 }
    }
    const result = await this.plugin.sendRequest(data as unknown as Record<string, unknown>)
    if (result.diagnostics) {
      this.lastDiagnostics = result.diagnostics
    }
    return result
  }

  async getStatus(): Promise<{ initialized: boolean; connected: boolean; diagnostics?: WatchSyncDiagnostics }> {
    const result = await this.plugin.getStatus()
    if (result.diagnostics) {
      this.lastDiagnostics = result.diagnostics
    }
    return result
  }

  onMessage(callback: (msg: SyncMessage) => void): void {
    this.messageHandler = callback
    this.ensureListenersBound()
  }

  onStatusChange(callback: (status: string, detail: SyncStatusDetail) => void): void {
    this.statusHandler = callback
    this.ensureListenersBound()
  }

  cleanup(): void {
    this.messageHandler = null
    this.statusHandler = null
    this.listenersBound = false
    this.plugin.removeAllListeners()
  }
}

export const blueXlinkBridge = new BlueXlinkBridge()
