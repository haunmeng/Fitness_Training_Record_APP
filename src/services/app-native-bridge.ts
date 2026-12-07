import { Capacitor } from '@capacitor/core'

interface AppNativePluginInterface {
  setSystemBars(options: {
    statusBarColor: string
    navBarColor: string
    isLight: boolean
  }): Promise<void>
  scheduleRestNotification(options: {
    delaySeconds: number
    title: string
    body: string
  }): Promise<{ scheduled: boolean }>
  cancelRestNotification(): Promise<void>
}

function getAppNativePlugin(): AppNativePluginInterface | null {
  if (!Capacitor.isNativePlatform()) return null
  try {
    const win = window as unknown as {
      Capacitor?: { Plugins?: { AppNative?: AppNativePluginInterface } }
    }
    return win.Capacitor?.Plugins?.AppNative ?? null
  } catch {
    return null
  }
}

export async function syncNativeSystemBars(
  statusBarColor: string,
  navBarColor: string,
  isLight: boolean,
): Promise<void> {
  const plugin = getAppNativePlugin()
  if (!plugin) return
  try {
    await plugin.setSystemBars({ statusBarColor, navBarColor, isLight })
  } catch {
    // 旧版系统或部分定制 ROM 不支持时静默降级
  }
}

export async function scheduleNativeRestNotification(
  delaySeconds: number,
  title = '组间休息结束',
  body = '休息时间到，准备开始下一组训练！',
): Promise<void> {
  const plugin = getAppNativePlugin()
  if (!plugin || delaySeconds < 2) return
  try {
    await plugin.scheduleRestNotification({
      delaySeconds: Math.round(delaySeconds),
      title,
      body,
    })
  } catch {
    // 权限未授予或插件异常时静默降级
  }
}

export async function cancelNativeRestNotification(): Promise<void> {
  const plugin = getAppNativePlugin()
  if (!plugin) return
  try {
    await plugin.cancelRestNotification()
  } catch {
    // 静默忽略
  }
}
