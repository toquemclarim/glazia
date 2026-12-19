import type { MetodoEstoque } from '../types'

export const NOME_METODO: Record<MetodoEstoque, string> = {
  MEDIO: 'Preço médio',
  PEPS: 'Ordem de compra (PEPS)',
}

/** Aceita "1.666,67" (padrão brasileiro) e "1666.67". */
export function paraNumero(texto: string): number {
  const t = texto.trim()
  if (!t) return NaN
  const normal = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t
  const n = Number(normal)
  return Number.isFinite(n) ? n : NaN
}

const numero = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 4 })

/** "12 un." / "3,5 m2" */
export function formatQtd(valor: number, unidade?: string | null): string {
  const u = (unidade ?? 'UN').toLowerCase()
  return `${numero.format(valor)} ${u === 'un' ? 'un.' : u}`
}
