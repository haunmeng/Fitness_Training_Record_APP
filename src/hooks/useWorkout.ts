import { useContext } from 'react'
import { WorkoutContext } from '../contexts/WorkoutContext'

export function useWorkout() {
  const context = useContext(WorkoutContext)
  if (!context) {
    throw new Error('useWorkout 必须在 WorkoutProvider 内使用')
  }
  return context
}
