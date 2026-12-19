import type { CategoriaCaixa, EventoCaixa, PontoSerieCaixa } from '../types'
import { capitalize, formatMonthLabel } from './format'
import { mesComercialDaData, normalizarDiaInicio, periodoDoMes } from './periodo'

/** Linha do tempo do caixa: períodos, agrupamento e filtros (sem React). */

export type Preset = 'mes' | 'trimestre' | 'ano' | 'tudo' | 'custom'
export type Granularidade = 'dia' | 'semana' | 'mes'

export const PRESETS: { id: Preset; label: string }[] = [
  { id: 'mes', label: 'Mês' },
  { id: 'trimestre', label: 'Trimestre' },
  { id: 'ano', label: 'Ano' },
  { id: 'tudo', label: 'Desde o início' },
  { id: 'custom', label: 'Personalizado' },
]

export const CATEGORIAS: {
  id: CategoriaCaixa
  label: string
  entrada: boolean
  /** Token de cor do marcador (identidade; o rótulo sempre acompanha). */
  cor: string
}[] = [
  { id: 'RECEBIMENTO_VENDA', label: 'Recebimentos de venda', entrada: true, cor: 'var(--chart-1)' },
  { id: 'OUTRA_ENTRADA', label: 'Outras entradas', entrada: true, cor: 'var(--chart-3)' },
  { id: 'CUSTO_VARIAVEL', label: 'Custos variáveis', entrada: false, cor: 'var(--chart-2)' },
  { id: 'COMPRA_ESTOQUE', label: 'Compras para o estoque', entrada: false, cor: 'var(--chart-4)' },
  { id: 'DESPESA_FIXA', label: 'Despesas fixas', entrada: false, cor: 'var(--chart-5)' },
  { id: 'OUTRA_SAIDA', label: 'Outras saídas', entrada: false, cor: 'var(--text-faint)' },
]

export const COR_CATEGORIA = Object.fromEntries(
  CATEGORIAS.map((c) => [c.id, c.cor]),
) as Record<CategoriaCaixa, string>

export function somarDias(iso: string, dias: number): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + dias)).toISOString().slice(0, 10)
}

export function somarMeses(mes: string, n: number): string {
  const [y, m] = mes.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + n, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

export function diasEntre(de: string, ate: string): number {
  const a = Date.parse(`${de}T00:00:00Z`)
  const b = Date.parse(`${ate}T00:00:00Z`)
  return Math.round((b - a) / 86_400_000) + 1
}

export function dataBr(iso: string | null | undefined): string {
  if (!iso) return '—'
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${y}`
}

export function dataCurta(iso: string): string {
  const [, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}`
}

const diaSemana = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'long',
  day: '2-digit',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})

export function dataPorExtenso(iso: string): string {
  return capitalize(diaSemana.format(new Date(`${iso.slice(0, 10)}T12:00:00Z`)))
}

/** Passo das setas ‹ › em meses, por período pronto. */
export const PASSO_MESES: Partial<Record<Preset, number>> = {
  mes: 1,
  trimestre: 3,
  ano: 12,
}

/**
 * Janela de um período pronto. `ancora` é o mês comercial (YYYY-MM) do fim
 * da janela; o ano usa os 12 meses comerciais do ano da âncora.
 */
export function janelaDoPreset(
  preset: Exclude<Preset, 'custom'>,
  ancora: string,
  diaInicio: number,
  limites: { inicio: string; hoje: string },
): { de: string; ate: string } {
  const dia = normalizarDiaInicio(diaInicio)
  let de: string
  let ate: string
  if (preset === 'tudo') {
    de = limites.inicio
    ate = limites.hoje
  } else if (preset === 'mes') {
    const p = periodoDoMes(ancora, dia)
    de = p.mesInicio
    ate = p.fim
  } else if (preset === 'trimestre') {
    de = periodoDoMes(somarMeses(ancora, -2), dia).mesInicio
    ate = periodoDoMes(ancora, dia).fim
  } else {
    const ano = ancora.slice(0, 4)
    de = periodoDoMes(`${ano}-01`, dia).mesInicio
    ate = periodoDoMes(`${ano}-12`, dia).fim
  }
  return limitarJanela({ de, ate }, limites)
}

