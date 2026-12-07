export const RECORD_TYPES = {
  WEIGHT_REPS: 'weight_reps',
  REPS_ONLY: 'reps_only',
  DURATION: 'duration',
  CARDIO: 'cardio',
}

export function getRecordType(exercise) {
  if (!exercise || !exercise.recordType) return RECORD_TYPES.WEIGHT_REPS
  return exercise.recordType
}

export function normalizeTags(tags) {
  if (!Array.isArray(tags)) return []
  const seen = new Set()
  const out = []
  for (let i = 0; i < tags.length; i++) {
    const clean = typeof tags[i] === 'string' ? tags[i].trim() : ''
    if (clean && !seen.has(clean)) {
      seen.add(clean)
      out.push(clean)
    }
  }
  return out
}

export function formatDurationClock(totalSeconds) {
  const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0))
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return (m < 10 ? '0' + m : '' + m) + ':' + (s < 10 ? '0' + s : '' + s)
}

export function formatDurationCompact(totalSeconds) {
  const sec = Math.max(0, Math.round(Number(totalSeconds) || 0))
  if (sec < 60) return sec + '秒'
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return s > 0 ? m + '分' + s + '秒' : m + '分'
}

export function formatSetMetrics(set, recordType) {
  const type = recordType || RECORD_TYPES.WEIGHT_REPS
  const weight = Number(set && set.weight) || 0
  const reps = Number(set && set.reps) || 0
  switch (type) {
    case RECORD_TYPES.REPS_ONLY:
      return reps + ' 次'
    case RECORD_TYPES.DURATION:
      return formatDurationCompact(reps)
    case RECORD_TYPES.CARDIO:
      return weight > 0 ? reps + '分 · ' + weight + 'km' : reps + ' 分钟'
    case RECORD_TYPES.WEIGHT_REPS:
    default:
      return weight + 'kg × ' + reps
  }
}

export function formatExerciseRef(exercise) {
  if (!exercise) return ''
  const type = getRecordType(exercise)
  const sets = exercise.workingSets || 0
  const reps = exercise.workingReps || 0
  const weight = exercise.workingWeight || 0
  switch (type) {
    case RECORD_TYPES.REPS_ONLY:
      if (!reps) return '纯次数'
      return sets ? sets + '×' + reps + '次' : reps + '次'
    case RECORD_TYPES.DURATION:
      if (!reps) return '计时'
      return sets ? sets + '×' + formatDurationCompact(reps) : formatDurationCompact(reps)
    case RECORD_TYPES.CARDIO:
      if (!reps && !weight) return '有氧'
      return weight > 0 ? reps + '分 ' + weight + 'km' : reps + '分钟'
    case RECORD_TYPES.WEIGHT_REPS:
    default:
      if (!weight && !reps) return ''
      if (sets) return weight + 'kg ' + sets + '×' + reps
      return weight + 'kg × ' + reps
  }
}

export function formatSetTagLabel(setTag) {
  if (setTag === 'warmup') return '热身'
  if (setTag === 'failure') return '力竭'
  return ''
}

export function formatRelativeDate(dateStr) {
  const d = new Date(dateStr)
  if (Number.isNaN(d.getTime())) return '未知日期'
  const now = new Date()
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const startTarget = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((startToday - startTarget) / 86400000)
  if (days === 0) return '今天'
  if (days === 1) return '昨天'
  if (days > 1 && days < 7) return days + '天前'
  return (d.getMonth() + 1) + '/' + d.getDate()
}
