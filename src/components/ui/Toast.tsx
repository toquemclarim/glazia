import { AlertTriangle, Info, X, XCircle } from 'lucide-react'
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import { GlaziaMark } from '../brand/GlaziaMark'
import { ToastContext, type ToastApi, type ToastInput } from './toast-context'

type ToastItem = ToastInput & { id: number }

/**
 * Região de avisos no canto inferior direito. No sucesso, o ícone é o G em
 * modo confirmação: a barra fecha a letra.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const seq = useRef(0)

  const dismiss = useCallback((id: number) => {
    setItems((list) => list.filter((t) => t.id !== id))
  }, [])

  const show = useCallback(
    (toast: ToastInput) => {
      const id = ++seq.current
      setItems((list) => [...list.slice(-2), { ...toast, id }])
      window.setTimeout(() => dismiss(id), toast.duration ?? 4000)
    },
    [dismiss],
  )

  const api = useMemo<ToastApi>(
    () => ({
      show,
      success: (title, description) => show({ title, description, tone: 'pos' }),
      error: (title, description) =>
        show({ title, description, tone: 'neg', duration: 6000 }),
    }),
    [show],
  )

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toast-region" aria-live="polite" aria-atomic="false">
        {items.map((t) => (
          <div
            key={t.id}
            className="toast"
            data-tone={t.tone ?? 'info'}
            role={t.tone === 'neg' ? 'alert' : 'status'}
          >
            <span className="toast-icon" aria-hidden="true">
              {t.tone === 'pos' ? (
                <GlaziaMark size={20} motion="confirm" />
              ) : t.tone === 'neg' ? (
                <XCircle size={18} />
              ) : t.tone === 'warn' ? (
                <AlertTriangle size={18} />
              ) : (
                <Info size={18} />
              )}
            </span>
            <div className="toast-body">
              <strong>{t.title}</strong>
              {t.description && <span>{t.description}</span>}
            </div>
            <button
              type="button"
              className="btn-icon sm quiet"
              aria-label="Fechar aviso"
              onClick={() => dismiss(t.id)}
            >
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}