export function limitarJanela(
  j: { de: string; ate: string },
  limites: { inicio: string; hoje: string },
): { de: string; ate: string } {
  const prender = (d: string) =>
    d < limites.inicio ? limites.inicio : d > limites.hoje ? limites.hoje : d
  let de = prender(j.de)
  let ate = prender(j.ate)
  if (de > ate) [de, ate] = [ate, de]
  return { de, ate }
}

export function rotuloJanela(
  preset: Preset,
  ancora: string,
  janela: { de: string; ate: string },
): string {
  if (preset === 'mes') return capitalize(formatMonthLabel(ancora))
  if (preset === 'ano') return `Ano de ${ancora.slice(0, 4)}`
  if (preset === 'trimestre') {
    const ini = capitalize(formatMonthLabel(somarMeses(ancora, -2)))
    const fim = capitalize(formatMonthLabel(ancora))
    return `${ini.split(' ')[0]} a ${fim}`
  }
  return `${dataBr(janela.de)} a ${dataBr(janela.ate)}`
}

/** Granularidade automática pelo tamanho da janela. */
export function granularidadeAuto(de: string, ate: string): Granularidade {
  const n = diasEntre(de, ate)
  if (n <= 62) return 'dia'
  if (n <= 370) return 'semana'
  return 'mes'
}

export type Bucket = {
  chave: string
  rotulo: string
  rotuloLongo: string
  de: string
  ate: string
  entradas: number
  saidas: number
  /** Saídas com sinal negativo, para as barras abaixo do zero. */
  saidasNeg: number
  liquido: number
  saldoAbertura: number
  saldo: number
  qtd: number
}

