import type { ReactNode } from 'react'
import { GlaziaMark } from '../brand/GlaziaMark'

/** Estado vazio com a marca em repouso (contorno). */
export function EmptyState({
  title,
  description,
  action,
  compact = false,
  className = '',
}: {
  title: ReactNode
  description?: ReactNode
  action?: ReactNode
  compact?: boolean
  className?: string
}) {
  return (
    <div className={`empty-state${compact ? ' compact' : ''} ${className}`.trim()}>
      <GlaziaMark size={compact ? 36 : 48} motion="idle" />
      <strong>{title}</strong>
      {description && <p>{description}</p>}
      {action}
    </div>
  )
}
