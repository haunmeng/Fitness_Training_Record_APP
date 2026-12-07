export const SURFACE_MODES = [
  { id: 'dark', name: '经典暗夜', desc: '柔和深灰层次' },
  { id: 'tinted', name: '氛围融色', desc: '底色融入主题色调' },
  { id: 'oled', name: '纯黑省电', desc: 'OLED 极致纯黑' },
  { id: 'light', name: '清爽浅色', desc: '明亮日间场馆' },
] as const

export type SurfaceMode = typeof SURFACE_MODES[number]['id']

export interface AppThemePreset {
  id: string
  name: string
  description: string
  accent: string
  accent2: string
  lightAccent: string
  lightAccent2: string
}

export const APP_THEMES = [
  {
    id: 'green',
    name: '活力绿',
    description: '清新、生命力',
    accent: '#4ade80',
    accent2: '#22c55e',
    lightAccent: '#16a34a',
    lightAccent2: '#15803d',
  },
  {
    id: 'lime',
    name: '电光青柠',
    description: '犀利、机能运动风',
    accent: '#a3e635',
    accent2: '#84cc16',
    lightAccent: '#65a30d',
    lightAccent2: '#4d7c0f',
  },
  {
    id: 'teal',
    name: '极光青',
    description: '通透、有氧呼吸感',
    accent: '#2dd4bf',
    accent2: '#14b8a6',
    lightAccent: '#0d9488',
    lightAccent2: '#0f766e',
  },
  {
    id: 'blue',
    name: '海洋蓝',
    description: '冷静、专注训练',
    accent: '#38bdf8',
    accent2: '#0ea5e9',
    lightAccent: '#0284c7',
    lightAccent2: '#0369a1',
  },
  {
    id: 'crimson',
    name: '赤焰红',
    description: '热血、极限爆发',
    accent: '#fb7185',
    accent2: '#f43f5e',
    lightAccent: '#e11d48',
    lightAccent2: '#be123c',
  },
  {
    id: 'orange',
    name: '日落橙',
    description: '热情、充满动感',
    accent: '#fb923c',
    accent2: '#f97316',
    lightAccent: '#ea580c',
    lightAccent2: '#c2410c',
  },
  {
    id: 'amber',
    name: '黑曜金',
    description: '硬核、冠军荣耀',
    accent: '#fbbf24',
    accent2: '#f59e0b',
    lightAccent: '#d97706',
    lightAccent2: '#b45309',
  },
  {
    id: 'violet',
    name: '暮光紫',
    description: '神秘、个性鲜明',
    accent: '#a78bfa',
    accent2: '#8b5cf6',
    lightAccent: '#7c3aed',
    lightAccent2: '#6d28d9',
  },
  {
    id: 'pink',
    name: '霓虹粉',
    description: '轻盈、元气多巴胺',
    accent: '#f472b6',
    accent2: '#ec4899',
    lightAccent: '#db2777',
    lightAccent2: '#be185d',
  },
  {
    id: 'slate',
    name: '钛金银',
    description: '极简、冷冽机械感',
    accent: '#cbd5e1',
    accent2: '#94a3b8',
    lightAccent: '#334155',
    lightAccent2: '#1e293b',
  },
] as const

export type PresetThemeId = typeof APP_THEMES[number]['id']
export type ThemeId = PresetThemeId | 'custom'

export const CUSTOM_TAG_PALETTE = [
  '#4ade80', '#a3e635', '#2dd4bf', '#38bdf8',
  '#60a5fa', '#a78bfa', '#e879f9', '#f472b6',
  '#fb7185', '#fb923c', '#fbbf24', '#94a3b8',
] as const

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const cleaned = hex.replace('#', '').trim()
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return null
  return {
    r: parseInt(cleaned.slice(0, 2), 16),
    g: parseInt(cleaned.slice(2, 4), 16),
    b: parseInt(cleaned.slice(4, 6), 16),
  }
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)))
  return `#${[clamp(r), clamp(g), clamp(b)].map(v => v.toString(16).padStart(2, '0')).join('')}`
}

export function mixHex(baseHex: string, targetHex: string, ratio: number): string {
  const a = hexToRgb(baseHex)
  const b = hexToRgb(targetHex)
  if (!a || !b) return baseHex
  const t = Math.max(0, Math.min(1, ratio))
  return rgbToHex(
    a.r + (b.r - a.r) * t,
    a.g + (b.g - a.g) * t,
    a.b + (b.b - a.b) * t,
  )
}

/** 根据背景强调色亮度自动返回清晰可读的按钮文字颜色 */
export function getContrastTextHex(bgHex: string): string {
  const rgb = hexToRgb(bgHex)
  if (!rgb) return '#09090b'
  // 相对视觉亮度公式
  const yiq = (rgb.r * 299 + rgb.g * 587 + rgb.b * 114) / 1000
  return yiq >= 150 ? '#09090b' : '#ffffff'
}
