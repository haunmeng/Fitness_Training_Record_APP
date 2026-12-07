import { CheckCircle2, ChevronRight, Dumbbell, Trash2 } from 'lucide-react'
import { useRef, useState, type TouchEvent } from 'react'
import { formatDurationSecondsCompact, getRecordType, type Exercise } from '../types'

interface ExerciseCardProps {
  exercise: Exercise
  onClick: () => void
  onDelete?: () => void
  selecting?: boolean
  selected?: boolean
  tagColors?: Record<string, string>
  swipeOpen?: boolean
  onSwipeOpenChange?: (open: boolean) => void
}

const SWIPE_ACTION_WIDTH = 88

export default function ExerciseCard({
  exercise,
  onClick,
  onDelete,
  selecting,
  selected,
  tagColors,
  swipeOpen,
  onSwipeOpenChange,
}: ExerciseCardProps) {
  const startPoint = useRef<{ x: number; y: number; baseOffset: number } | null>(null)
  const ignoreNextClick = useRef(false)
  const [internalOpen, setInternalOpen] = useState(false)
  const [dragOffset, setDragOffset] = useState<number | null>(null)

  const recordType = getRecordType(exercise)
  const isAssisted = recordType === 'weight_reps' && exercise.weightType === 'assisted'
  const isOpen = swipeOpen ?? internalOpen
  const setOpen = (next: boolean) => {
    if (onSwipeOpenChange) {
      onSwipeOpenChange(next)
    } else {
      setInternalOpen(next)
    }
  }

  const effectiveOffset = selecting
    ? 0
    : dragOffset ?? (isOpen ? -SWIPE_ACTION_WIDTH : 0)

  const handleTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    if (selecting || !onDelete) return
    const touch = event.touches[0]
    startPoint.current = {
      x: touch.clientX,
      y: touch.clientY,
      baseOffset: isOpen ? -SWIPE_ACTION_WIDTH : 0,
    }
  }

  const handleTouchMove = (event: TouchEvent<HTMLDivElement>) => {
    if (selecting || !startPoint.current) return
    const touch = event.touches[0]
    const horizontalDistance = touch.clientX - startPoint.current.x
    const verticalDistance = touch.clientY - startPoint.current.y
    if (dragOffset === null && Math.abs(horizontalDistance) <= Math.abs(verticalDistance)) {
      return
    }
    const nextOffset = Math.min(
      0,
      Math.max(-SWIPE_ACTION_WIDTH, startPoint.current.baseOffset + horizontalDistance),
    )
    setDragOffset(nextOffset)
  }

  const handleTouchEnd = () => {
    if (selecting || !startPoint.current) return
    if (dragOffset !== null) {
      if (Math.abs(dragOffset - startPoint.current.baseOffset) > 10) {
        ignoreNextClick.current = true
      }
      setOpen(dragOffset < -SWIPE_ACTION_WIDTH / 2)
      setDragOffset(null)
    }
    startPoint.current = null
  }

  const handleCardClick = () => {
    if (ignoreNextClick.current) {
      ignoreNextClick.current = false
      return
    }
    if (!selecting && isOpen) {
      setOpen(false)
      return
    }
    onClick()
  }

  const renderBadge = () => {
    if (recordType === 'reps_only') {
      return (
        <span className="px-1.5 py-0.5 rounded text-[10px] text-accent bg-accent/10 flex-shrink-0">
          纯次数
        </span>
      )
    }
    if (recordType === 'duration') {
      return (
        <span className="px-1.5 py-0.5 rounded text-[10px] text-accent bg-accent/10 flex-shrink-0">
          计时
        </span>
      )
    }
    if (recordType === 'cardio') {
      return (
        <span className="px-1.5 py-0.5 rounded text-[10px] text-accent bg-accent/10 flex-shrink-0">
          有氧
        </span>
      )
    }
    if (isAssisted) {
      return (
        <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-warn/15 text-warn border border-warn/30 flex-shrink-0">
          辅助·越重越轻松
        </span>
      )
    }
    return (
      <span className="px-1.5 py-0.5 rounded text-[10px] text-text3 bg-surface2 flex-shrink-0">
        越重越吃力
      </span>
    )
  }

  const renderMetricSummary = () => {
    if (recordType === 'reps_only') {
      return (
        <>
          {exercise.maxReps != null && <span>最高 {exercise.maxReps}次</span>}
          {exercise.workingReps != null && <span>目标 {exercise.workingSets ?? '-'}×{exercise.workingReps}次</span>}
        </>
      )
    }
    if (recordType === 'duration') {
      return (
        <>
          {exercise.maxReps != null && <span>最长 {formatDurationSecondsCompact(exercise.maxReps)}</span>}
          {exercise.workingReps != null && (
            <span>目标 {exercise.workingSets ?? '-'}×{formatDurationSecondsCompact(exercise.workingReps)}</span>
          )}
        </>
      )
    }
    if (recordType === 'cardio') {
      return (
        <>
          {exercise.workingReps != null && (
            <span>
              参考 {exercise.workingReps}分
              {exercise.workingWeight ? ` · ${exercise.workingWeight}km` : ''}
            </span>
          )}
        </>
      )
    }
    return (
      <>
        {exercise.maxWeight != null && (
          <span>
            {isAssisted ? '最佳辅助' : '最大'} {exercise.maxWeight}kg {exercise.maxSets}×{exercise.maxReps}
          </span>
        )}
        {exercise.workingWeight != null && (
          <span>
            {isAssisted ? '日常辅助' : '训练'} {exercise.workingWeight}kg {exercise.workingSets}×{exercise.workingReps}
          </span>
        )}
      </>
    )
  }

  return (
    <div
      className="relative overflow-hidden rounded-xl"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      onTouchMove={handleTouchMove}
    >
      {onDelete && !selecting && (
        <button
          type="button"
          onClick={() => {
            setOpen(false)
            onDelete()
          }}
          className="absolute inset-y-0 right-0 w-[88px] bg-danger text-white flex flex-col items-center justify-center gap-1 text-xs font-medium"
          aria-label={`删除${exercise.name}`}
        >
          <Trash2 size={18} />
          删除
        </button>
      )}
      <button
        type="button"
        onClick={handleCardClick}
        className={`relative z-10 w-full bg-surface border border-border rounded-xl p-4 flex items-center gap-3 active:bg-surface2 text-left ${
          dragOffset === null ? 'transition-transform duration-200 ease-out' : ''
        }`}
        style={{ transform: `translateX(${effectiveOffset}px)` }}
      >
        {/* Icon */}
        <div className="w-10 h-10 rounded-lg bg-accent/10 flex items-center justify-center flex-shrink-0">
          <Dumbbell size={20} className="text-accent" />
        </div>

        {/* Info */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <h4 className="font-medium text-text truncate">{exercise.name}</h4>
            {renderBadge()}
          </div>

          {exercise.tags && exercise.tags.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-1.5">
              {exercise.tags.slice(0, 2).map(tag => (
                <span
                  key={tag}
                  className="px-2 py-0.5 rounded-full text-[10px] bg-accent/15 text-accent border border-accent/30"
                  style={tagColors?.[tag] ? { color: tagColors[tag], borderColor: tagColors[tag] } : undefined}
                >
                  {tag}
                </span>
              ))}
              {exercise.tags.length > 2 && (
                <span className="px-1 py-0.5 text-[10px] text-text3">+{exercise.tags.length - 2}</span>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1 text-xs text-text3">
            {renderMetricSummary()}
            {exercise.restSeconds != null && exercise.restSeconds > 0 && (
              <span>间歇 {exercise.restSeconds}s</span>
            )}
          </div>
        </div>

        {selecting ? (
          <CheckCircle2 size={21} className={selected ? 'text-accent flex-shrink-0' : 'text-text3 flex-shrink-0'} />
        ) : (
          <ChevronRight size={18} className="text-text3 flex-shrink-0" />
        )}
      </button>
    </div>
  )
}
