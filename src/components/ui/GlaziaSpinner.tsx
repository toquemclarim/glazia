import { G_SPINE, SPINNER_BOX, SPINNER_VIEWBOX } from '../brand/geometry'

type GlaziaSpinnerProps = {
  /** Lado em px. 14–16 em botões, 24 em painéis, 48 em tela. */
  size?: number
  /** Texto lido pelo leitor de tela. Vazio = decorativo (o pai anuncia). */
  label?: string
  className?: string
}

/**
 * Indicador de processamento da Glazia: um trecho de luz percorre o traçado
 * do G sobre o trilho apagado da própria letra. Herda a cor do texto.
 */
export function GlaziaSpinner({
  size = 16,
  label,
  className = '',
}: GlaziaSpinnerProps) {
  // Traço de ~2px na tela, qualquer que seja o tamanho.
  const strokePx = size <= 18 ? 2 : size <= 32 ? 2.25 : 3
  const stroke = (strokePx * SPINNER_BOX) / size

  return (
    <span
      className={`gs ${className}`.trim()}
      role={label ? 'status' : undefined}
      aria-live={label ? 'polite' : undefined}
      style={{ width: size, height: size }}
    >
      <svg
        viewBox={SPINNER_VIEWBOX}
        width={size}
        height={size}
        aria-hidden="true"
        focusable="false"
      >
        <path
          className="gs-track"
          d={G_SPINE}
          pathLength={100}
          strokeWidth={stroke}
        />
        <path
          className="gs-runner"
          d={G_SPINE}
          pathLength={100}
          strokeWidth={stroke}
        />
      </svg>
      {label && <span className="sr-only">{label}</span>}
    </span>
  )
}
