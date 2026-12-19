import type { ReactNode } from 'react'

export type StatusTone = 'pos' | 'neg' | 'warn' | 'info' | 'accent' | 'neutral'

/** Status com ponto de cor: recebido, vencido, em aberto, ativo… */
export function StatusBadge({
  tone = 'neutral',
  children,
  className = '',
}: {
  tone?: StatusTone
  children: ReactNode
  className?: string
}) {
  return (
    <span className={`status-badge ${className}`.trim()} data-tone={tone}>
      {children}
    </span>
  )
}
