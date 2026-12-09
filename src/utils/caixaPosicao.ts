import type { FluxoCaixaMensal } from '../types'

export function temPosicaoCaixa(
  fluxo: FluxoCaixaMensal | null | undefined,
): boolean {
  return fluxo?.saldoCaixaInicial != null && fluxo.posicaoCaixa != null
}

export function valorCaixaExibido(
  fluxo: FluxoCaixaMensal | null | undefined,
): number {
  if (temPosicaoCaixa(fluxo)) return fluxo!.posicaoCaixa ?? 0
  return fluxo?.saldoRealizado ?? fluxo?.saldoPrevisto ?? 0
}

export function caixaExibidoPositivo(
  fluxo: FluxoCaixaMensal | null | undefined,
): boolean {
  if (temPosicaoCaixa(fluxo)) return (fluxo?.posicaoCaixa ?? 0) >= 0
  return Boolean(
    fluxo?.caixaPositivoRealizado ?? fluxo?.caixaPositivoPrevisto,
  )
}
