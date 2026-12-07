export const REST_TIMER_PRESETS = [60, 90, 120, 180] as const

// 正计时最大合理上限（60 分钟），防止忘记暂停导致隔天累加出几百分钟
export const MAX_STOPWATCH_MS = 60 * 60 * 1000

export type TimerMode = 'stopwatch' | 'countdown'

export interface RestTimerState {
  mode: TimerMode
  targetSeconds: number
  customSeconds: number
  running: boolean
  startedAtMs: number | null
  accumulatedMs: number
  alertedFinished: boolean
}

export const REST_TIMER_STORAGE_KEY = 'fitness-rest-timer'
export const REST_TIMER_SOUND_KEY = 'fitness-rest-timer-sound'

export const DEFAULT_REST_TIMER_STATE: RestTimerState = {
  mode: 'countdown',
  targetSeconds: 90,
  customSeconds: 75,
  running: false,
  startedAtMs: null,
  accumulatedMs: 0,
  alertedFinished: false,
}

export function loadRestTimerState(): RestTimerState {
  try {
    const raw = localStorage.getItem(REST_TIMER_STORAGE_KEY)
    if (!raw) return DEFAULT_REST_TIMER_STATE
    const parsed = JSON.parse(raw) as Partial<RestTimerState>
    const mode: TimerMode = parsed.mode === 'stopwatch' ? 'stopwatch' : 'countdown'
    const targetSeconds = typeof parsed.targetSeconds === 'number' && parsed.targetSeconds >= 5
      ? Math.min(3600, Math.round(parsed.targetSeconds))
      : 90
    const customSeconds = typeof parsed.customSeconds === 'number' && parsed.customSeconds >= 5
      ? Math.min(3600, Math.round(parsed.customSeconds))
      : 75
    let running = Boolean(parsed.running)
    let startedAtMs = running && typeof parsed.startedAtMs === 'number' ? parsed.startedAtMs : null
    let accumulatedMs = typeof parsed.accumulatedMs === 'number' && Number.isFinite(parsed.accumulatedMs)
      ? parsed.accumulatedMs
      : 0

    if (mode === 'stopwatch' && running && startedAtMs != null) {
      const totalElapsed = accumulatedMs + Math.max(0, Date.now() - startedAtMs)
      if (totalElapsed > MAX_STOPWATCH_MS) {
        running = false
        startedAtMs = null
        accumulatedMs = 0
      }
    }

    return {
      mode,
      targetSeconds,
      customSeconds,
      running: running && startedAtMs !== null,
      startedAtMs,
      accumulatedMs,
      alertedFinished: Boolean(parsed.alertedFinished),
    }
  } catch {
    return DEFAULT_REST_TIMER_STATE
  }
}

export function loadTimerSoundEnabled(): boolean {
  try {
    const raw = localStorage.getItem(REST_TIMER_SOUND_KEY)
    return raw === null ? true : raw === 'true'
  } catch {
    return true
  }
}

export function saveTimerSoundEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(REST_TIMER_SOUND_KEY, String(enabled))
  } catch {
    // 忽略存储异常
  }
}

export function triggerHaptic(pattern: number | number[] = 20) {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(pattern)
    }
  } catch {
    // 部分设备或浏览器禁用震动，静默忽略
  }
}

let sharedAudioCtx: AudioContext | null = null

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioCtx) return null
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx()
  }
  return sharedAudioCtx
}

/** 在点击按钮等用户手势内提前激活音频上下文，确保倒计时结束时可稳定发声 */
export function primeRestAudio(): void {
  try {
    const ctx = getAudioContext()
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {})
    }
  } catch {
    // 忽略音频不可用设备
  }
}

/** 使用 Web Audio 合成清脆双音提示（混音播放，不抢占或打断后台音乐） */
export function playRestEndChime(): void {
  try {
    const ctx = getAudioContext()
    if (!ctx) return
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {})
    }

    const now = ctx.currentTime
    const notes = [
      { freq: 880, start: 0, dur: 0.14 },
      { freq: 1174.66, start: 0.16, dur: 0.22 },
    ]

    for (const note of notes) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(note.freq, now + note.start)

      gain.gain.setValueAtTime(0.001, now + note.start)
      gain.gain.exponentialRampToValueAtTime(0.22, now + note.start + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.001, now + note.start + note.dur)

      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now + note.start)
      osc.stop(now + note.start + note.dur + 0.02)
    }
  } catch {
    // 忽略播放失败
  }
}
