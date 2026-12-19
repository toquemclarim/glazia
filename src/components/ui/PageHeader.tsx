import type { ReactNode } from 'react'

type PageHeaderProps = {
  /** Linha curta acima do título: módulo, período, contexto. */
  eyebrow?: ReactNode
  title: ReactNode
  description?: ReactNode
  /** Ações primárias da página, alinhadas à direita. */
  actions?: ReactNode
  className?: string
  dataTour?: string
}

/** Cabeçalho padrão das telas: título, contexto e ações. */
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  className = '',
  dataTour,
}: PageHeaderProps) {
  return (
    <header className={`page-header ${className}`.trim()} data-tour={dataTour}>
      <div className="page-header-text">
        {eyebrow && <span className="page-header-eyebrow">{eyebrow}</span>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="page-header-actions">{actions}</div>}
    </header>
  )
}
