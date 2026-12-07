type RouteBackHandler = () => 'handled' | 'root'
type ExitHintListener = (visible: boolean) => void

interface ModalEntry {
  id: symbol
  close: () => void
}

declare global {
  interface Window {
    __handleAppBack?: () => 'handled' | 'exit'
  }
}

const modalStack: ModalEntry[] = []
let routeBackHandler: RouteBackHandler | null = null
let exitHintListener: ExitHintListener | null = null
let lastRootBackMs = 0
let exitHintTimer: ReturnType<typeof setTimeout> | null = null
let initialized = false

function notifyExitHint(visible: boolean) {
  exitHintListener?.(visible)
}

export function closeTopModal(): boolean {
  const top = modalStack.pop()
  if (!top) return false
  top.close()
  return true
}

export function handleAppBack(): 'handled' | 'exit' {
  // 1. 优先关闭最顶层打开的弹窗（支持多层嵌套弹窗）
  if (closeTopModal()) {
    return 'handled'
  }

  // 2. 子页面返回首页
  if (routeBackHandler) {
    const res = routeBackHandler()
    if (res === 'handled') {
      return 'handled'
    }
  }

  // 3. 已在首页：2 秒内二次返回才真正退出应用
  const now = Date.now()
  if (now - lastRootBackMs < 2000) {
    if (exitHintTimer) clearTimeout(exitHintTimer)
    notifyExitHint(false)
    return 'exit'
  }

  lastRootBackMs = now
  notifyExitHint(true)
  if (exitHintTimer) clearTimeout(exitHintTimer)
  exitHintTimer = setTimeout(() => {
    notifyExitHint(false)
  }, 2000)
  return 'handled'
}

function ensureInitialized() {
  if (initialized || typeof window === 'undefined') return
  initialized = true

  window.__handleAppBack = handleAppBack

  window.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape' && modalStack.length > 0) {
      event.preventDefault()
      closeTopModal()
    }
  })
}

export function registerModalClose(close: () => void): () => void {
  ensureInitialized()
  const id = Symbol('modal')
  modalStack.push({ id, close })
  return () => {
    const idx = modalStack.findIndex(entry => entry.id === id)
    if (idx !== -1) {
      modalStack.splice(idx, 1)
    }
  }
}

export function registerRouteBackHandler(handler: RouteBackHandler): () => void {
  ensureInitialized()
  routeBackHandler = handler
  return () => {
    if (routeBackHandler === handler) {
      routeBackHandler = null
    }
  }
}

export function subscribeExitHint(listener: ExitHintListener): () => void {
  ensureInitialized()
  exitHintListener = listener
  return () => {
    if (exitHintListener === listener) {
      exitHintListener = null
    }
  }
}
