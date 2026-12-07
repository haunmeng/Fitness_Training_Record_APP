// 预设标签（训练部位 / 动作类型）
export const EXERCISE_TAGS = [
  '胸部', '背部', '腿部', '肩部', '手臂', '核心',
  '有氧', '力量', '拉伸', 'HIIT',
] as const

export type ExerciseTag = typeof EXERCISE_TAGS[number]

export const EXERCISE_TAG_ALL = '全部'
export const EXERCISE_TAG_UNCATEGORIZED = '未分类'

/**
 * 动作记录维度：
 * - 'weight_reps': 负重 × 次数（默认）
 * - 'reps_only': 纯次数（如俯卧撑、徒手引体）
 * - 'duration': 纯计时秒数（如平板支撑、拉伸）
 * - 'cardio': 有氧时长（分钟）+ 距离（km）
 */
export type RecordType = 'weight_reps' | 'reps_only' | 'duration' | 'cardio'

/**
 * 重量阻力类型（当 recordType === 'weight_reps' 时有效）：
 * - 'normal': 常规负重器械/自由重量（重量越重越吃力）
 * - 'assisted': 辅助配重器械，如辅助引体向上（配重越重越轻松，越轻越吃力）
 */
export type WeightType = 'normal' | 'assisted'

/**
 * 训练组标记：
 * - 'normal': 正式组（默认）
 * - 'warmup': 热身组（不计入 PR 刷新）
 * - 'failure': 力竭组
 */
export type SetTag = 'normal' | 'warmup' | 'failure'

export function normalizeExerciseTags(tags?: readonly string[] | null): string[] {
  return [...new Set((tags ?? []).map(tag => tag.trim()).filter(Boolean))]
}

export function getRecordType(exercise?: { recordType?: RecordType } | null): RecordType {
  return exercise?.recordType ?? 'weight_reps'
}

export function formatDurationSecondsCompact(totalSeconds: number): string {
  const sec = Math.max(0, Math.round(totalSeconds))
  if (sec < 60) return `${sec}秒`
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return s > 0 ? `${m}分${s}秒` : `${m}分`
}

export function formatSetMetrics(
  set: { weight: number; reps: number },
  recordType: RecordType = 'weight_reps',
): string {
  switch (recordType) {
    case 'reps_only':
      return `${set.reps} 次`
    case 'duration':
      return formatDurationSecondsCompact(set.reps)
    case 'cardio':
      return set.weight > 0 ? `${set.reps}分 · ${set.weight}km` : `${set.reps} 分钟`
    case 'weight_reps':
    default:
      return `${set.weight}kg × ${set.reps}`
  }
}

export function computeSetVolumeKg(
  set: { weight: number; reps: number; completed?: boolean },
  recordType: RecordType = 'weight_reps',
): number {
  if (set.completed === false || recordType !== 'weight_reps') return 0
  return Math.max(0, set.weight * set.reps)
}

export interface Exercise {
  id?: number;
  name: string;
  tags?: string[];
  recordType?: RecordType;
  weightType?: WeightType;
  restSeconds?: number;
  maxWeight?: number;
  maxReps?: number;
  maxSets?: number;
  workingWeight?: number;
  workingReps?: number;
  workingSets?: number;
  createdAt: Date;
}

export interface CustomExerciseTag {
  id?: number;
  name: string;
  color: string;
  createdAt: Date;
}

export interface WorkoutTemplate {
  id?: number;
  name: string;
  exerciseIds: number[];
  createdAt: Date;
}

export interface WorkoutSession {
  id?: number;
  date: Date;
  completed: boolean;
  note?: string;
  durationSeconds?: number;
  plannedExerciseIds?: number[];
}

export interface WorkoutSet {
  id?: number;
  sessionId: number;
  exerciseId: number;
  setNumber: number;
  weight: number;
  reps: number;
  completed: boolean;
  setTag?: SetTag;
}

export interface BodyMetric {
  id?: number;
  date: Date;
  weightKg: number;
  bodyFat?: number;
  note?: string;
}

// For display during active workout
export interface ActiveExercise {
  exercise: Exercise;
  sets: ActiveSet[];
}

export interface ActiveSet {
  id?: number;
  setNumber: number;
  weight: number;
  reps: number;
  completed: boolean;
  setTag?: SetTag;
}

export interface PrAchievement {
  exerciseId: number;
  exerciseName: string;
  weight: number;
  reps: number;
  recordType: RecordType;
  weightType: WeightType;
}
