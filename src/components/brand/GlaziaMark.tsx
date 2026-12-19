import { useId } from 'react'
import {
  G_BAR,
  G_BODY,
  G_SPINE,
  G_SPINE_BODY,
  MARK_RATIO,
  MARK_VIEWBOX,
  PANE_BACK,
  PANE_BACK_EDGE,
  PANE_FRONT,
  PANE_FRONT_EDGE,
  PANE_FRONT_GLOW,
} from './geometry'

export type MarkMotion = 'none' | 'assemble' | 'process' | 'confirm' | 'idle'

type GlaziaMarkProps = {
  /** Altura em px; a largura segue a proporção do símbolo. */
  size?: number
  /**
   * none → estático · assemble → montagem (loading inicial)
   * process → luz percorrendo o G · confirm → barra fecha a letra
   * idle → só contorno, para estados vazios
   */
  motion?: MarkMotion
  /** Na montagem, segue em processamento enquanto o componente existir. */
  loop?: boolean
  /** Texto para leitores de tela. Sem texto, o símbolo é decorativo. */
  label?: string
  className?: string
}

/**
 * Símbolo Glazia vetorial e animável. Nas telas a logo continua sendo o PNG
 * oficial (BrandLogo); este componente existe para a linguagem de movimento.
 */
export function GlaziaMark({
  size = 48,
  motion = 'none',
  loop = false,
  label,
  className = '',
}: GlaziaMarkProps) {
  const raw = useId()
  const id = `gm${raw.replace(/[^a-zA-Z0-9_-]/g, '')}`
  const outline = motion === 'idle'
  const width = Math.round(size * MARK_RATIO)

  return (
    <svg
      className={`gm ${className}`.trim()}
      data-motion={motion}
      data-loop={loop || undefined}
      viewBox={MARK_VIEWBOX}
      width={width}
      height={size}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      {!outline && (
        <defs>
          <linearGradient id={`${id}-back`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="gm-stop-back-1" />
            <stop offset="1" className="gm-stop-back-2" />
          </linearGradient>
          <linearGradient id={`${id}-front`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="gm-stop-front-1" />
            <stop offset="1" className="gm-stop-front-2" />
          </linearGradient>
          <linearGradient id={`${id}-glow`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="gm-stop-glow-1" />
            <stop offset="1" className="gm-stop-glow-2" />
          </linearGradient>
          <linearGradient id={`${id}-g`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="gm-stop-g-1" />
            <stop offset="1" className="gm-stop-g-2" />
          </linearGradient>
          <linearGradient id={`${id}-sheen`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="gm-stop-sheen-0" />
            <stop offset="0.5" className="gm-stop-sheen-1" />
            <stop offset="1" className="gm-stop-sheen-0" />
          </linearGradient>
          <clipPath id={`${id}-panes`}>
            <path d={PANE_BACK} />
            <path d={PANE_FRONT} />
          </clipPath>
          <clipPath id={`${id}-glyph`}>
            <path d={G_BODY} />
            <rect {...G_BAR} />
          </clipPath>
          <mask id={`${id}-write`} maskUnits="userSpaceOnUse">
            <path
              className="gm-write"
              d={G_SPINE_BODY}
              pathLength={100}
              fill="none"
              stroke="#fff"
              strokeWidth={96}
              strokeLinejoin="miter"
            />
          </mask>
        </defs>
      )}

      {outline ? (
        <g className="gm-outline" fill="none">
          <path className="gm-pane gm-pane-back" d={PANE_BACK} />
          <path className="gm-pane gm-pane-front" d={PANE_FRONT} />
          <path className="gm-g-body" d={G_BODY} />
          <rect className="gm-g-bar" {...G_BAR} />
          {/* Um reflexo corre uma vez pela aresta do vidro ao montar. */}
          <path
            className="gm-glint"
            d={PANE_FRONT_EDGE}
            pathLength={100}
          />
        </g>
      ) : (
        <g className="gm-art">
          <g className="gm-pane gm-pane-back">
            <path d={PANE_BACK} fill={`url(#${id}-back)`} />
            <path className="gm-edge" d={PANE_BACK_EDGE} />
          </g>

          <g className="gm-g">
            <path
              className="gm-g-body"
              d={G_BODY}
              fill={`url(#${id}-g)`}
              mask={motion === 'assemble' ? `url(#${id}-write)` : undefined}
            />
            <rect className="gm-g-bar" {...G_BAR} fill={`url(#${id}-g)`} />
          </g>

          {/* Vidro da frente: multiplica o que está atrás e recebe luz quente. */}
          <g className="gm-pane gm-pane-front">
            <path
              className="gm-pane-tint"
              d={PANE_FRONT}
              fill={`url(#${id}-front)`}
            />
            <path d={PANE_FRONT_GLOW} fill={`url(#${id}-glow)`} />
            <path className="gm-edge" d={PANE_FRONT_EDGE} />
          </g>

          {motion !== 'none' && (
            <>
              <g clipPath={`url(#${id}-glyph)`} className="gm-trace-wrap">
                <path
                  className="gm-trace"
                  d={G_SPINE}
                  pathLength={100}
                  fill="none"
                  strokeWidth={90}
                />
              </g>
              <g clipPath={`url(#${id}-panes)`}>
                <g transform="rotate(-32 140 250)">
                  <rect
                    className="gm-sheen"
                    x={-200}
                    y={-140}
                    width={700}
                    height={70}
                    fill={`url(#${id}-sheen)`}
                  />
                </g>
              </g>
            </>
          )}
        </g>
      )}
    </svg>
  )
}
