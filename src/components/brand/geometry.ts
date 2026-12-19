/**
 * Geometria do símbolo Glazia, decalcada de public/logo-g-mark.png (563×497).
 *
 * Medidas (px do PNG):
 * - painel de trás: topo inclinado (4,119)→(189,0), base em y=497
 * - painel da frente: topo paralelo (80,165)→(281,40)
 * - G, contorno externo: arco r=199 centrado em (404.5, 327.5); haste reta em
 *   x=205.5 até a base, canto inferior esquerdo em esquadro; bojo inferior
 *   elíptico (rx 158, ry 142) centrado em (400, 355)
 * - G, contorno interno: arco r=133 centrado em (406, 316); haste interna em
 *   x=273; bojo interno elíptico (rx 99, ry 83) centrado em (410, 360)
 * - terminal superior: corte radial a 49° acima da horizontal
 * - barra: x 428–558, y 309–352
 */

export const MARK_VIEWBOX = '0 0 563 497'
export const MARK_RATIO = 563 / 497

export const PANE_BACK = 'M4 119 L189 0 L189 497 L4 497 Z'
export const PANE_FRONT = 'M80 165 L281 40 L281 497 L80 497 Z'

/**
 * Luz do vidro da frente: o painel recortado pela diagonal x + y = 583, medida
 * no PNG (o reflexo corta a haste do G a 45°).
 */
export const PANE_FRONT_GLOW = 'M80 165 L281 40 L281 302 L86 497 L80 497 Z'

/** Arestas iluminadas dos painéis (esquerda, topo e direita). */
export const PANE_BACK_EDGE = 'M4 497 L4 119 L189 0 L189 497'
export const PANE_FRONT_EDGE = 'M80 497 L80 165 L281 40 L281 497'

export const G_BODY =
  'M535.1 177.3 A199 199 0 0 0 205.5 327.5 L205.5 497 L400 497 ' +
  'A158 142 0 0 0 558 355 L558 351 L509 351 L509 360 ' +
  'A99 83 0 0 1 410 443 L273 443 L273 316 A133 133 0 0 1 493.3 215.6 Z'

export const G_BAR = { x: 428, y: 309, width: 130, height: 43 }

/**
 * Linha central do G, do terminal até a ponta da barra: é o "trilho" dos
 * movimentos de traçado (montagem, processamento e spinner).
 */
export const G_SPINE =
  'M514 197 A166 166 0 0 0 239 322 L239 470 L405 470 ' +
  'A128 113 0 0 0 533 357 L533 330 L440 330'

/** Mesma linha, sem a barra: revela o corpo do G na montagem. */
export const G_SPINE_BODY =
  'M514 197 A166 166 0 0 0 239 322 L239 470 L405 470 ' +
  'A128 113 0 0 0 533 357 L533 344'

/** Recorte quadrado em volta do G, usado pelo spinner. */
export const SPINNER_VIEWBOX = '190 121 384 384'
export const SPINNER_BOX = 384
