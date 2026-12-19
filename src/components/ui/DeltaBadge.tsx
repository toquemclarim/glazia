import { ArrowDownRight, ArrowRight, ArrowUpRight } from 'lucide-react'

const pct = new Intl.NumberFormat('pt-BR', {
  maximumFractionDigits: 1,
  minimumFractionDigits: 1,
  signDisplay: 'exceptZero',
})

/**
 * Variação percentual com seta. A cor diz se a mudança é boa: para custos,
 * passe invert (subir é ruim). Sem base comparável, não renderiza nada.
 */
export function DeltaBadge({
  value,
  invert = false,
  label,
}: {
  value: number | null | undefined
  invert?: boolean
  label?: string
}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  const direction = Math.abs(value) < 0.05 ? 'flat' : value > 0 ? 'up' : 'down'
  const good =
    direction === 'flat' ? 'flat' : (direction === 'up') !== invert ? 'up' : 'down'
  const Icon =
    direction === 'up' ? ArrowUpRight : direction === 'down' ? ArrowDownRight : ArrowRight
  return (
    <span className="delta">
      <span className={`kpi-delta ${good}`}>
        <Icon size={13} aria-hidden="true" />
        {pct.format(value)}%
      </span>
      {label && <span className="delta-label">{label}</span>}
    </span>
  )
}
