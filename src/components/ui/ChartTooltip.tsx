import { formatCurrency } from '../../utils/format'

type Item = {
  name?: string
  value?: number | string
  color?: string
  payload?: { fill?: string }
}

/**
 * Tooltip único dos gráficos: vidro, rótulos em tinta de texto, a cor só no
 * marcador ao lado. Valores em algarismos de largura fixa.
 */
export function ChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean
  payload?: Item[]
  label?: string | number
}) {
  if (!active || !payload?.length) return null
  return (
    <div className="chart-tooltip">
      {label !== undefined && label !== '' && (
        <div className="chart-tooltip-title">{label}</div>
      )}
      {payload.map((item, i) => (
        <div className="chart-tooltip-row" key={`${item.name}-${i}`}>
          <span>
            <i
              className="chart-tooltip-swatch"
              style={{ background: item.payload?.fill || item.color }}
            />
            {item.name}
          </span>
          <strong>
            {typeof item.value === 'number' ? formatCurrency(item.value) : item.value}
          </strong>
        </div>
      ))}
    </div>
  )
}
