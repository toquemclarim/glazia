import { mesComercialDaData, normalizarDiaInicio, periodoDoMes } from './periodo'

/**
 * Cadastro de custo fixo que começou num mês que já passou.
 * Espelha server/src/despesas-fixas: o servidor recalcula os vencimentos e
 * recusa a lista se ela não bater.
 */

export type InicioModo = 'agora' | 'passado' | 'futuro'

/** Resposta para um vencimento que já passou. pago null = ainda não respondeu. */
export type RespostaMes = { pago: boolean | null; data: string }

const pad = (n: number) => String(n).padStart(2, '0')

function proximoMes(mes: string): string {
  const [y, m] = mes.split('-').map(Number)
  return m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`
}

/**
 * Meses que podem ser o início: do mês do início dos registros (o primeiro
 * mês cadastrado) até o mês atual, pelo fechamento da empresa. Mais recente
 * primeiro.
 */
export function mesesDeInicio(
  analiseInicio: string | null,
  diaInicio: number,
  hoje: string,
): string[] {
  if (!analiseInicio || analiseInicio >= hoje) return []
  const dia = normalizarDiaInicio(diaInicio)
  const primeiro = mesComercialDaData(analiseInicio, dia)
  const atual = mesComercialDaData(hoje, dia)
  const meses: string[] = []
  for (let mes = primeiro; mes <= atual && meses.length < 120; mes = proximoMes(mes)) {
    meses.push(mes)
  }
  return meses.reverse()
}

/** Primeiro dia do custo quando começou no mês `mes`: nunca antes dos registros. */
export function dataInicioDoMes(
  mes: string,
  diaInicio: number,
  analiseInicio: string | null,
): string {
  const inicio = periodoDoMes(mes, diaInicio).mesInicio
  return analiseInicio && analiseInicio > inicio ? analiseInicio : inicio
}

/**
 * Vencimentos de `dataInicio` até ontem, um por mês no dia de vencimento
 * (teto 28), sem passar do término nem do início dos registros.
 * Mesmo cálculo de gerarDatasVencimento + vencimentosPassados no servidor.
 */
export function vencimentosQueJaPassaram(
  dataInicio: string,
  dataFim: string | null,
  diaVencimento: number,
  analiseInicio: string | null,
  hoje: string,
): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dataInicio)) return []
  if (!Number.isInteger(diaVencimento) || diaVencimento < 1 || diaVencimento > 28) {
    return []
  }
  let [y, m] = dataInicio.split('-').map(Number)
  const datas: string[] = []
  for (let i = 0; i < 240; i++) {
    const data = `${y}-${pad(m)}-${pad(diaVencimento)}`
    if (data >= hoje) break
    if (dataFim && data > dataFim) break
    if (data >= dataInicio && (!analiseInicio || data >= analiseInicio)) {
      datas.push(data)
    }
    m += 1
    if (m > 12) {
      m = 1
      y += 1
    }
  }
  return datas
}

/** Dias entre o vencimento e o pagamento; 0 quando pago no dia ou antes. */
export function diasDeAtraso(vencimento: string, pagamento: string): number {
  const dias = Math.round(
    (Date.parse(`${pagamento}T12:00:00Z`) - Date.parse(`${vencimento}T12:00:00Z`)) /
      86_400_000,
  )
  return Number.isFinite(dias) && dias > 0 ? dias : 0
}

/** "do dia 1 ao último dia do mês" ou "do dia 11 ao dia 10 do mês seguinte". */
export function regraFechamento(diaInicio: number): string {
  const dia = normalizarDiaInicio(diaInicio)
  return dia <= 1
    ? 'do dia 1 ao último dia do mês'
    : `do dia ${dia} ao dia ${dia - 1} do mês seguinte`
}
