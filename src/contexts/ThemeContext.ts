import { createContext } from 'react'
import type { SurfaceMode, ThemeId } from './ThemeConfig'

export interface ThemeContextValue {
  themeId: ThemeId
  surfaceMode: SurfaceMode
  customColor: string
  setTheme: (themeId: ThemeId) => void
  setSurfaceMode: (mode: SurfaceMode) => void
  setCustomColor: (hex: string) => void
}

export const ThemeContext = createContext<ThemeContextValue | null>(null)