/** Segunda-feira da semana do dia. */
function inicioSemana(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`)
  const dow = (d.getUTCDay() + 6) % 7
  return somarDias(iso, -dow)
}

function r2(n: number) {
  return Math.round(n * 100) / 100
}

/**
 * Agrupa a série diária (já recortada na janela) por dia, semana ou mês
 * comercial. `saldoAbertura` é o saldo antes do primeiro dia.
 */
export function agrupar(
  serie: PontoSerieCaixa[],
  gran: Granularidade,
  saldoAbertura: number,
  diaInicio: number,
): Bucket[] {
  const buckets: Bucket[] = []
  let atual: Bucket | null = null
  let saldoAnterior = saldoAbertura
  for (const p of serie) {
    const chave =
      gran === 'dia'
        ? p.data
        : gran === 'semana'
          ? inicioSemana(p.data)
          : mesComercialDaData(p.data, diaInicio)
    if (!atual || atual.chave !== chave) {
      atual = {
        chave,
        rotulo: '',
        rotuloLongo: '',
        de: p.data,
        ate: p.data,
        entradas: 0,
        saidas: 0,
        saidasNeg: 0,
        liquido: 0,
        saldoAbertura: saldoAnterior,
        saldo: saldoAnterior,
        qtd: 0,
      }
      buckets.push(atual)
    }
    atual.ate = p.data
    atual.entradas = r2(atual.entradas + p.entradas)
    atual.saidas = r2(atual.saidas + p.saidas)
    atual.saidasNeg = -atual.saidas
    atual.liquido = r2(atual.entradas - atual.saidas)
    atual.saldo = p.saldo
    atual.qtd += p.qtd
    saldoAnterior = p.saldo
  }
  for (const b of buckets) {
    if (gran === 'dia') {
      b.rotulo = dataCurta(b.de)
      b.rotuloLongo = dataPorExtenso(b.de)
    } else if (gran === 'semana') {
      b.rotulo = dataCurta(b.de)
      b.rotuloLongo = `Semana de ${dataBr(b.de)} a ${dataBr(b.ate)}`
    } else {
      const nome = capitalize(formatMonthLabel(b.chave))
      b.rotulo = `${nome.slice(0, 3)}/${b.chave.slice(2, 4)}`
      b.rotuloLongo = `${nome} · ${dataBr(b.de)} a ${dataBr(b.ate)}`
    }
  }
  return buckets
}

export type Filtros = {
  busca: string
  direcao: 'todas' | 'ENTRADA' | 'SAIDA'
  categorias: CategoriaCaixa[]
}

export const FILTROS_VAZIOS: Filtros = { busca: '', direcao: 'todas', categorias: [] }

function normalizar(t: string) {
  return t
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

export function filtrosAtivos(f: Filtros): boolean {
  return Boolean(f.busca.trim()) || f.direcao !== 'todas' || f.categorias.length > 0
}

export function aplicarFiltros(eventos: EventoCaixa[], f: Filtros): EventoCaixa[] {
  const termo = normalizar(f.busca.trim())
  return eventos.filter((e) => {
    if (f.direcao !== 'todas' && e.direcao !== f.direcao) return false
    if (f.categorias.length && !f.categorias.includes(e.categoria)) return false
    if (!termo) return true
    const alvo = normalizar(
      [
        e.titulo,
        e.observacao,
        e.cliente,
        e.categoriaRotulo,
        e.lancadoPor,
        ...e.detalhes.map((d) => d.valor),
      ]
        .filter(Boolean)
        .join(' '),
    )
    return alvo.includes(termo)
  })
}

export type GrupoDia = {
  data: string
  eventos: EventoCaixa[]
  entradas: number
  saidas: number
}

/** Agrupa os fatos (já na ordem desejada) por dia, mantendo a ordem. */
export function agruparPorDia(eventos: EventoCaixa[]): GrupoDia[] {
  const grupos: GrupoDia[] = []
  for (const e of eventos) {
    let g = grupos[grupos.length - 1]
    if (!g || g.data !== e.data) {
      g = { data: e.data, eventos: [], entradas: 0, saidas: 0 }
      grupos.push(g)
    }
    g.eventos.push(e)
    if (e.direcao === 'ENTRADA') g.entradas = r2(g.entradas + e.valor)
    else g.saidas = r2(g.saidas + e.valor)
  }
  return grupos
}

/** Saldo no fim do dia (ou o de abertura antes do primeiro dia). */
export function saldoNoDia(
  serie: PontoSerieCaixa[],
  dia: string,
  saldoInicial: number,
): number {
  let saldo = saldoInicial
  for (const p of serie) {
    if (p.data > dia) break
    saldo = p.saldo
  }
  return saldo
}

/** Registro feito pelo menos 2 dias depois da data do caixa. */
export function lancadoDepois(e: Pick<EventoCaixa, 'data' | 'lancadoEm'>): boolean {
  if (!e.lancadoEm) return false
  const lancado = new Date(e.lancadoEm)
  if (Number.isNaN(lancado.getTime())) return false
  const y = lancado.getFullYear()
  const m = String(lancado.getMonth() + 1).padStart(2, '0')
  const d = String(lancado.getDate()).padStart(2, '0')
  return diasEntre(e.data, `${y}-${m}-${d}`) > 2
}

/* —— Fechamento do mês (dia de corte da empresa) ———————————————————————— */

export type MesFechamento = {
  /** Mês comercial YYYY-MM. */
  mes: string
  nome: string
  /** Ex.: "Dez/26". */
  curto: string
  de: string
  /** Último dia do mês comercial. */
  ate: string
}

/** Mês comercial em que um fato do caixa conta, pelo dia de fechamento. */
export function mesDoFato(data: string, diaInicio: number): MesFechamento {
  const mes = mesComercialDaData(data, diaInicio)
  const p = periodoDoMes(mes, diaInicio)
  const nome = capitalize(formatMonthLabel(mes))
  return {
    mes,
    nome,
    curto: `${nome.slice(0, 3)}/${mes.slice(2, 4)}`,
    de: p.mesInicio,
    ate: p.fim,
  }
}

export function rotuloMesFechamento(m: MesFechamento): string {
  return `${m.nome} · ${dataCurta(m.de)} a ${dataCurta(m.ate)}`
}

/**
 * Pontos de um gráfico (em ordem) onde começa um mês novo: a linha vertical
 * fica no primeiro ponto do mês novo. O primeiro ponto nunca marca.
 */
export function viradasDeMes<T>(
  pontos: T[],
  ultimoDia: (p: T) => string,
  chave: (p: T) => string,
  diaInicio: number,
): { chave: string; novo: MesFechamento; fechado: MesFechamento }[] {
  const out: { chave: string; novo: MesFechamento; fechado: MesFechamento }[] = []
  let anterior: MesFechamento | null = null
  for (const p of pontos) {
    const atual = mesDoFato(ultimoDia(p), diaInicio)
    if (anterior && atual.mes !== anterior.mes) {
      out.push({ chave: chave(p), novo: atual, fechado: anterior })
    }
    anterior = atual
  }
  return out
}
