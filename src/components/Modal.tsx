import { type ReactNode, useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { registerModalClose } from '../services/back-navigation'

interface ModalProps {
  open: boolean
  onClose: () => void
  title?: string
  children: ReactNode
}

export default function Modal({ open, onClose, title, children }: ModalProps) {
  const onCloseRef = useRef(onClose)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!open) {
      document.body.style.overflow = ''
      return
    }
    document.body.style.overflow = 'hidden'
    const unregister = registerModalClose(() => onCloseRef.current())
    return () => {
      unregister()
      document.body.style.overflow = ''
    }
  }, [open])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        onClick={onClose}
      />

      {/* Modal content: use 85dvh so mobile virtual keyboard won't clip bottom buttons */}
      <div
        className="relative w-full md:max-w-md bg-surface rounded-t-2xl md:rounded-2xl shadow-2xl animate-slideUp flex flex-col overflow-hidden"
        style={{
          maxHeight: '85dvh',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        }}
      >
        {/* Header */}
        {title && (
          <div className="flex items-center justify-between px-5 py-4 border-b border-border flex-shrink-0">
            <h3 className="text-lg font-semibold text-text">{title}</h3>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-surface2 transition-colors"
              aria-label="关闭弹窗"
            >
              <X size={18} className="text-text2" />
            </button>
          </div>
        )}

        {/* Body */}
        <div className="overflow-y-auto p-5">
          {children}
        </div>
      </div>

      <style>{`
        @keyframes slideUp {
          from { transform: translateY(100%); }
          to { transform: translateY(0); }
        }
        .animate-slideUp {
          animation: slideUp 0.22s ease-out;
        }
        @media (min-width: 768px) {
          @keyframes slideUp {
            from { transform: translateY(20px); opacity: 0; }
            to { transform: translateY(0); opacity: 1; }
          }
        }
      `}</style>
    </div>
  )
}
