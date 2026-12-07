import { useEffect, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Home, Dumbbell, Play, History, Settings, Timer } from 'lucide-react'
import { useWorkout } from '../hooks/useWorkout'
import { registerRouteBackHandler, subscribeExitHint } from '../services/back-navigation'

const tabs = [
  { path: '/', label: '首页', icon: Home },
  { path: '/exercises', label: '项目', icon: Dumbbell },
  { path: '/workout', label: '训练', icon: Play },
  { path: '/history', label: '历史', icon: History },
  { path: '/settings', label: '设置', icon: Settings },
]

function formatMiniTimer(seconds: number) {
  const min = Math.floor(seconds / 60)
  const sec = seconds % 60
  return `${min.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`
}

export default function Layout() {
  const location = useLocation()
  const navigate = useNavigate()
  const { activeExercises, timerRunning, timerFinished, timerSeconds } = useWorkout()
  const [showExitHint, setShowExitHint] = useState(false)

  useEffect(() => {
    return registerRouteBackHandler(() => {
      if (location.pathname !== '/') {
        navigate('/', { replace: true })
        return 'handled'
      }
      return 'root'
    })
  }, [location.pathname, navigate])

  useEffect(() => {
    return subscribeExitHint(setShowExitHint)
  }, [])

  const isActive = (path: string) => {
    if (path === '/') return location.pathname === '/'
    return location.pathname.startsWith(path)
  }

  const onWorkoutTab = location.pathname.startsWith('/workout')
  const hasActiveWorkout = activeExercises.length > 0 || timerRunning || timerFinished

  return (
    <div
      className="h-full flex flex-col bg-bg"
      style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
    >
      {/* 切换到其他 Tab 时，在顶部保留精简的训练/休息计时悬浮条，点击一键回到训练页 */}
      {!onWorkoutTab && (timerRunning || timerFinished) && (
        <button
          type="button"
          onClick={() => navigate('/workout')}
          className={`mx-4 mt-2 px-3.5 py-2 rounded-xl border flex items-center justify-between text-xs font-medium transition-colors ${
            timerFinished
              ? 'bg-warn/15 border-warn/40 text-warn'
              : 'bg-accent/12 border-accent/30 text-accent'
          }`}
        >
          <span className="inline-flex items-center gap-1.5">
            <Timer size={14} />
            {timerFinished ? '组间休息已结束，点击返回继续训练' : '组间休息进行中'}
          </span>
          <span className="font-mono font-semibold">
            {timerFinished ? '返回训练 →' : `${formatMiniTimer(timerSeconds)} →`}
          </span>
        </button>
      )}

      {/* Main content */}
      <div className="flex-1 overflow-y-auto">
        <Outlet />
      </div>

      {/* Double-back to exit toast for Android */}
      {showExitHint && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-surface2/95 border border-border text-xs text-text shadow-xl pointer-events-none">
          再滑一次返回退出应用
        </div>
      )}

      {/* Bottom Navigation */}
      <nav
        className="flex-shrink-0 bg-surface border-t border-border safe-bottom"
        style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 8px), 8px)' }}
      >
        <div className="flex items-center justify-around h-14 px-2 max-w-lg mx-auto">
          {tabs.map(({ path, label, icon: Icon }) => {
            const showDot = path === '/workout' && !onWorkoutTab && hasActiveWorkout
            return (
              <button
                key={path}
                type="button"
                onClick={() => navigate(path)}
                className={`relative flex flex-col items-center justify-center gap-0.5 py-1 px-3 rounded-lg transition-colors min-w-0 ${
                  isActive(path)
                    ? 'text-accent'
                    : 'text-text3 hover:text-text2'
                }`}
              >
                <div className="relative">
                  <Icon size={22} />
                  {showDot && (
                    <span
                      className={`absolute -top-0.5 -right-1 w-2 h-2 rounded-full ${
                        timerFinished ? 'bg-warn animate-ping' : 'bg-accent'
                      }`}
                    />
                  )}
                </div>
                <span className="text-xs font-medium">{label}</span>
              </button>
            )
          })}
        </div>
      </nav>
    </div>
  )
}
