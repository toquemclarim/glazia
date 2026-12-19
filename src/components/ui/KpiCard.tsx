import type { ReactNode } from 'react'
import { DeltaBadge } from './DeltaBadge'

type KpiTone = 'accent' | 'pos' | 'neg' | 'warn'

type KpiCardProps = {
  label: ReactNode
  value: ReactNode
  tone?: KpiTone
  /** Pinta o valor com o tom (resultado positivo/negativo). */
  tonedValue?: boolean
  /** Valor menor, para textos (ex.: nome de produto). */
  small?: boolean
  /** Variação percentual vs. período anterior; null = sem base. */
  delta?: number | null
  /** Para custos: subir é ruim. */
  invertDelta?: boolean
  deltaLabel?: string
  meta?: ReactNode
  className?: string
  dataTour?: string
}

/** Indicador financeiro: rótulo, valor, variação e contexto. */
export function KpiCard({
  label,
  value,
  tone,
  tonedValue = false,
  small = false,
  delta,
  invertDelta = false,
  deltaLabel = 'vs. mês anterior',
  meta,
  className = '',
  dataTour,
}: KpiCardProps) {
  const hasDelta = typeof delta === 'number' && Number.isFinite(delta)
  return (
    <div
      className={`glass kpi${tone ? ` ${tone}` : ''} ${className}`.trim()}
      data-tour={dataTour}
    >
      <div className="kpi-label">{label}</div>
      <div
        className={`kpi-value${small ? ' sm' : ''}${tonedValue ? ' toned' : ''}`}
      >
        {value}
      </div>
      {(hasDelta || meta) && (
        <div className="kpi-meta">
          {hasDelta && (
            <DeltaBadge value={delta} invert={invertDelta} label={deltaLabel} />
          )}
          {meta && <span>{meta}</span>}
        </div>
      )}
    </div>
  )
}
