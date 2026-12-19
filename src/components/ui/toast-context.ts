import { createContext, useContext } from 'react'

export type ToastTone = 'pos' | 'neg' | 'warn' | 'info'

export type ToastInput = {
  title: string
  description?: string
  tone?: ToastTone
  /** ms; padrão 4000 */
  duration?: number
}

export type ToastApi = {
  show: (toast: ToastInput) => void
  success: (title: string, description?: string) => void
  error: (title: string, description?: string) => void
}

export const ToastContext = createContext<ToastApi | null>(null)

/** Feedback rápido de operação. Fora do provider vira no-op. */
export function useToast(): ToastApi {
  return (
    useContext(ToastContext) ?? {
      show: () => undefined,
      success: () => undefined,
      error: () => undefined,
    }
  )
}
