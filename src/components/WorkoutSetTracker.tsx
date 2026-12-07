import { Check, Pencil } from 'lucide-react'
import { formatSetMetrics, type ActiveSet, type RecordType } from '../types'

interface WorkoutSetTrackerProps {
  sets: ActiveSet[]
  recordType?: RecordType
  onSelectSet: (set: ActiveSet) => void
}

export default function WorkoutSetTracker({
  sets,
  recordType = 'weight_reps',
  onSelectSet,
}: WorkoutSetTrackerProps) {
  if (sets.length === 0) return null

  return (
    <div className="flex gap-1.5 flex-wrap mt-2.5">
      {sets.map((set) => {
        const isWarmup = set.setTag === 'warmup'
        const isFailure = set.setTag === 'failure'
        const metricLabel = formatSetMetrics(set, recordType)

        return (
          <button
            key={set.id ?? set.setNumber}
            type="button"
            onClick={() => onSelectSet(set)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-mono transition-all active:scale-95 ${
              isWarmup
                ? 'bg-surface2 text-text2 border border-dashed border-border hover:border-text3'
                : isFailure
                  ? 'bg-warn/15 text-warn border border-warn/40 hover:border-warn'
                  : set.completed
                    ? 'bg-accent/15 text-accent border border-accent/35 hover:border-accent'
                    : 'bg-surface2 text-text2 border border-border'
            }`}
            aria-label={`编辑第 ${set.setNumber} 组：${metricLabel}`}
          >
            {isWarmup ? (
              <span className="px-1 rounded text-[10px] bg-border/60 text-text2 font-sans">热</span>
            ) : isFailure ? (
              <span className="px-1 rounded text-[10px] bg-warn/25 text-warn font-sans">竭</span>
            ) : set.completed ? (
              <Check size={12} className="flex-shrink-0" />
            ) : null}
            <span>
              <span className="opacity-75">#{set.setNumber}</span> {metricLabel}
            </span>
            <Pencil size={10} className="opacity-50 flex-shrink-0" />
          </button>
        )
      })}
    </div>
  )
}
