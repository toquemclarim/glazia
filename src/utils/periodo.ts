import type { PeriodoComercial } from '../types'
import { capitalize, formatMonthLabel } from './format'

/** Espelha server/src/periodo/periodo.ts. Dia 1 = calendário civil. */

export function normalizarDiaInicio(valor: unknown): number {
  const n = typeof valor === 'number' ? valor : Number(valor)
  if (!Number.isInteger(n) || n < 1 || n > 28) return 1
  return n
}

export type PeriodoMes = {
  mes: string
  diaInicio: number
  mesInicio: string
  mesFim: string
  fim: string
}

function isoUtc(date: Date): string {
  return date.toISOString().slice(0, 10)
}

/** Mês comercial (YYYY-MM) ao qual uma data YYYY-MM-DD pertence. */
export function mesComercialDaData(iso: string, diaInicio = 1): string {
  const corte = normalizarDiaInicio(diaInicio)
  const [year, month, day] = iso.slice(0, 10).split('-').map(Number)
  if (!year || !month || !day) return iso.slice(0, 7)
  const base =
    day >= corte
      ? new Date(Date.UTC(year, month - 1, 1))
      : new Date(Date.UTC(year, month - 2, 1))
  return `${base.getUTCFullYear()}-${String(base.getUTCMonth() + 1).padStart(2, '0')}`
}

export function periodoDoMes(mes: string, diaInicio = 1): PeriodoMes {
  const dia = normalizarDiaInicio(diaInicio)
  const [year, month] = mes.split('-').map(Number)
  const inicio = new Date(Date.UTC(year, month - 1, dia))
  const fimExclusivo = new Date(Date.UTC(year, month, dia))
  const fim = new Date(Date.UTC(year, month, dia - 1))
  return {
    mes: `${year}-${String(month).padStart(2, '0')}`,
    diaInicio: dia,
    mesInicio: isoUtc(inicio),
    mesFim: isoUtc(fimExclusivo),
    fim: isoUtc(fim),
  }
}

/** Período some quando termina no corte ou antes. Espelha o servidor. */
export function periodoVisivel(
  periodo: Pick<PeriodoMes, 'mesFim'>,
  analiseInicio: string | null | undefined,
): boolean {
  if (!analiseInicio) return true
  return periodo.mesFim > analiseInicio
}

export function mesAtualComercial(diaInicio: number, agora = new Date()): string {
  const dia = normalizarDiaInicio(diaInicio)
  const ano = agora.getUTCFullYear()
  const mes = agora.getUTCMonth()
  const diaHoje = agora.getUTCDate()
  const base =
    diaHoje >= dia
      ? new Date(Date.UTC(ano, mes, 1))
      : new Date(Date.UTC(ano, mes - 1, 1))
  return `${base.getUTCFullYear()}-${String(base.getUTCMonth() + 1).padStart(2, '0')}`
}

export function formatDiaCurto(iso: string): string {
  const [, m, d] = iso.split('-')
  return `${d}/${m}`
}

export function rotuloPeriodo(mes: string, diaInicio = 1): string {
  const nome = capitalize(formatMonthLabel(mes))
  const dia = normalizarDiaInicio(diaInicio)
  if (dia <= 1) return nome
  const periodo = periodoDoMes(mes, dia)
  return `${nome} · ${formatDiaCurto(periodo.mesInicio)} a ${formatDiaCurto(periodo.fim)}`
}

/** Rótulo do mês selecionado usando as datas devolvidas pelo painel. */
export function rotuloComPeriodo(
  mes: string,
  periodo?: PeriodoComercial | null,
): string {
  const nome = capitalize(formatMonthLabel(mes))
  if (!periodo || periodo.diaInicio <= 1) return nome
  return `${nome} · ${formatDiaCurto(periodo.inicio)} a ${formatDiaCurto(periodo.fim)}`
}

export type CorteEscolha = '1' | '11' | '15' | 'outro'

export function escolhaDoDia(dia: number): {
  escolha: CorteEscolha
  outro: string
} {
  if (dia === 1 || dia === 11 || dia === 15) {
    return { escolha: String(dia) as CorteEscolha, outro: '20' }
  }
  return { escolha: 'outro', outro: String(normalizarDiaInicio(dia)) }
}

export function diaDaEscolha(escolha: string, outro: string): number | null {
  if (escolha === '1' || escolha === '11' || escolha === '15') {
    return Number(escolha)
  }
  if (escolha !== 'outro') return null
  const n = Number(outro)
  if (!Number.isInteger(n) || n < 1 || n > 28) return null
  return n
}

/** YYYY-MM-DD de hoje no relógio do navegador. */
export function hojeLocalIso(agora = new Date()): string {
  const y = agora.getFullYear()
  const m = String(agora.getMonth() + 1).padStart(2, '0')
  const d = String(agora.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function mesAnterior(mes: string): string {
  const [y, m] = mes.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 2, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

/** Espelha PERIODOS_ANTERIORES_INICIO do servidor. */
export const PERIODOS_ANTERIORES_INICIO = 3

export type OpcaoInicio = {
  /** 'hoje' ou o YYYY-MM do período. */
  chave: string
  tipo: 'hoje' | 'periodo'
  mes: string
  /** Primeiro dia que entra na análise. */
  data: string
}

/**
 * Inícios que o assistente oferece: hoje, o começo do período atual e o dos
 * 3 anteriores. O servidor recalcula a data; isto é só para mostrar.
 */
export function opcoesInicioAnalise(diaInicio: number, hoje: string): OpcaoInicio[] {
  const [y, m, d] = hoje.split('-').map(Number)
  const atual = mesAtualComercial(diaInicio, new Date(Date.UTC(y, m - 1, d, 12)))
  const opcoes: OpcaoInicio[] = []
  const inicioAtual = periodoDoMes(atual, diaInicio).mesInicio
  if (inicioAtual !== hoje) {
    opcoes.push({ chave: 'hoje', tipo: 'hoje', mes: atual, data: hoje })
  }
  let mes = atual
  for (let i = 0; i <= PERIODOS_ANTERIORES_INICIO; i++) {
    opcoes.push({
      chave: mes,
      tipo: 'periodo',
      mes,
      data: periodoDoMes(mes, diaInicio).mesInicio,
    })
    mes = mesAnterior(mes)
  }
  return opcoes
}

/** "11 de novembro de 2026" */
export function dataPorExtenso(iso: string): string {
  return new Intl.DateTimeFormat('pt-BR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${iso}T12:00:00Z`))
}
