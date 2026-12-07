import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  APP_THEMES,
  SURFACE_MODES,
  getContrastTextHex,
  mixHex,
  type SurfaceMode,
  type ThemeId,
} from './ThemeConfig'
import { ThemeContext } from './ThemeContext'
import { syncNativeSystemBars } from '../services/app-native-bridge'

const THEME_STORAGE_KEY = 'fitness-theme'
const SURFACE_STORAGE_KEY = 'fitness-surface-mode'
const CUSTOM_COLOR_STORAGE_KEY = 'fitness-custom-color'

function isThemeId(value: string | null): value is ThemeId {
  if (value === 'custom') return true
  return APP_THEMES.some(theme => theme.id === value)
}

function isSurfaceMode(value: string | null): value is SurfaceMode {
  return SURFACE_MODES.some(mode => mode.id === value)
}

function isValidHex(value: string | null): value is string {
  return Boolean(value && /^#[0-9a-fA-F]{6}$/.test(value))
}

interface PaletteTokens {
  bg: string
  surface: string
  surface2: string
  border: string
  text: string
  text2: string
  text3: string
  accent: string
  accent2: string
  onAccent: string
  danger: string
  warn: string
}

function resolvePalette(
  themeId: ThemeId,
  surfaceMode: SurfaceMode,
  customColor: string,
): PaletteTokens {
  const preset = APP_THEMES.find(item => item.id === themeId) ?? APP_THEMES[0]
  const isLight = surfaceMode === 'light'

  let accent: string
  let accent2: string
  if (themeId === 'custom') {
    accent = isLight ? mixHex(customColor, '#000000', 0.12) : customColor
    accent2 = mixHex(accent, '#000000', 0.16)
  } else {
    accent = isLight ? preset.lightAccent : preset.accent
    accent2 = isLight ? preset.lightAccent2 : preset.accent2
  }

  const onAccent = getContrastTextHex(accent)

  if (surfaceMode === 'light') {
    return {
      bg: '#f4f6f9',
      surface: '#ffffff',
      surface2: '#edf0f5',
      border: '#dde2ea',
      text: '#111827',
      text2: '#4b5563',
      text3: '#6b7280',
      accent,
      accent2,
      onAccent,
      danger: '#dc2626',
      warn: '#d97706',
    }
  }

  if (surfaceMode === 'oled') {
    return {
      bg: '#000000',
      surface: '#0c0c0e',
      surface2: '#18181b',
      border: '#27272a',
      text: '#f4f4f5',
      text2: '#a1a1aa',
      text3: '#71717a',
      accent,
      accent2,
      onAccent,
      danger: '#ef4444',
      warn: '#f59e0b',
    }
  }

  if (surfaceMode === 'tinted') {
    const rawAccent = themeId === 'custom' ? customColor : preset.accent
    return {
      bg: mixHex('#0c0d10', rawAccent, 0.08),
      surface: mixHex('#16181d', rawAccent, 0.10),
      surface2: mixHex('#21242c', rawAccent, 0.12),
      border: mixHex('#2e323d', rawAccent, 0.16),
      text: '#f3f4f6',
      text2: mixHex('#9ca3af', rawAccent, 0.14),
      text3: mixHex('#6b7280', rawAccent, 0.12),
      accent,
      accent2,
      onAccent,
      danger: '#f43f5e',
      warn: '#f59e0b',
    }
  }

  // 默认经典暗夜模式 ('dark')
  return {
    bg: '#0f0f0f',
    surface: '#1a1a1a',
    surface2: '#252525',
    border: '#333333',
    text: '#f0f0f0',
    text2: '#a0a0a0',
    text3: '#707070',
    accent,
    accent2,
    onAccent,
    danger: '#ef4444',
    warn: '#f59e0b',
  }
}

function applyPaletteToDocument(tokens: PaletteTokens, isLight: boolean) {
  const root = document.documentElement
  root.style.setProperty('--color-bg', tokens.bg)
  root.style.setProperty('--color-surface', tokens.surface)
  root.style.setProperty('--color-surface2', tokens.surface2)
  root.style.setProperty('--color-border', tokens.border)
  root.style.setProperty('--color-text', tokens.text)
  root.style.setProperty('--color-text2', tokens.text2)
  root.style.setProperty('--color-text3', tokens.text3)
  root.style.setProperty('--color-accent', tokens.accent)
  root.style.setProperty('--color-accent2', tokens.accent2)
  root.style.setProperty('--color-on-accent', tokens.onAccent)
  root.style.setProperty('--color-danger', tokens.danger)
  root.style.setProperty('--color-warn', tokens.warn)
  root.style.colorScheme = isLight ? 'light' : 'dark'

  const metaTheme = document.querySelector('meta[name="theme-color"]')
  if (metaTheme) {
    metaTheme.setAttribute('content', tokens.surface)
  }

  void syncNativeSystemBars(tokens.bg, tokens.surface, isLight)
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [themeId, setThemeId] = useState<ThemeId>(() => {
    const stored = localStorage.getItem(THEME_STORAGE_KEY)
    return isThemeId(stored) ? stored : 'green'
  })

  const [surfaceMode, setSurfaceMode] = useState<SurfaceMode>(() => {
    const stored = localStorage.getItem(SURFACE_STORAGE_KEY)
    return isSurfaceMode(stored) ? stored : 'dark'
  })

  const [customColor, setCustomColorState] = useState<string>(() => {
    const stored = localStorage.getItem(CUSTOM_COLOR_STORAGE_KEY)
    return isValidHex(stored) ? stored : '#38bdf8'
  })

  const setCustomColor = (hex: string) => {
    if (!isValidHex(hex)) return
    setCustomColorState(hex)
    setThemeId('custom')
  }

  useEffect(() => {
    const tokens = resolvePalette(themeId, surfaceMode, customColor)
    applyPaletteToDocument(tokens, surfaceMode === 'light')
    try {
      localStorage.setItem(THEME_STORAGE_KEY, themeId)
      localStorage.setItem(SURFACE_STORAGE_KEY, surfaceMode)
      localStorage.setItem(CUSTOM_COLOR_STORAGE_KEY, customColor)
    } catch {
      // localStorage 不可写时忽略
    }
  }, [customColor, surfaceMode, themeId])

  const value = useMemo(
    () => ({
      themeId,
      surfaceMode,
      customColor,
      setTheme: setThemeId,
      setSurfaceMode,
      setCustomColor,
    }),
    [customColor, surfaceMode, themeId],
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}
