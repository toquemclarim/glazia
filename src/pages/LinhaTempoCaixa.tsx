import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  History,
  Search,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  Brush,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { EmptyState } from '../components/ui/EmptyState'
import { GlaziaSpinner } from '../components/ui/GlaziaSpinner'
import { KpiCard } from '../components/ui/KpiCard'
import { PageHeader } from '../components/ui/PageHeader'
import { useApp } from '../context/AppContext'
import {
  BAR_MAX,
  BAR_RADIUS_V,
  eixo,
  formatEixoBRL,
  useChartTheme,
  type ChartTheme,
} from '../lib/chartTheme'
import { obterLinhaTempoCaixa } from '../services/api'
import type { EventoCaixa, LinhaTempoCaixa as Dados, PontoSerieCaixa } from '../types'
import { mensagemErro } from '../utils/erro'
import { formatCurrency } from '../utils/format'
import {
  agrupar,
  agruparPorDia,
  aplicarFiltros,
  CATEGORIAS,
  COR_CATEGORIA,
  dataBr,
  dataCurta,
  dataPorExtenso,
  diasEntre,
  FILTROS_VAZIOS,
  filtrosAtivos,
  granularidadeAuto,
  janelaDoPreset,
  lancadoDepois,
  limitarJanela,
  mesDoFato,
  PASSO_MESES,
  PRESETS,
  rotuloJanela,
  rotuloMesFechamento,
  saldoNoDia,
  somarDias,
  somarMeses,
  viradasDeMes,
  type Bucket,
  type Filtros,
  type Granularidade,
  type MesFechamento,
  type Preset,
} from '../utils/linhaTempoCaixa'
import { hojeLocalIso, mesAtualComercial, mesComercialDaData } from '../utils/periodo'

type Vista = 'grafico' | 'linha' | 'extrato' | 'barras' | 'composicao'

const VISTAS: { id: Vista; label: string }[] = [
  { id: 'grafico', label: 'Gráfico do saldo' },
  { id: 'linha', label: 'Linha do tempo' },
  { id: 'extrato', label: 'Extrato' },
  { id: 'barras', label: 'Entradas × saídas' },
  { id: 'composicao', label: 'Composição' },
]

const GRANULARIDADES: { id: Granularidade; label: string }[] = [
  { id: 'dia', label: 'Dia' },
  { id: 'semana', label: 'Semana' },
  { id: 'mes', label: 'Mês' },
]

type Selecao = { de: string; ate: string; titulo: string }

/** Valor com sinal, sempre com + ou −. */
function sinal(n: number): string {
  if (n === 0) return formatCurrency(0)
  return `${n > 0 ? '+' : '−'}${formatCurrency(Math.abs(n))}`
}

function horaBr(iso: string | null): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/**
 * Linhas verticais onde um mês comercial fecha e o seguinte começa (pelo
 * dia de fechamento da empresa). Em `x` vai a chave do ponto no eixo.
 */
function linhasFechamento(
  viradas: { chave: string; novo: MesFechamento; fechado: MesFechamento }[],
  chart: ChartTheme,
  comRotulo: boolean,
) {
  return viradas.map((v) => (
    <ReferenceLine
      key={`fech-${v.chave}`}
      x={v.chave}
      stroke={chart.axis}
      strokeOpacity={0.55}
      strokeDasharray="3 4"
      ifOverflow="extendDomain"
      label={
        comRotulo
          ? {
              value: v.novo.curto,
              position: 'insideTopLeft',
              fill: chart.axis,
              fontSize: 10,
            }
          : undefined
      }
    />
  ))
}

/** Explica as linhas de fechamento logo abaixo do gráfico. */
function NotaFechamento({ dia }: { dia: number }) {
  return (
    <p className="ltc-nota-fechamento text-faint text-sm">
      <i aria-hidden="true" /> Linha tracejada = fechamento do mês (o mês da empresa{' '}
      {dia > 1 ? `começa no dia ${dia}` : 'é o mês do calendário'}). Cada valor conta no mês em
      que o dinheiro entrou ou saiu.
    </p>
  )
}

function indiceClicado(state: unknown): number | null {
  const s = state as { activeTooltipIndex?: unknown; activeIndex?: unknown } | null
  const raw = s?.activeTooltipIndex ?? s?.activeIndex
  if (raw == null || raw === '') return null
  const n = Number(raw)
  return Number.isInteger(n) && n >= 0 ? n : null
}

