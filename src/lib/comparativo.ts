/** Mês anterior de um 'YYYY-MM'. */
export function mesAnterior(mes: string): string {
  const [ano, m] = mes.split('-').map(Number)
  const data = new Date(Date.UTC(ano, m - 2, 1))
  return `${data.getUTCFullYear()}-${String(data.getUTCMonth() + 1).padStart(2, '0')}`
}

/**
 * Variação percentual entre dois valores. Sem base comparável (anterior zero
 * ou ausente) devolve null: o card mostra só o valor.
 */
export function variacaoPercentual(
  atual: number | null | undefined,
  anterior: number | null | undefined,
): number | null {
  if (atual == null || anterior == null) return null
  if (Math.abs(anterior) < 0.005) return null
  return ((atual - anterior) / Math.abs(anterior)) * 100
}