export function LinhaTempoCaixa() {
  const { usuario, podeOperar, podeGestaoFinanceira, podeEditarCaixa, navigateWithLoading } =
    useApp()
  const navigate = useNavigate()
  const chart = useChartTheme()
  const dia = usuario?.diaInicioPeriodo ?? 1

  // Limites reais chegam com a primeira resposta; antes disso o servidor recorta.
  const [limites, setLimites] = useState(() => ({
    inicio: usuario?.analiseInicio ?? '2000-01-01',
    hoje: hojeLocalIso(),
  }))
  const [preset, setPreset] = useState<Preset>('mes')
  const [ancora, setAncora] = useState(() => mesAtualComercial(dia))
  const [custom, setCustom] = useState(() => ({ de: limites.inicio, ate: limites.hoje }))
  const [vista, setVista] = useState<Vista>('grafico')
  const [granEscolhida, setGranEscolhida] = useState<Granularidade | null>(null)
  const [filtros, setFiltros] = useState<Filtros>(FILTROS_VAZIOS)
  const [selecao, setSelecao] = useState<Selecao | null>(null)
  const [evento, setEvento] = useState<EventoCaixa | null>(null)

  const [dados, setDados] = useState<Dados | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const pedido = useRef(0)

  const janela = useMemo(
    () =>
      preset === 'custom'
        ? limitarJanela(custom, limites)
        : janelaDoPreset(preset, ancora, dia, limites),
    [preset, custom, ancora, dia, limites],
  )

  useEffect(() => {
    const id = ++pedido.current
    setCarregando(true)
    const t = window.setTimeout(() => {
      obterLinhaTempoCaixa(janela)
        .then((r) => {
          if (id !== pedido.current) return
          setDados(r)
          setErro(null)
          setLimites((l) =>
            l.inicio === r.inicio && l.hoje === r.hoje ? l : { inicio: r.inicio, hoje: r.hoje },
          )
        })
        .catch((e: unknown) => {
          if (id === pedido.current) setErro(mensagemErro(e, 'Não foi possível carregar o caixa'))
        })
        .finally(() => {
          if (id === pedido.current) setCarregando(false)
        })
    }, 200)
    return () => window.clearTimeout(t)
  }, [janela])

  // Trocar de janela fecha o painel do ponto escolhido.
  useEffect(() => setSelecao(null), [janela.de, janela.ate])

  const escolherPreset = (p: Preset) => {
    if (p === 'custom') setCustom(janela)
    if (p !== 'custom' && p !== 'tudo' && preset === 'custom') {
      setAncora(mesComercialDaData(janela.ate, dia))
    }
    setPreset(p)
  }

  const passo = PASSO_MESES[preset]
  const podeVoltar = preset !== 'tudo' && janela.de > limites.inicio
  const podeAvancar = preset !== 'tudo' && janela.ate < limites.hoje

  const andar = (direcao: -1 | 1) => {
    if (preset === 'custom') {
      const n = diasEntre(janela.de, janela.ate) * direcao
      setCustom({ de: somarDias(janela.de, n), ate: somarDias(janela.ate, n) })
      return
    }
    if (passo) setAncora((a) => somarMeses(a, passo * direcao))
  }

  const irParaHoje = () => {
    setAncora(mesAtualComercial(dia))
    if (preset === 'custom' || preset === 'tudo') setPreset('mes')
  }

  const irParaDia = useCallback(
    (data: string) => {
      setAncora(mesComercialDaData(data, dia))
      setPreset('mes')
    },
    [dia],
  )

  // —— Derivados ————————————————————————————————————————————————————————
  const serieJanela = useMemo(
    () => (dados?.serie ?? []).filter((p) => p.data >= janela.de && p.data <= janela.ate),
    [dados, janela],
  )
  const gran = granEscolhida ?? granularidadeAuto(janela.de, janela.ate)
  const buckets = useMemo(
    () => (dados ? agrupar(serieJanela, gran, dados.janela.saldoAbertura, dia) : []),
    [dados, serieJanela, gran, dia],
  )

  const destaques = useMemo(() => {
    let alta: PontoSerieCaixa | null = null
    let queda: PontoSerieCaixa | null = null
    for (const p of serieJanela) {
      if (p.liquido > 0 && (!alta || p.liquido > alta.liquido)) alta = p
      if (p.liquido < 0 && (!queda || p.liquido < queda.liquido)) queda = p
    }
    return { alta, queda }
  }, [serieJanela])

  const eventos = useMemo(() => dados?.eventos ?? [], [dados])
  const eventosFiltrados = useMemo(() => aplicarFiltros(eventos, filtros), [eventos, filtros])

  const selecionarBucket = (b: Bucket | undefined) => {
    if (!b) return
    setSelecao({ de: b.de, ate: b.ate, titulo: b.rotuloLongo })
  }
  const selecionarDia = (data: string) =>
    setSelecao({ de: data, ate: data, titulo: dataPorExtenso(data) })

  const abrirOrigem = (e: EventoCaixa) => {
    const destino =
      e.origem.tipo === 'DESPESA_FIXA'
        ? podeGestaoFinanceira
          ? '/despesas'
          : null
        : e.origem.tipo === 'VENDA' || e.origem.tipo === 'CUSTO'
          ? podeOperar
            ? '/lancamentos'
            : null
          : null
    if (destino) navigateWithLoading(() => navigate(destino))
  }

  const vistaUsaFiltros = vista === 'linha' || vista === 'extrato'

  return (
    <div className={`ltc-page${carregando && dados ? ' is-refreshing' : ''}`}>
      <PageHeader
        eyebrow={
          <>
            Caixa <span className="tag">Novidade</span>
          </>
        }
        title="Linha do tempo do caixa"
        description="Os altos e baixos do caixa, dia a dia, desde o início da análise até hoje. Cada valor que entrou ou saiu aparece com a data, o motivo e quem lançou."
      />

      {/* —— Navegação no tempo —— */}
      <div className="toolbar boxed ltc-nav fade-up">
        <div className="segmented ltc-presets" role="tablist" aria-label="Período">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={preset === p.id}
              className={preset === p.id ? 'active' : undefined}
              onClick={() => escolherPreset(p.id)}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="toolbar-group ltc-passos">
          {preset !== 'tudo' && (
            <button
              type="button"
              className="btn-icon"
              onClick={() => andar(-1)}
              disabled={!podeVoltar}
              aria-label="Período anterior"
            >
              <ChevronLeft size={18} />
            </button>
          )}
          {preset === 'custom' ? (
            <div className="ltc-datas">
              <label className="sr-only" htmlFor="ltc-de">
                De
              </label>
              <input
                id="ltc-de"
                type="date"
                className="input"
                value={janela.de}
                min={limites.inicio}
                max={limites.hoje}
                onChange={(e) => e.target.value && setCustom({ de: e.target.value, ate: janela.ate })}
              />
              <span className="text-faint">até</span>
              <label className="sr-only" htmlFor="ltc-ate">
                Até
              </label>
              <input
                id="ltc-ate"
                type="date"
                className="input"
                value={janela.ate}
                min={limites.inicio}
                max={limites.hoje}
                onChange={(e) => e.target.value && setCustom({ de: janela.de, ate: e.target.value })}
              />
            </div>
          ) : (
            <strong className="ltc-rotulo-janela">
              {rotuloJanela(preset, ancora, janela)}
              <small>
                {dataBr(janela.de)} a {dataBr(janela.ate)}
              </small>
            </strong>
          )}
          {preset !== 'tudo' && (
            <button
              type="button"
              className="btn-icon"
              onClick={() => andar(1)}
              disabled={!podeAvancar}
              aria-label="Próximo período"
            >
              <ChevronRight size={18} />
            </button>
          )}
          <button type="button" className="btn btn-ghost btn-sm" onClick={irParaHoje}>
            Hoje
          </button>
        </div>
      </div>

      {erro && (
        <div className="notice" data-tone="neg" role="alert">
          {erro}
        </div>
      )}

      {!dados && carregando && (
        <div className="loading-inline ltc-loading">
          <GlaziaSpinner size={20} /> Montando a linha do tempo do caixa…
        </div>
      )}

      {dados && (
        <>
          {!dados.saldoInicialInformado && (
            <div className="notice" data-tone="warn">
              <Wallet size={16} />
              <span>
                O saldo que havia em caixa em {dataBr(dados.inicio)} ainda não foi informado: a
                linha do tempo começa em R$ 0,00.{' '}
                {podeEditarCaixa && (
                  <button
                    type="button"
                    className="btn-link"
                    onClick={() => navigateWithLoading(() => navigate('/analise'))}
                  >
                    Informar na Análise financeira
                  </button>
                )}
              </span>
            </div>
          )}
          {dados.truncado && (
            <div className="notice" data-tone="warn">
              Este período tem muitos lançamentos: a lista mostra os 5.000 primeiros. Escolha um
              período menor para ver todos. Os totais e o gráfico contam tudo.
            </div>
          )}

          <Panorama
            dados={dados}
            janela={janela}
            chart={chart}
            dia={dia}
            onEscolher={(de, ate) => {
              setCustom({ de, ate })
              setPreset('custom')
            }}
          />

          <section className="kpi-row fade-up">
            <KpiCard
              label={`Saldo em ${dataBr(dados.janela.de)}`}
              value={formatCurrency(dados.janela.saldoAbertura)}
              meta="No começo do dia"
            />
            <KpiCard
              label="Entrou"
              tone="pos"
              value={formatCurrency(dados.janela.entradas)}
              meta={`${eventos.filter((e) => e.direcao === 'ENTRADA').length} entradas`}
            />
            <KpiCard
              label="Saiu"
              tone="neg"
              value={formatCurrency(dados.janela.saidas)}
              meta={`${eventos.filter((e) => e.direcao === 'SAIDA').length} saídas`}
            />
            <KpiCard
              label={`Saldo em ${dataBr(dados.janela.ate)}`}
              tone={dados.janela.saldoFechamento >= 0 ? 'accent' : 'neg'}
              value={formatCurrency(dados.janela.saldoFechamento)}
              meta={`${sinal(dados.janela.variacao)} no período`}
            />
          </section>

          {(destaques.alta || destaques.queda) && (
            <div className="ltc-destaques fade-up">
              {destaques.queda && (
                <button
                  type="button"
                  className="glass ltc-destaque neg"
                  onClick={() => selecionarDia(destaques.queda!.data)}
                >
                  <TrendingDown size={18} />
                  <span>
                    Maior queda: <strong>{sinal(destaques.queda.liquido)}</strong> em{' '}
                    {dataBr(destaques.queda.data)}
                  </span>
                  <small>Ver o que aconteceu</small>
                </button>
              )}
              {destaques.alta && (
                <button
                  type="button"
                  className="glass ltc-destaque pos"
                  onClick={() => selecionarDia(destaques.alta!.data)}
                >
                  <TrendingUp size={18} />
                  <span>
                    Maior alta: <strong>{sinal(destaques.alta.liquido)}</strong> em{' '}
                    {dataBr(destaques.alta.data)}
                  </span>
                  <small>Ver o que aconteceu</small>
                </button>
              )}
            </div>
          )}

          {/* —— Escolha da visualização —— */}
          <div className="ltc-vistas fade-up">
            <div className="segmented" role="tablist" aria-label="Visualização">
              {VISTAS.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  role="tab"
                  aria-selected={vista === v.id}
                  className={vista === v.id ? 'active' : undefined}
                  onClick={() => setVista(v.id)}
                >
                  {v.label}
                </button>
              ))}
            </div>
            {(vista === 'grafico' || vista === 'barras') && (
              <div className="segmented ltc-gran" role="tablist" aria-label="Agrupar por">
                {GRANULARIDADES.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    role="tab"
                    aria-selected={gran === g.id}
                    className={gran === g.id ? 'active' : undefined}
                    onClick={() => setGranEscolhida(g.id)}
                  >
                    {g.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {vistaUsaFiltros && (
            <BarraFiltros
              filtros={filtros}
              onChange={setFiltros}
              total={eventos.length}
              mostrando={eventosFiltrados}
            />
          )}

          {vista === 'grafico' && (
            <GraficoSaldo
              buckets={buckets}
              chart={chart}
              dia={dia}
              selecao={selecao}
              onEscolher={selecionarBucket}
            />
          )}
          {vista === 'barras' && (
            <GraficoEntradasSaidas
              buckets={buckets}
              chart={chart}
              dia={dia}
              onEscolher={selecionarBucket}
            />
          )}
          {vista === 'composicao' && (
            <Composicao dados={dados} chart={chart} onAbrir={setEvento} />
          )}
          {vista === 'linha' && (
            <Feed
              dados={dados}
              eventos={eventosFiltrados}
              filtrado={filtrosAtivos(filtros)}
              dia={dia}
              onAbrir={setEvento}
              onDia={selecionarDia}
            />
          )}
          {vista === 'extrato' && (
            <Extrato eventos={eventosFiltrados} dados={dados} dia={dia} onAbrir={setEvento} />
          )}

          {selecao && (vista === 'grafico' || vista === 'barras' || selecao.de === selecao.ate) && (
            <PorQueMudou
              selecao={selecao}
              dados={dados}
              onFechar={() => setSelecao(null)}
              onAbrir={setEvento}
              onIrPara={selecao.de === selecao.ate ? () => irParaDia(selecao.de) : undefined}
            />
          )}
        </>
      )}

      {evento && (
        <EventoDialog
          evento={evento}
          dia={dia}
          onClose={() => setEvento(null)}
          onOrigem={
            (evento.origem.tipo === 'DESPESA_FIXA' && podeGestaoFinanceira) ||
            ((evento.origem.tipo === 'VENDA' || evento.origem.tipo === 'CUSTO') && podeOperar)
              ? () => abrirOrigem(evento)
              : undefined
          }
        />
      )}
    </div>
  )
}

/* ========================================================================
   Panorama: a história inteira, com o recorte escolhido.
   ======================================================================== */

function Panorama({
  dados,
  janela,
  chart,
  dia,
  onEscolher,
}: {
  dados: Dados
  janela: { de: string; ate: string }
  chart: ChartTheme
  dia: number
  onEscolher: (de: string, ate: string) => void
}) {
  const serie = dados.serie
  const pendente = useRef<{ startIndex?: number; endIndex?: number } | null>(null)
  const viradas = useMemo(
    () => viradasDeMes(serie, (p) => p.data, (p) => p.data, dia),
    [serie, dia],
  )
  if (serie.length < 2) return null

  const idx = (d: string, fallback: number) => {
    const i = serie.findIndex((p) => p.data >= d)
    return i < 0 ? fallback : i
  }
  const startIndex = idx(janela.de, 0)
  let endIndex = serie.findIndex((p) => p.data > janela.ate) - 1
  if (endIndex < 0) endIndex = serie.length - 1

  const confirmar = () => {
    const p = pendente.current
    pendente.current = null
    if (p?.startIndex == null || p.endIndex == null) return
    const de = serie[p.startIndex]?.data
    const ate = serie[p.endIndex]?.data
    if (de && ate && (de !== janela.de || ate !== janela.ate)) onEscolher(de, ate)
  }

  return (
    <section className="glass chart-panel ltc-panorama fade-up" aria-label="Panorama do caixa">
      <div className="ltc-panorama-head">
        <h3>
          <History size={14} /> Desde {dataBr(dados.inicio)} até hoje
        </h3>
        <span className="text-faint text-sm">
          Arraste as alças abaixo do gráfico para escolher o período
        </span>
      </div>
      <ResponsiveContainer width="100%" height={150}>
        <AreaChart data={serie} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="ltc-pan-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={chart.receita} stopOpacity={0.28} />
              <stop offset="100%" stopColor={chart.receita} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <XAxis dataKey="data" hide />
          <YAxis hide domain={['auto', 'auto']} />
          <Tooltip
            content={<TooltipPanorama dia={dia} />}
            cursor={{ stroke: chart.axis, strokeWidth: 1 }}
          />
          {linhasFechamento(viradas, chart, viradas.length <= 18)}
          <Area
            type="monotone"
            dataKey="saldo"
            name="Saldo"
            stroke={chart.receita}
            strokeWidth={1.5}
            fill="url(#ltc-pan-fill)"
            isAnimationActive={false}
          />
          <Brush
            key={`${janela.de}|${janela.ate}|${serie.length}`}
            dataKey="data"
            height={22}
            travellerWidth={10}
            startIndex={startIndex}
            endIndex={endIndex}
            stroke={chart.axis}
            fill="transparent"
            tickFormatter={(v: string) => dataCurta(v)}
            onChange={(r) => {
              pendente.current = r
            }}
            onDragEnd={(r) => {
              pendente.current = r
              confirmar()
            }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </section>
  )
}

function TooltipPanorama({
  active,
  payload,
  dia,
}: {
  active?: boolean
  payload?: { payload?: PontoSerieCaixa }[]
  dia: number
}) {
  const p = payload?.[0]?.payload
  if (!active || !p) return null
  return (
    <div className="chart-tooltip">
      <div className="chart-tooltip-title">{dataBr(p.data)}</div>
      <div className="chart-tooltip-row">
        <span>Mês</span>
        <strong>{mesDoFato(p.data, dia).nome}</strong>
      </div>
      <div className="chart-tooltip-row">
        <span>Saldo</span>
        <strong>{formatCurrency(p.saldo)}</strong>
      </div>
    </div>
  )
}

/* ========================================================================
   Gráfico do saldo
   ======================================================================== */

function TooltipBucket({
  active,
  payload,
  dia,
}: {
  active?: boolean
  payload?: { payload?: Bucket }[]
  dia: number
}) {
  const b = payload?.[0]?.payload
  if (!active || !b) return null
  const mesIni = mesDoFato(b.de, dia)
  const mesFim = mesDoFato(b.ate, dia)
  return (
    <div className="chart-tooltip">
      <div className="chart-tooltip-title">{b.rotuloLongo}</div>
      <div className="chart-tooltip-row">
        <span>Mês</span>
        <strong>
          {mesIni.mes === mesFim.mes ? mesIni.nome : `${mesIni.curto} e ${mesFim.curto}`}
        </strong>
      </div>
      <div className="chart-tooltip-row">
        <span>Saldo no fim</span>
        <strong>{formatCurrency(b.saldo)}</strong>
      </div>
      <div className="chart-tooltip-row">
        <span>Entrou</span>
        <strong>{formatCurrency(b.entradas)}</strong>
      </div>
      <div className="chart-tooltip-row">
        <span>Saiu</span>
        <strong>{formatCurrency(b.saidas)}</strong>
      </div>
      <div className="chart-tooltip-row">
        <span>Variação</span>
        <strong>{sinal(b.liquido)}</strong>
      </div>
      <div className="chart-tooltip-hint">
        {b.qtd ? 'Clique para ver o que mudou' : 'Nada entrou nem saiu'}
      </div>
    </div>
  )
}

function GraficoSaldo({
  buckets,
  chart,
  dia,
  selecao,
  onEscolher,
}: {
  buckets: Bucket[]
  chart: ChartTheme
  dia: number
  selecao: Selecao | null
  onEscolher: (b: Bucket | undefined) => void
}) {
  const viradas = useMemo(
    () => viradasDeMes(buckets, (b) => b.ate, (b) => b.chave, dia),
    [buckets, dia],
  )
  const rotuloDe = useMemo(() => new Map(buckets.map((b) => [b.chave, b.rotulo])), [buckets])
  if (!buckets.length) {
    return <EmptyState compact title="Nada para mostrar neste período" />
  }
  const temNegativo = buckets.some((b) => b.saldo < 0)
  return (
    <section className="glass chart-panel full ltc-chart fade-up">
      <h3>Saldo do caixa</h3>
      <p className="text-faint text-sm ltc-chart-sub">
        Cada ponto é o saldo no fim do {buckets.length && buckets[0].de === buckets[0].ate ? 'dia' : 'período'}.
        Clique num ponto para ver o que fez o caixa subir ou descer.
      </p>
      <ResponsiveContainer width="100%" height={320}>
        <AreaChart
          data={buckets}
          margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
          onClick={(s) => {
            const i = indiceClicado(s)
            if (i != null) onEscolher(buckets[i])
          }}
          className="ltc-clicavel"
        >
          <defs>
            <linearGradient id="ltc-saldo-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={chart.receita} stopOpacity={0.3} />
              <stop offset="100%" stopColor={chart.receita} stopOpacity={0.03} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke={chart.grid} vertical={false} />
          <XAxis
            dataKey="chave"
            {...eixo(chart)}
            minTickGap={16}
            tickFormatter={(c: string) => rotuloDe.get(c) ?? c}
          />
          <YAxis {...eixo(chart)} width={76} tickFormatter={formatEixoBRL} domain={['auto', 'auto']} />
          <Tooltip
            content={<TooltipBucket dia={dia} />}
            cursor={{ stroke: chart.axis, strokeWidth: 1 }}
          />
          {linhasFechamento(viradas, chart, viradas.length <= 14)}
          {temNegativo && <ReferenceLine y={0} stroke={chart.negativo} strokeDasharray="4 4" />}
          <Area
            type="monotone"
            dataKey="saldo"
            name="Saldo"
            stroke={chart.receita}
            strokeWidth={2}
            fill="url(#ltc-saldo-fill)"
            dot={buckets.length <= 45 ? { r: 3, strokeWidth: 0, fill: chart.receita } : false}
            activeDot={{ r: 6, stroke: chart.surface, strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
      {viradas.length > 0 && <NotaFechamento dia={dia} />}
      {selecao && (
        <p className="ltc-chart-sel text-sm">
          Selecionado: <strong>{selecao.titulo}</strong>
        </p>
      )}
    </section>
  )
}

/* ========================================================================
   Entradas × saídas
   ======================================================================== */

function GraficoEntradasSaidas({
  buckets,
  chart,
  dia,
  onEscolher,
}: {
  buckets: Bucket[]
  chart: ChartTheme
  dia: number
  onEscolher: (b: Bucket | undefined) => void
}) {
  const viradas = useMemo(
    () => viradasDeMes(buckets, (b) => b.ate, (b) => b.chave, dia),
    [buckets, dia],
  )
  const rotuloDe = useMemo(() => new Map(buckets.map((b) => [b.chave, b.rotulo])), [buckets])
  if (!buckets.length) {
    return <EmptyState compact title="Nada para mostrar neste período" />
  }
  return (
    <section className="glass chart-panel full ltc-chart fade-up">
      <h3>O que entrou e o que saiu</h3>
      <div className="ltc-legenda" aria-hidden="true">
        <span>
          <i style={{ background: chart.positivo }} /> Entrou
        </span>
        <span>
          <i style={{ background: chart.negativo }} /> Saiu
        </span>
        <span>
          <i className="linha" style={{ background: chart.custo }} /> Variação do saldo
        </span>
      </div>
      <ResponsiveContainer width="100%" height={320}>
        <ComposedChart
          data={buckets}
          stackOffset="sign"
          margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
          maxBarSize={BAR_MAX}
          onClick={(s) => {
            const i = indiceClicado(s)
            if (i != null) onEscolher(buckets[i])
          }}
          className="ltc-clicavel"
        >
          <CartesianGrid stroke={chart.grid} vertical={false} />
          <XAxis
            dataKey="chave"
            {...eixo(chart)}
            minTickGap={16}
            tickFormatter={(c: string) => rotuloDe.get(c) ?? c}
          />
          <YAxis {...eixo(chart)} width={76} tickFormatter={formatEixoBRL} />
          <Tooltip content={<TooltipBucket dia={dia} />} cursor={{ fill: chart.grid }} />
          <ReferenceLine y={0} stroke={chart.axis} />
          {linhasFechamento(viradas, chart, viradas.length <= 14)}
          <Bar
            dataKey="entradas"
            name="Entrou"
            stackId="v"
            fill={chart.positivo}
            radius={BAR_RADIUS_V}
            isAnimationActive={false}
          />
          <Bar
            dataKey="saidasNeg"
            name="Saiu"
            stackId="v"
            fill={chart.negativo}
            radius={[0, 0, 4, 4]}
            isAnimationActive={false}
          />
          <Line
            type="monotone"
            dataKey="liquido"
            name="Variação"
            stroke={chart.custo}
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
      {viradas.length > 0 && <NotaFechamento dia={dia} />}
    </section>
  )
}

/* ========================================================================
   Composição: de onde veio e para onde foi o dinheiro
   ======================================================================== */

type Degrau = {
  nome: string
  faixa: [number, number]
  valor: number
  tipo: 'saldo' | 'entrada' | 'saida'
}

function TooltipDegrau({
  active,
  payload,
}: {
  active?: boolean
  payload?: { payload?: Degrau }[]
}) {
  const d = payload?.[0]?.payload
  if (!active || !d) return null
  return (
    <div className="chart-tooltip">
      <div className="chart-tooltip-title">{d.nome}</div>
      <div className="chart-tooltip-row">
        <span>{d.tipo === 'saldo' ? 'Saldo' : d.tipo === 'entrada' ? 'Entrou' : 'Saiu'}</span>
        <strong>{d.tipo === 'saldo' ? formatCurrency(d.valor) : sinal(d.valor)}</strong>
      </div>
    </div>
  )
}

function Composicao({
  dados,
  chart,
  onAbrir,
}: {
  dados: Dados
  chart: ChartTheme
  onAbrir: (e: EventoCaixa) => void
}) {
  const degraus = useMemo<Degrau[]>(() => {
    const out: Degrau[] = []
    const faixa = (a: number, b: number): [number, number] => [Math.min(a, b), Math.max(a, b)]
    let saldo = dados.janela.saldoAbertura
    out.push({
      nome: `Saldo em ${dataCurta(dados.janela.de)}`,
      faixa: faixa(0, saldo),
      valor: saldo,
      tipo: 'saldo',
    })
    const ordenadas = [
      ...dados.porCategoria.filter((c) => c.direcao === 'ENTRADA'),
      ...dados.porCategoria.filter((c) => c.direcao === 'SAIDA'),
    ]
    for (const c of ordenadas) {
      const delta = c.direcao === 'ENTRADA' ? c.total : -c.total
      out.push({
        nome: c.rotulo,
        faixa: faixa(saldo, saldo + delta),
        valor: delta,
        tipo: c.direcao === 'ENTRADA' ? 'entrada' : 'saida',
      })
      saldo += delta
    }
    out.push({
      nome: `Saldo em ${dataCurta(dados.janela.ate)}`,
      faixa: faixa(0, dados.janela.saldoFechamento),
      valor: dados.janela.saldoFechamento,
      tipo: 'saldo',
    })
    return out
  }, [dados])

  const maioresEntradas = useMemo(
    () =>
      dados.eventos
        .filter((e) => e.direcao === 'ENTRADA')
        .sort((a, b) => b.valor - a.valor)
        .slice(0, 10),
    [dados],
  )
  const maioresSaidas = useMemo(
    () =>
      dados.eventos
        .filter((e) => e.direcao === 'SAIDA')
        .sort((a, b) => b.valor - a.valor)
        .slice(0, 10),
    [dados],
  )

  const cor = (d: Degrau) =>
    d.tipo === 'saldo' ? chart.receita : d.tipo === 'entrada' ? chart.positivo : chart.negativo

  return (
    <>
      <section className="glass chart-panel full ltc-chart fade-up">
        <h3>
          De {formatCurrency(dados.janela.saldoAbertura)} para{' '}
          {formatCurrency(dados.janela.saldoFechamento)}
        </h3>
        <p className="text-faint text-sm ltc-chart-sub">
          O saldo do começo do período, o que entrou e saiu por tipo, e o saldo do fim.
        </p>
        <ResponsiveContainer width="100%" height={320}>
          <BarChart data={degraus} margin={{ top: 8, right: 12, left: 0, bottom: 0 }} maxBarSize={56}>
            <CartesianGrid stroke={chart.grid} vertical={false} />
            <XAxis dataKey="nome" {...eixo(chart, 11)} interval={0} />
            <YAxis {...eixo(chart)} width={76} tickFormatter={formatEixoBRL} />
            <Tooltip content={<TooltipDegrau />} cursor={{ fill: chart.grid }} />
            <ReferenceLine y={0} stroke={chart.axis} />
            <Bar dataKey="faixa" radius={4} isAnimationActive={false}>
              {degraus.map((d, i) => (
                <Cell key={`${d.nome}-${i}`} fill={cor(d)} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </section>

      <div className="ltc-top fade-up">
        <ListaTop titulo="Maiores entradas" eventos={maioresEntradas} onAbrir={onAbrir} />
        <ListaTop titulo="Maiores saídas" eventos={maioresSaidas} onAbrir={onAbrir} />
      </div>
    </>
  )
}

function ListaTop({
  titulo,
  eventos,
  onAbrir,
}: {
  titulo: string
  eventos: EventoCaixa[]
  onAbrir: (e: EventoCaixa) => void
}) {
  return (
    <section className="glass ltc-top-lista">
      <h3>{titulo}</h3>
      {eventos.length === 0 ? (
        <p className="text-faint text-sm">Nenhuma neste período.</p>
      ) : (
        <ol>
          {eventos.map((e) => (
            <li key={e.id}>
              <button type="button" onClick={() => onAbrir(e)}>
                <span className="ltc-top-texto">
                  <strong>{e.titulo}</strong>
                  <small>
                    {dataBr(e.data)} · {e.categoriaRotulo}
                    {e.observacao ? ` · ${e.observacao}` : ''}
                  </small>
                </span>
                <span className={`num ${e.delta >= 0 ? 'pos' : 'neg'}`}>{sinal(e.delta)}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

/* ========================================================================
   Filtros das listas
   ======================================================================== */

function BarraFiltros({
  filtros,
  onChange,
  total,
  mostrando,
}: {
  filtros: Filtros
  onChange: (f: Filtros) => void
  total: number
  mostrando: EventoCaixa[]
}) {
  const ativo = filtrosAtivos(filtros)
  const soma = mostrando.reduce((s, e) => s + e.delta, 0)
  const alternar = (id: Filtros['categorias'][number]) =>
    onChange({
      ...filtros,
      categorias: filtros.categorias.includes(id)
        ? filtros.categorias.filter((c) => c !== id)
        : [...filtros.categorias, id],
    })
  return (
    <div className="ltc-filtros fade-up">
      <div className="toolbar boxed">
        <div className="toolbar-group ltc-busca">
          <label htmlFor="ltc-busca" className="sr-only">
            Buscar
          </label>
          <div className="field-affix">
            <Search size={16} className="affix" />
            <input
              id="ltc-busca"
              className="input"
              placeholder="Buscar: almoço, cliente, observação…"
              value={filtros.busca}
              onChange={(e) => onChange({ ...filtros, busca: e.target.value })}
            />
          </div>
        </div>
        <div className="segmented" role="tablist" aria-label="Direção">
          {(
            [
              ['todas', 'Tudo'],
              ['ENTRADA', 'Entradas'],
              ['SAIDA', 'Saídas'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={filtros.direcao === id}
              className={filtros.direcao === id ? 'active' : undefined}
              onClick={() => onChange({ ...filtros, direcao: id })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="ltc-chips" role="group" aria-label="Tipos">
        {CATEGORIAS.map((c) => {
          const on = filtros.categorias.includes(c.id)
          return (
            <button
              key={c.id}
              type="button"
              className={`ltc-chip${on ? ' on' : ''}`}
              aria-pressed={on}
              onClick={() => alternar(c.id)}
            >
              <i style={{ background: c.cor }} />
              {c.label}
            </button>
          )
        })}
        {ativo && (
          <button type="button" className="btn-link" onClick={() => onChange(FILTROS_VAZIOS)}>
            Limpar filtros
          </button>
        )}
      </div>
      {ativo && (
        <p className="text-sm text-faint">
          Mostrando {mostrando.length} de {total} lançamentos · soma {sinal(soma)}. O saldo de cada
          linha continua contando tudo o que entrou e saiu.
        </p>
      )}
    </div>
  )
}

/* ========================================================================
   Fechamento do mês nas listas
   ======================================================================== */

type MarcaMes = {
  chave: string
  tipo: 'abre' | 'fecha'
  /** Mês que fechou (tipo fecha) ou o mês do bloco que começa (tipo abre). */
  mes: MesFechamento
  /** Mês do bloco do outro lado da linha, se houver. */
  vizinho: MesFechamento | null
  /** Ordem da lista: o vizinho fica acima (recentes) ou abaixo (antigos). */
  recentes: boolean
  saldo: number
  emAndamento: boolean
}

/**
 * Intercala itens ordenados por data com as linhas de fechamento do mês:
 * um cabeçalho no começo da lista e uma linha em cada virada de mês
 * (e no fim, se o último mês já fechou, na ordem do mais antigo).
 */
function comFechamentos<T>(
  itens: T[],
  dataDe: (item: T) => string,
  dia: number,
  recentes: boolean,
  dados: Dados,
  marca: (m: MarcaMes) => ReactNode,
  item: (i: T) => ReactNode,
): ReactNode[] {
  const out: ReactNode[] = []
  const saldoEm = (d: string) => saldoNoDia(dados.serie, d, dados.saldoInicial)
  const info = (m: MesFechamento) => {
    const emAndamento = m.ate >= dados.hoje
    return { emAndamento, saldo: saldoEm(emAndamento ? dados.hoje : m.ate) }
  }
  let anterior: MesFechamento | null = null
  for (const it of itens) {
    const mes = mesDoFato(dataDe(it), dia)
    if (!anterior) {
      out.push(
        marca({ chave: `abre-${mes.mes}`, tipo: 'abre', mes, vizinho: null, recentes, ...info(mes) }),
      )
    } else if (mes.mes !== anterior.mes) {
      // Na ordem recente o mês que fechou é o de baixo (o atual do laço).
      const fechado = recentes ? mes : anterior
      const outro = recentes ? anterior : mes
      out.push(
        marca({
          chave: `fecha-${fechado.mes}`,
          tipo: 'fecha',
          mes: fechado,
          vizinho: outro,
          recentes,
          ...info(fechado),
        }),
      )
    }
    out.push(item(it))
    anterior = mes
  }
  if (!recentes && anterior && anterior.ate < dados.hoje) {
    out.push(
      marca({
        chave: `fecha-${anterior.mes}`,
        tipo: 'fecha',
        mes: anterior,
        vizinho: null,
        recentes,
        ...info(anterior),
      }),
    )
  }
  return out
}

function LinhaMes({ tipo, mes, vizinho, recentes, saldo, emAndamento }: MarcaMes) {
  const periodo = `${dataCurta(mes.de)} a ${dataCurta(mes.ate)}`
  return (
    <div
      className={`ltc-mes ${tipo === 'fecha' ? 'fecha' : 'abre'}`}
      role="separator"
      aria-label={
        tipo === 'fecha' ? `Fechamento de ${mes.nome}` : `${mes.nome}, ${periodo}`
      }
    >
      <span className="ltc-mes-traco" aria-hidden="true" />
      <span className="ltc-mes-texto">
        {tipo === 'fecha' ? (
          <>
            <strong>Fechamento de {mes.nome}</strong>
            <span>
              {emAndamento ? 'fecha' : 'fechou'} em {dataBr(mes.ate)} · saldo{' '}
              {emAndamento ? 'até hoje' : 'no fechamento'} <b>{formatCurrency(saldo)}</b>
            </span>
          </>
        ) : (
          <>
            <strong>{mes.nome}</strong>
            <span>
              {periodo} ·{' '}
              {emAndamento ? (
                <>
                  em andamento · saldo até hoje <b>{formatCurrency(saldo)}</b>
                </>
              ) : (
                <>
                  fechou com <b>{formatCurrency(saldo)}</b>
                </>
              )}
            </span>
          </>
        )}
      </span>
      {vizinho && (
        <span className="ltc-mes-vizinho">
          {recentes ? '↑' : '↓'} {vizinho.nome}
        </span>
      )}
      <span className="ltc-mes-traco" aria-hidden="true" />
    </div>
  )
}

/* ========================================================================
   Linha do tempo (lista por dia)
   ======================================================================== */

function Feed({
  dados,
  eventos,
  filtrado,
  dia,
  onAbrir,
  onDia,
}: {
  dados: Dados
  eventos: EventoCaixa[]
  filtrado: boolean
  dia: number
  onAbrir: (e: EventoCaixa) => void
  onDia: (data: string) => void
}) {
  const [recentes, setRecentes] = useState(true)
  const grupos = useMemo(() => {
    const g = agruparPorDia(eventos)
    return recentes ? g.reverse() : g
  }, [eventos, recentes])

  const mostraSaldoInicial =
    !filtrado && dados.saldoInicialInformado && dados.janela.de <= dados.inicio

  const saldoInicial = mostraSaldoInicial ? (
    <li className="ltc-dia ltc-dia-inicio">
      <div className="ltc-dia-marca" aria-hidden="true">
        <Wallet size={14} />
      </div>
      <div className="glass ltc-evento ltc-evento-inicio">
        <div className="ltc-evento-texto">
          <strong>Saldo inicial do caixa</strong>
          <small>
            Valor informado para o começo de {dataBr(dados.inicio)}. Daqui para frente, tudo o que
            entra e sai muda este número.
          </small>
        </div>
        <span className="num">{formatCurrency(dados.saldoInicial)}</span>
      </div>
    </li>
  ) : null

  if (!grupos.length) {
    return (
      <>
        {saldoInicial && <ol className="ltc-feed">{saldoInicial}</ol>}
        <EmptyState
          compact
          title={filtrado ? 'Nenhum lançamento com esses filtros' : 'Nada entrou nem saiu neste período'}
          description={
            filtrado ? 'Tire algum filtro ou escolha outro período.' : 'Escolha outro período acima.'
          }
        />
      </>
    )
  }

  return (
    <section className="ltc-feed-wrap fade-up">
      <div className="ltc-feed-head">
        <div className="segmented" role="tablist" aria-label="Ordem">
          <button
            type="button"
            role="tab"
            aria-selected={recentes}
            className={recentes ? 'active' : undefined}
            onClick={() => setRecentes(true)}
          >
            Mais recentes primeiro
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={!recentes}
            className={!recentes ? 'active' : undefined}
            onClick={() => setRecentes(false)}
          >
            Mais antigos primeiro
          </button>
        </div>
      </div>
      <ol className="ltc-feed">
        {!recentes && saldoInicial}
        {comFechamentos(
          grupos,
          (g) => g.data,
          dia,
          recentes,
          dados,
          (m) => (
            <li key={`mes-${m.chave}`} className="ltc-mes-li">
              <LinhaMes {...m} />
            </li>
          ),
          (g) => {
            const antes = saldoNoDia(dados.serie, somarDias(g.data, -1), dados.saldoInicial)
            const depois = saldoNoDia(dados.serie, g.data, dados.saldoInicial)
            const liquido = Math.round((depois - antes) * 100) / 100
            const lista = recentes ? [...g.eventos].reverse() : g.eventos
            return (
              <li className="ltc-dia" key={g.data}>
                <div
                  className={`ltc-dia-marca ${liquido > 0 ? 'pos' : liquido < 0 ? 'neg' : ''}`}
                  aria-hidden="true"
                />
                <header className="ltc-dia-head">
                  <button type="button" className="ltc-dia-titulo" onClick={() => onDia(g.data)}>
                    {dataPorExtenso(g.data)}
                  </button>
                  <span className="ltc-dia-saldo">
                    {formatCurrency(antes)} → <strong>{formatCurrency(depois)}</strong>
                    <span className={`num ${liquido >= 0 ? 'pos' : 'neg'}`}>{sinal(liquido)}</span>
                  </span>
                </header>
                <ul className="ltc-dia-eventos">
                  {lista.map((e) => (
                    <li key={e.id}>
                      <EventoLinha evento={e} onAbrir={onAbrir} />
                    </li>
                  ))}
                </ul>
              </li>
            )
          },
        )}
        {recentes && saldoInicial}
      </ol>
    </section>
  )
}

function EventoLinha({
  evento: e,
  onAbrir,
  compacto = false,
}: {
  evento: EventoCaixa
  onAbrir: (e: EventoCaixa) => void
  compacto?: boolean
}) {
  const entrada = e.direcao === 'ENTRADA'
  return (
    <button
      type="button"
      className={`glass ltc-evento${compacto ? ' compacto' : ''}`}
      onClick={() => onAbrir(e)}
    >
      <span className={`ltc-evento-icone ${entrada ? 'pos' : 'neg'}`} aria-hidden="true">
        {entrada ? <ArrowUpRight size={16} /> : <ArrowDownRight size={16} />}
      </span>
      <span className="ltc-evento-texto">
        <strong>{e.titulo}</strong>
        <span className="ltc-evento-cat">
          <i style={{ background: COR_CATEGORIA[e.categoria] }} />
          {e.categoriaRotulo}
          {e.cliente && e.categoria !== 'RECEBIMENTO_VENDA' ? ` · ${e.cliente}` : ''}
        </span>
        {e.observacao && <span className="ltc-evento-obs">“{e.observacao}”</span>}
        {!compacto && (e.lancadoPor || lancadoDepois(e)) && (
          <small>
            {e.lancadoPor ? `Lançado por ${e.lancadoPor}` : 'Lançado'}
            {lancadoDepois(e) && e.lancadoEm
              ? ` em ${new Date(e.lancadoEm).toLocaleDateString('pt-BR')}, com data de ${dataBr(e.data)}`
              : ''}
          </small>
        )}
      </span>
      <span className="ltc-evento-valores">
        <span className={`num ${entrada ? 'pos' : 'neg'}`}>{sinal(e.delta)}</span>
        <small>saldo {formatCurrency(e.saldoDepois)}</small>
      </span>
    </button>
  )
}

/* ========================================================================
   Extrato
   ======================================================================== */

type Ordem = { campo: 'data' | 'valor'; asc: boolean }

function Extrato({
  eventos,
  dados,
  dia,
  onAbrir,
}: {
  eventos: EventoCaixa[]
  dados: Dados
  dia: number
  onAbrir: (e: EventoCaixa) => void
}) {
  const [ordem, setOrdem] = useState<Ordem>({ campo: 'data', asc: true })
  const linhas = useMemo(() => {
    const base = eventos.map((e, i) => ({ e, i }))
    base.sort((a, b) => {
      const d =
        ordem.campo === 'data' ? a.i - b.i : Math.abs(a.e.delta) - Math.abs(b.e.delta) || a.i - b.i
      return ordem.asc ? d : -d
    })
    return base.map((x) => x.e)
  }, [eventos, ordem])

  if (!eventos.length) {
    return <EmptyState compact title="Nenhum lançamento para mostrar" />
  }

  const linha = (e: EventoCaixa) => (
    <tr key={e.id} className="ltc-linha-clicavel" onClick={() => onAbrir(e)}>
      <td>{dataBr(e.data)}</td>
      <td>
        <button type="button" className="ltc-cell-btn" onClick={() => onAbrir(e)}>
          {e.titulo}
        </button>
        {(e.observacao || e.cliente) && (
          <span className="cell-sub">{[e.cliente, e.observacao].filter(Boolean).join(' · ')}</span>
        )}
      </td>
      <td>
        <span className="ltc-evento-cat">
          <i style={{ background: COR_CATEGORIA[e.categoria] }} />
          {e.categoriaRotulo}
        </span>
      </td>
      <td className="num pos">{e.direcao === 'ENTRADA' ? formatCurrency(e.valor) : ''}</td>
      <td className="num neg">{e.direcao === 'SAIDA' ? formatCurrency(e.valor) : ''}</td>
      <td className={`num${e.saldoDepois < 0 ? ' neg' : ''}`}>{formatCurrency(e.saldoDepois)}</td>
    </tr>
  )

  // Em ordem de data, uma linha de fechamento em cada virada de mês.
  const corpo =
    ordem.campo === 'data'
      ? comFechamentos(
          linhas,
          (e) => e.data,
          dia,
          !ordem.asc,
          dados,
          (m) => (
            <tr key={`mes-${m.chave}`} className="ltc-extrato-mes">
              <td colSpan={6}>
                <LinhaMes {...m} />
              </td>
            </tr>
          ),
          linha,
        )
      : linhas.map(linha)

  const cabecalho = (campo: Ordem['campo'], rotulo: string, cls = '') => {
    const ativo = ordem.campo === campo
    return (
      <th
        className={cls}
        aria-sort={ativo ? (ordem.asc ? 'ascending' : 'descending') : 'none'}
      >
        <button
          type="button"
          className="ltc-th-btn"
          onClick={() => setOrdem({ campo, asc: ativo ? !ordem.asc : campo === 'data' })}
        >
          {rotulo} {ativo ? (ordem.asc ? '↑' : '↓') : ''}
        </button>
      </th>
    )
  }

  return (
    <section className="table-wrap scroll glass fade-up ltc-extrato">
      <table className="data">
        <thead>
          <tr>
            {cabecalho('data', 'Data')}
            <th>Descrição</th>
            <th>Tipo</th>
            <th className="num">Entrou</th>
            {cabecalho('valor', 'Saiu', 'num')}
            <th className="num">Saldo</th>
          </tr>
        </thead>
        <tbody>
          {corpo}
        </tbody>
      </table>
    </section>
  )
}

/* ========================================================================
   Por que mudou: o ponto escolhido explicado fato a fato
   ======================================================================== */

function PorQueMudou({
  selecao,
  dados,
  onFechar,
  onAbrir,
  onIrPara,
}: {
  selecao: Selecao
  dados: Dados
  onFechar: () => void
  onAbrir: (e: EventoCaixa) => void
  onIrPara?: () => void
}) {
  const antes = saldoNoDia(dados.serie, somarDias(selecao.de, -1), dados.saldoInicial)
  const depois = saldoNoDia(dados.serie, selecao.ate, dados.saldoInicial)
  const fatos = dados.eventos.filter((e) => e.data >= selecao.de && e.data <= selecao.ate)
  const variacao = Math.round((depois - antes) * 100) / 100
  const foraDaJanela = selecao.de < dados.janela.de || selecao.ate > dados.janela.ate

  return (
    <section className="glass ltc-porque fade-up" aria-live="polite">
      <header>
        <div>
          <p className="section-title">Por que o caixa mudou</p>
          <h3>{selecao.titulo}</h3>
          <p className="ltc-porque-resumo">
            O caixa foi de <strong>{formatCurrency(antes)}</strong> para{' '}
            <strong>{formatCurrency(depois)}</strong>{' '}
            <span className={`num ${variacao >= 0 ? 'pos' : 'neg'}`}>({sinal(variacao)})</span>
            {fatos.length > 0 &&
              ` por causa de ${fatos.length} ${fatos.length === 1 ? 'lançamento' : 'lançamentos'}:`}
          </p>
        </div>
        <button type="button" className="btn-icon" onClick={onFechar} aria-label="Fechar">
          <X size={18} />
        </button>
      </header>
      {foraDaJanela && onIrPara ? (
        <button type="button" className="btn btn-ghost btn-sm" onClick={onIrPara}>
          Abrir o mês deste dia
        </button>
      ) : fatos.length === 0 ? (
        <p className="text-faint text-sm">Nenhum dinheiro entrou nem saiu.</p>
      ) : (
        <ul className="ltc-porque-lista">
          {fatos.map((e) => (
            <li key={e.id}>
              <EventoLinha evento={e} onAbrir={onAbrir} compacto />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/* ========================================================================
   Detalhe de um lançamento
   ======================================================================== */

function EventoDialog({
  evento: e,
  dia,
  onClose,
  onOrigem,
}: {
  evento: EventoCaixa
  dia: number
  onClose: () => void
  onOrigem?: () => void
}) {
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const entrada = e.direcao === 'ENTRADA'
  const registrado = horaBr(e.lancadoEm)
  return (
    <div className="overlay-backdrop" role="presentation" onClick={onClose}>
      <aside
        className="drawer ltc-detalhe"
        role="dialog"
        aria-modal="true"
        aria-label={e.titulo}
        onClick={(ev) => ev.stopPropagation()}
      >
        <div className="dialog-head">
          <div>
            <h3>{e.titulo}</h3>
            <p>
              <span className="ltc-evento-cat">
                <i style={{ background: COR_CATEGORIA[e.categoria] }} />
                {e.categoriaRotulo}
              </span>
            </p>
          </div>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Fechar">
            <X size={18} />
          </button>
        </div>
        <div className="dialog-body">
          <div className={`ltc-detalhe-valor ${entrada ? 'pos' : 'neg'}`}>
            {entrada ? <ArrowUpRight size={22} /> : <ArrowDownRight size={22} />}
            <strong>{sinal(e.delta)}</strong>
            <span>{entrada ? 'entrou no caixa' : 'saiu do caixa'}</span>
          </div>

          <div className="ltc-detalhe-saldo">
            <span>Saldo antes</span>
            <strong>{formatCurrency(e.saldoAntes)}</strong>
            <span aria-hidden="true">→</span>
            <span>Saldo depois</span>
            <strong>{formatCurrency(e.saldoDepois)}</strong>
          </div>

          {e.observacao && (
            <blockquote className="ltc-detalhe-obs">
              <span>Observação</span>“{e.observacao}”
            </blockquote>
          )}

          <dl className="ltc-detalhe-lista">
            <div>
              <dt>Data no caixa</dt>
              <dd>{dataPorExtenso(e.data)}</dd>
            </div>
            <div>
              <dt>Conta no mês</dt>
              <dd>{rotuloMesFechamento(mesDoFato(e.data, dia))}</dd>
            </div>
            {e.cliente && e.categoria !== 'RECEBIMENTO_VENDA' && (
              <div>
                <dt>Cliente</dt>
                <dd>{e.cliente}</dd>
              </div>
            )}
            {e.detalhes.map((d) => (
              <div key={d.rotulo}>
                <dt>{d.rotulo}</dt>
                <dd>{d.valor}</dd>
              </div>
            ))}
            <div>
              <dt>Lançado por</dt>
              <dd>{e.lancadoPor ?? '—'}</dd>
            </div>
            {registrado && (
              <div>
                <dt>Registrado em</dt>
                <dd>
                  <Clock size={13} /> {registrado}
                  {lancadoDepois(e) && (
                    <small className="ltc-detalhe-retro">
                      Lançado depois do dia em que o dinheiro {entrada ? 'entrou' : 'saiu'}
                    </small>
                  )}
                </dd>
              </div>
            )}
          </dl>
        </div>
        {onOrigem && (
          <div className="dialog-foot">
            <button type="button" className="btn btn-ghost" onClick={onOrigem}>
              <ExternalLink size={16 } />
              {e.origem.tipo === 'DESPESA_FIXA' ? 'Abrir despesas fixas' : 'Abrir lançamentos'}
            </button>
          </div>
        )}
      </aside>
    </div>
  )
}
