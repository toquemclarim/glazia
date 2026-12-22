import { BadgePercent, Check, History } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { ExportButtons } from '../components/ExportButtons'
import { ChartTooltip } from '../components/ui/ChartTooltip'
import { DeltaBadge } from '../components/ui/DeltaBadge'
import { GlaziaSpinner } from '../components/ui/GlaziaSpinner'
import { KpiCard } from '../components/ui/KpiCard'
import { PageHeader } from '../components/ui/PageHeader'
import { StatusBadge } from '../components/ui/StatusBadge'
import { useToast } from '../components/ui/toast-context'
import { useApp } from '../context/AppContext'
import {
  BAR_MAX,
  BAR_RADIUS_H,
  BAR_RADIUS_V,
  eixo,
  formatEixoBRL,
  useChartTheme,
} from '../lib/chartTheme'
import { mesAnterior, variacaoPercentual } from '../lib/comparativo'
import {
  informarSaldoCaixaInicial,
  marcarContaRecebida,
  obterPainelSocios,
  obterResultado,
} from '../services/api'
import { onTourAction } from '../tour/events'
import type { ContaAReceberItem, PainelSocios, ResultadoMensal } from '../types'
import {
  capitalize,
  formatCurrency,
  formatMonthLabel,
  textoSemCodigoInterno,
} from '../utils/format'
import {
  formatDiaCurto,
  hojeLocalIso,
  mesAtualComercial,
  normalizarDiaInicio,
  periodoDoMes,
  periodoVisivel,
  rotuloComPeriodo,
  rotuloPeriodo,
} from '../utils/periodo'
import { caixaExibidoPositivo, temPosicaoCaixa, valorCaixaExibido } from '../utils/caixaPosicao'
import { rotuloTipoCor } from '../utils/coresVenda'

/** 6 meses passados + atual + 6 futuros (ordem cronológica). */
function monthOptions() {
  const base = new Date()
  const meses: string[] = []
  for (let offset = 6; offset >= -6; offset -= 1) {
    const date = new Date(
      Date.UTC(base.getUTCFullYear(), base.getUTCMonth() - offset, 1),
    )
    meses.push(
      `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`,
    )
  }
  return meses
}

function formatData(iso: string) {
  return iso.split('-').reverse().join('/')
}

export function Analise() {
  const {
    error: authError,
    usuario,
    podeVerCaixa,
    podeEditarCaixa,
    atualizarUsuario,
    navigateWithLoading,
  } = useApp()
  const navigate = useNavigate()
  const chart = useChartTheme()
  const toast = useToast()
  const diaInicio = normalizarDiaInicio(usuario?.diaInicioPeriodo)
  const analiseInicio = usuario?.analiseInicio ?? null
  const meses = useMemo(
    () =>
      monthOptions().filter((item) =>
        periodoVisivel(periodoDoMes(item, diaInicio), analiseInicio),
      ),
    [diaInicio, analiseInicio],
  )
  const [mes, setMes] = useState(() => mesAtualComercial(diaInicio))
  const [painel, setPainel] = useState<PainelSocios | null>(null)
  const [anterior, setAnterior] = useState<ResultadoMensal | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [confirmReceber, setConfirmReceber] =
    useState<ContaAReceberItem | null>(null)
  const [receberModo, setReceberModo] = useState<'escolher' | 'menor'>('escolher')
  const [valorMenor, setValorMenor] = useState('')
  const [erroReceber, setErroReceber] = useState<string | null>(null)
  const [recebendoId, setRecebendoId] = useState<string | null>(null)
  /** Dia em que o dinheiro entrou; padrão hoje. */
  const [dataRecebimento, setDataRecebimento] = useState(() => hojeLocalIso())
  const [editandoSaldo, setEditandoSaldo] = useState(false)
  const [textoSaldo, setTextoSaldo] = useState('')
  const [erroSaldo, setErroSaldo] = useState<string | null>(null)
  const [salvandoSaldo, setSalvandoSaldo] = useState(false)
  const [tourDemoReceber, setTourDemoReceber] = useState<
    'off' | 'escolher' | 'menor'
  >('off')

  const podeReceber = podeEditarCaixa

  const abrirReceber = (item: ContaAReceberItem) => {
    setDataRecebimento(hojeLocalIso())
    setConfirmReceber(item)
    setReceberModo('escolher')
    setValorMenor('')
    setErroReceber(null)
  }

  const fecharReceber = () => {
    setConfirmReceber(null)
    setReceberModo('escolher')
    setValorMenor('')
    setErroReceber(null)
  }

  const carregar = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setPainel(await obterPainelSocios(mes))
    } catch (cause: unknown) {
      setPainel(null)
      setError(
        cause instanceof Error
          ? cause.message
          : 'Não foi possível carregar a análise',
      )
    } finally {
      setLoading(false)
    }
  }, [mes, usuario?.saldoCaixaInicial])

  useEffect(() => {
    void carregar()
  }, [carregar])

  // Base de comparação: o resultado do mês anterior (só leitura).
  useEffect(() => {
    let active = true
    obterResultado(mesAnterior(mes))
      .then((res) => {
        if (active) setAnterior(res)
      })
      .catch(() => {
        if (active) setAnterior(null)
      })
    return () => {
      active = false
    }
  }, [mes])

  useEffect(() => {
    return onTourAction((action) => {
      if (action === 'reset-feature-demo') {
        setTourDemoReceber('off')
      }
      if (action === 'open-receber-demo') {
        setTourDemoReceber('escolher')
      }
      if (action === 'receber-demo-menor') {
        setTourDemoReceber('menor')
      }
    })
  }, [])

  const confirmarRecebimento = async (valorRecebido?: number) => {
    if (!confirmReceber) return
    setRecebendoId(confirmReceber.idTransacao)
    setErroReceber(null)
    try {
      const hoje = hojeLocalIso()
      await marcarContaRecebida(
        confirmReceber.idTransacao,
        valorRecebido,
        dataRecebimento && dataRecebimento !== hoje ? dataRecebimento : undefined,
      )
      const quem =
        confirmReceber.cliente ||
        textoSemCodigoInterno(confirmReceber.descricao) ||
        'Parcela'
      toast.success(
        'Recebimento registrado',
        `${quem} · ${formatCurrency(valorRecebido ?? confirmReceber.valorPrevisto)}`,
      )
      fecharReceber()
      await carregar()
    } catch (cause) {
      setErroReceber(
        cause instanceof Error
          ? cause.message
          : 'Não foi possível confirmar o recebimento',
      )
    } finally {
      setRecebendoId(null)
    }
  }

  const confirmarValorMenor = () => {
    if (!confirmReceber) return
    const pago = Number(String(valorMenor).replace(',', '.'))
    if (!(pago > 0) || Number.isNaN(pago)) {
      setErroReceber('Informe quanto foi pago')
      return
    }
    if (pago > confirmReceber.valorPrevisto + 0.001) {
      setErroReceber('O valor pago não pode ser maior que o saldo em aberto')
      return
    }
    void confirmarRecebimento(Math.round(pago * 100) / 100)
  }

  async function salvarSaldoInicial() {
    const limpo = textoSaldo.trim().replace(/\s/g, '')
    const normalizado = limpo.includes(',')
      ? limpo.replace(/\./g, '').replace(',', '.')
      : limpo
    const valor = Number(normalizado)
    if (!limpo || !Number.isFinite(valor)) {
      setErroSaldo('Informe o valor que havia em caixa')
      return
    }
    setSalvandoSaldo(true)
    setErroSaldo(null)
    try {
      const resposta = await informarSaldoCaixaInicial(
        Math.round(valor * 100) / 100,
      )
      atualizarUsuario({ saldoCaixaInicial: resposta.saldoCaixaInicial })
      setEditandoSaldo(false)
    } catch (falha) {
      setErroSaldo(
        falha instanceof Error
          ? falha.message
          : 'Não foi possível guardar o saldo',
      )
    } finally {
      setSalvandoSaldo(false)
    }
  }

  const resultado = painel?.resultado
  const rentabilidade = painel?.rentabilidade
  const custosFixos = painel?.custosFixos
  const projecao = painel?.projecao
  const visaoMes = painel?.visaoMes
  const fluxoCaixa = painel?.fluxoCaixa
  const posicaoAtiva = temPosicaoCaixa(fluxoCaixa)
  const caixaNumero = valorCaixaExibido(fluxoCaixa)
  const caixaNoAzul = caixaExibidoPositivo(fluxoCaixa)
  const contasAReceber = painel?.contasAReceber
  const ehProjecao = Boolean(visaoMes?.ehProjecao)
  const mesAtual = painel?.periodo?.mesAtual ?? mesAtualComercial(diaInicio)
  const rotuloMes = painel?.periodo
    ? rotuloComPeriodo(painel.mes, painel.periodo)
    : rotuloPeriodo(mes, diaInicio)

  // Comparação só faz sentido para mês realizado.
  const comparar = !ehProjecao && anterior
  const deltaLabel = 'vs. mês anterior'

  // Cor por papel, não por categoria: receita em bronze, custos em taupe.
  const confrontoData = [
    { nome: 'Faturamento', valor: resultado?.faturamento ?? 0, fill: chart.receita },
    {
      nome: 'Custos variáveis',
      valor: resultado?.custosVariaveis ?? 0,
      fill: chart.custo,
    },
    { nome: 'Custos fixos', valor: resultado?.custosFixos ?? 0, fill: chart.custo },
  ]

  const corLucro = (valor: number) => (valor < 0 ? chart.negativo : chart.receita)
  const temNegativo = (lista?: { lucro: number }[]) =>
    (lista ?? []).some((item) => item.lucro < 0)

  return (
    <div className="analise">
      <PageHeader
        eyebrow={rotuloMes}
        title="Análise financeira"
        description="Análise do mês (o que foi vendido) e fluxo de caixa (o que entrou e saiu de dinheiro) — são leituras diferentes."
        actions={
          <>
            <div className="month-select" data-tour="analise-mes">
              <label htmlFor="mes" className="sr-only">
                Mês
              </label>
              <select
                id="mes"
                value={mes}
                onChange={(event) => setMes(event.target.value)}
              >
                {meses.map((item) => {
                  const futuro = item > mesAtual
                  return (
                    <option key={item} value={item}>
                      {rotuloPeriodo(item, diaInicio)}
                      {futuro ? ' · projeção' : item === mesAtual ? ' · atual' : ''}
                    </option>
                  )
                })}
              </select>
            </div>
            <ExportButtons painel={painel} disabled={loading || !painel} />
          </>
        }
      />

      {(error || authError) && (
        <div className="notice analise-aviso" data-tone="neg" role="alert">
          {error || authError}
        </div>
      )}

      {loading && (
        <div className="glass loading-inline analise-aviso">
          <GlaziaSpinner size={20} /> Carregando indicadores…
        </div>
      )}

      {ehProjecao && visaoMes && (
        <section className="analise-projecao glass fade-up">
          <header>
            <p className="section-title">Projeção</p>
            <h2>{rotuloMes} ainda não começou</h2>
            <p>
              Números abaixo são uma projeção com base em contas a receber
              previstas, custos fixos vigentes e a meta de faturamento que a
              empresa precisa bater no mês.
            </p>
          </header>
          <div className="analise-projecao-grid">
            <div>
              <span>Contas a receber</span>
              <strong>{formatCurrency(visaoMes.entradasPrevistas)}</strong>
            </div>
            <div>
              <span>Custos fixos vigentes</span>
              <strong>{formatCurrency(visaoMes.custosFixosVigentes)}</strong>
            </div>
            <div>
              <span>Meta de faturamento</span>
              <strong>
                {visaoMes.metaFaturamento != null
                  ? formatCurrency(visaoMes.metaFaturamento)
                  : '—'}
              </strong>
            </div>
            <div>
              <span>Cobre os fixos?</span>
              <strong className={visaoMes.cobreCustosFixos ? 'ok' : 'warn'}>
                {visaoMes.cobreCustosFixos ? 'Sim' : 'Não'}
                {' · '}
                {formatCurrency(visaoMes.sobraOuFalta)}
              </strong>
            </div>
          </div>
          <p className="analise-projecao-nota">{visaoMes.regraMeta}</p>
        </section>
      )}

      <section className="analise-dupla fade-up fade-up-delay-1">
        <div
          data-tour="analise-veredicto"
          className={`glass analise-bloco ${resultado?.lucrativo ? 'profit' : 'deficit'}`}
        >
          <header>
            <div className="analise-bloco-titulo">
              <p className="section-title">Análise do mês · DRE</p>
              <StatusBadge tone={ehProjecao ? 'info' : resultado?.lucrativo ? 'pos' : 'neg'}>
                {ehProjecao
                  ? 'Projeção do resultado'
                  : resultado?.lucrativo
                    ? 'Mês rentável'
                    : 'Mês não rentável'}
              </StatusBadge>
            </div>
            <p>
              Baseado no que foi <strong>vendido</strong>{' '}
              {painel?.periodo && painel.periodo.diaInicio > 1 ? (
                <>
                  de {formatDiaCurto(painel.periodo.inicio)} a{' '}
                  {formatDiaCurto(painel.periodo.fim)} (data da venda).
                </>
              ) : (
                <>em {capitalize(formatMonthLabel(mes))} (data da venda).</>
              )}{' '}
              Sem venda no mês, o resultado operacional pode ficar negativo —
              mesmo que o caixa esteja positivo.
            </p>
          </header>
          <div className="analise-bloco-destaque">
            <span className="analise-bloco-rotulo">Resultado operacional</span>
            <div className="analise-bloco-valor">
              {resultado && resultado.lucroOperacional > 0 ? '+' : ''}
              {formatCurrency(resultado?.lucroOperacional ?? 0)}
            </div>
            {comparar && (
              <DeltaBadge
                value={variacaoPercentual(
                  resultado?.lucroOperacional,
                  anterior.lucroOperacional,
                )}
                label={deltaLabel}
              />
            )}
          </div>
          <div className="analise-bloco-grid">
            <div>
              <span>Faturamento</span>
              <strong>{formatCurrency(resultado?.faturamento ?? 0)}</strong>
              {comparar && (
                <DeltaBadge
                  value={variacaoPercentual(resultado?.faturamento, anterior.faturamento)}
                />
              )}
            </div>
            <div>
              <span>Custos variáveis</span>
              <strong>{formatCurrency(resultado?.custosVariaveis ?? 0)}</strong>
              <small className="analise-cv-split">
                Vendas{' '}
                {formatCurrency(resultado?.custosVariaveisVenda ?? 0)}
                {' · '}
                Sem venda{' '}
                {formatCurrency(resultado?.custosVariaveisEstoque ?? 0)}
              </small>
              {comparar && (
                <DeltaBadge
                  invert
                  value={variacaoPercentual(
                    resultado?.custosVariaveis,
                    anterior.custosVariaveis,
                  )}
                />
              )}
            </div>
            <div>
              <span>Custos fixos</span>
              <strong>{formatCurrency(resultado?.custosFixos ?? 0)}</strong>
              {comparar && (
                <DeltaBadge
                  invert
                  value={variacaoPercentual(resultado?.custosFixos, anterior.custosFixos)}
                />
              )}
            </div>
            <div>
              <span>Meta confortável</span>
              <strong>
                {visaoMes?.metaFaturamento == null
                  ? '—'
                  : formatCurrency(visaoMes.metaFaturamento)}
              </strong>
            </div>
          </div>
          {(resultado?.custosEstoqueMes?.length ?? 0) > 0 && (
            <div className="analise-estoque-list">
              <p className="analise-estoque-title">Custos sem venda no mês (despesas e perdas)</p>
              <ul>
                {resultado!.custosEstoqueMes!.map((c) => (
                  <li key={c.idCusto}>
                    <span>
                      {[c.tipoCusto, c.descricao].filter(Boolean).join(' · ')}
                      <small>
                        {' '}
                        {c.quantidade.toLocaleString('pt-BR')} ×{' '}
                        {formatCurrency(c.valorUnitario)}
                        {c.observacao ? ` · ${c.observacao}` : ''}
                      </small>
                    </span>
                    <strong>{formatCurrency(c.valor)}</strong>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {podeVerCaixa && (
          <div
            data-tour="analise-caixa"
            className={`glass analise-bloco ${caixaNoAzul ? 'profit' : 'deficit'}`}
          >
            <header>
              <div className="analise-bloco-titulo">
                <p className="section-title">Fluxo de caixa</p>
                <StatusBadge
                  tone={
                    posicaoAtiva
                      ? caixaNoAzul
                        ? 'pos'
                        : 'neg'
                      : fluxoCaixa?.caixaPositivoRealizado
                        ? 'pos'
                        : fluxoCaixa?.caixaPositivoPrevisto
                          ? 'info'
                          : 'neg'
                  }
                >
                  {posicaoAtiva
                    ? caixaNoAzul
                      ? 'Caixa no azul'
                      : 'Caixa apertado'
                    : fluxoCaixa?.caixaPositivoRealizado
                      ? 'Caixa no azul'
                      : fluxoCaixa?.caixaPositivoPrevisto
                        ? 'Caixa previsto positivo'
                        : 'Caixa apertado'}
                </StatusBadge>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm analise-linha-tempo-btn"
                  onClick={() => navigateWithLoading(() => navigate('/caixa/linha-do-tempo'))}
                >
                  <History size={14} /> Linha do tempo do caixa
                  <span className="tag">Novidade</span>
                </button>
              </div>
              <p>
                {posicaoAtiva ? (
                  'Posição de caixa até o fim deste mês: saldo inicial mais o que entrou e saiu desde o início da análise.'
                ) : (
                  <>
                    Dinheiro que <strong>entra e sai</strong> no mês — inclui
                    recebimentos de vendas de meses anteriores. Marcar como
                    Recebido nas contas a receber atualiza o caixa realizado.
                  </>
                )}
              </p>
            </header>
            <div className="analise-bloco-destaque">
              <span className="analise-bloco-rotulo">
                {posicaoAtiva ? 'Posição de caixa' : 'Saldo do mês'}
              </span>
              <div className="analise-bloco-valor">
                {caixaNumero > 0 ? '+' : ''}
                {formatCurrency(caixaNumero)}
              </div>
            </div>
            <div className="analise-bloco-grid">
              {posicaoAtiva && (
                <div>
                  <span>
                    {fluxoCaixa?.analiseInicio &&
                    painel?.periodo &&
                    painel.periodo.inicio <= fluxoCaixa.analiseInicio
                      ? `Saldo em ${formatData(fluxoCaixa.analiseInicio)}`
                      : 'Saldo no início do mês'}
                  </span>
                  <strong>{formatCurrency(fluxoCaixa?.saldoInicioMes ?? 0)}</strong>
                </div>
              )}
              <div>
                <span>Entradas previstas</span>
                <strong>{formatCurrency(fluxoCaixa?.entradasPrevistas ?? 0)}</strong>
              </div>
              <div>
                <span>Entradas recebidas</span>
                <strong className="ok">
                  {formatCurrency(fluxoCaixa?.entradasRecebidas ?? 0)}
                </strong>
              </div>
              <div>
                <span>Saídas pagas</span>
                <strong>{formatCurrency(fluxoCaixa?.saidasPagas ?? 0)}</strong>
              </div>
              <div>
                <span>Saldo previsto</span>
                <strong
                  className={(fluxoCaixa?.saldoPrevisto ?? 0) >= 0 ? 'ok' : 'warn'}
                >
                  {formatCurrency(fluxoCaixa?.saldoPrevisto ?? 0)}
                </strong>
              </div>
            </div>
            {posicaoAtiva && podeEditarCaixa && (
              <div className="analise-saldo-edit">
                {editandoSaldo ? (
                  <div className="field">
                    <label htmlFor="corrigir-saldo-inicial">
                      Saldo de caixa em{' '}
                      {formatData(fluxoCaixa?.analiseInicio ?? analiseInicio ?? '')}
                    </label>
                    <div className="field-affix">
                      <span className="affix">R$</span>
                      <input
                        id="corrigir-saldo-inicial"
                        inputMode="decimal"
                        value={textoSaldo}
                        disabled={salvandoSaldo}
                        onChange={(event) => {
                          setTextoSaldo(event.target.value)
                          setErroSaldo(null)
                        }}
                      />
                    </div>
                    <div className="form-actions">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={salvandoSaldo}
                        onClick={() => {
                          setEditandoSaldo(false)
                          setErroSaldo(null)
                        }}
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={salvandoSaldo}
                        aria-busy={salvandoSaldo || undefined}
                        onClick={() => void salvarSaldoInicial()}
                      >
                        {salvandoSaldo ? (
                          <>
                            <GlaziaSpinner size={14} /> Guardando…
                          </>
                        ) : (
                          'Usar este saldo'
                        )}
                      </button>
                    </div>
                    {erroSaldo && <p className="field-error">{erroSaldo}</p>}
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      const atual = fluxoCaixa?.saldoCaixaInicial
                      setTextoSaldo(
                        atual == null
                          ? ''
                          : atual.toLocaleString('pt-BR', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            }),
                      )
                      setErroSaldo(null)
                      setEditandoSaldo(true)
                    }}
                  >
                    Corrigir saldo inicial
                  </button>
                )}
              </div>
            )}
            {visaoMes?.leitura && (
              <p className="analise-bloco-nota">{visaoMes.leitura}</p>
            )}
          </div>
        )}
      </section>

      {podeVerCaixa && (
        <section
          className="glass analise-receber fade-up fade-up-delay-2"
          data-tour="analise-contas-receber"
        >
          <header className="panel-head">
            <div>
              <h3>Contas a receber · entradas do mês no caixa</h3>
              <p>
                Ao marcar Recebido, o valor passa a contar no caixa realizado —
                não altera o faturamento da análise do mês.
              </p>
            </div>
            <div className="analise-receber-totais">
              <div>
                <span>Previsto</span>
                <strong>{formatCurrency(contasAReceber?.totalPrevisto ?? 0)}</strong>
              </div>
              <div>
                <span>Recebido</span>
                <strong className="ok">
                  {formatCurrency(contasAReceber?.totalRecebido ?? 0)}
                </strong>
              </div>
            </div>
          </header>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th className="date">Vencimento</th>
                  <th>Cliente / descrição</th>
                  <th className="num">Valor</th>
                  <th>Status</th>
                  {podeReceber && <th className="actions">Ação</th>}
                </tr>
              </thead>
              <tbody>
                {(contasAReceber?.itens.length ?? 0) === 0 ? (
                  <tr className="table-empty">
                    <td colSpan={podeReceber ? 5 : 4}>
                      Nenhuma entrada prevista neste mês
                    </td>
                  </tr>
                ) : (
                  contasAReceber?.itens.map((item) => (
                    <tr key={item.idTransacao}>
                      <td className="date">{formatData(item.dataVencimento)}</td>
                      <td className="strong">
                        {item.cliente ||
                          textoSemCodigoInterno(item.descricao) ||
                          '—'}
                        {item.dataVenda && (
                          <span className="cell-sub">
                            Venda em {formatData(item.dataVenda)}
                            {item.descricao?.toLowerCase().startsWith('sinal')
                              ? ' · Sinal'
                              : item.descricao
                                    ?.toLowerCase()
                                    .includes('saldo a receber')
                                ? ' · Saldo a receber'
                                : ''}
                          </span>
                        )}
                      </td>
                      <td className="num">{formatCurrency(item.valorPrevisto)}</td>
                      <td>
                        <StatusBadge tone={item.recebido ? 'pos' : 'warn'}>
                          {item.recebido ? 'Recebido' : 'Em aberto'}
                        </StatusBadge>
                        {item.dataPagamento && (
                          <span className="cell-sub">
                            {formatData(item.dataPagamento)}
                          </span>
                        )}
                      </td>
                      {podeReceber && (
                        <td className="actions">
                          {item.recebido ? (
                            <span className="cell-muted">—</span>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              data-tour="analise-receber-btn"
                              disabled={recebendoId === item.idTransacao}
                              onClick={() => abrirReceber(item)}
                            >
                              <Check size={14} /> Recebido
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className="kpi-row fade-up" data-tour="analise-stats">
        <KpiCard
          label="Entradas previstas (próximo mês)"
          value={formatCurrency(projecao?.entradasPrevistas ?? 0)}
          tone="accent"
        />
        <KpiCard
          label="Cobre custos fixos?"
          value={projecao?.cobreCustosFixos ? 'Sim' : 'Não'}
          tone={projecao?.cobreCustosFixos ? 'pos' : 'neg'}
          tonedValue
        />
        <KpiCard
          label="Ponto de equilíbrio"
          value={
            visaoMes?.pontoEquilibrio == null
              ? '—'
              : formatCurrency(visaoMes.pontoEquilibrio)
          }
        />
        <KpiCard
          label="Produto mais rentável"
          value={rentabilidade?.maisRentavel?.produto ?? '—'}
          small
        />
      </div>

      <div className="charts-grid fade-up fade-up-delay-3" data-tour="analise-charts">
        <div className="glass chart-panel">
          <h3>Confronto do mês</h3>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={confrontoData} maxBarSize={BAR_MAX * 2}>
              <CartesianGrid stroke={chart.grid} vertical={false} />
              <XAxis dataKey="nome" {...eixo(chart, 12)} />
              <YAxis {...eixo(chart)} width={72} tickFormatter={formatEixoBRL} />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: chart.grid }} />
              <Bar dataKey="valor" name="Valor" radius={BAR_RADIUS_V}>
                {confrontoData.map((entry) => (
                  <Cell key={entry.nome} fill={entry.fill} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="glass chart-panel">
          <h3>Lucro por linha</h3>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart
              data={rentabilidade?.porLinha ?? []}
              layout="vertical"
              margin={{ left: 8 }}
              maxBarSize={BAR_MAX}
            >
              <CartesianGrid stroke={chart.grid} horizontal={false} />
              <XAxis type="number" {...eixo(chart)} tickFormatter={formatEixoBRL} />
              <YAxis
                type="category"
                dataKey="linha"
                width={90}
                {...eixo(chart, 12)}
              />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: chart.grid }} />
              {temNegativo(rentabilidade?.porLinha) && (
                <ReferenceLine x={0} stroke={chart.axis} />
              )}
              <Bar dataKey="lucro" name="Lucro" radius={BAR_RADIUS_H}>
                {(rentabilidade?.porLinha ?? []).map((item) => (
                  <Cell key={item.linha} fill={corLucro(item.lucro)} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="glass chart-panel">
          <h3>Lucro por produto</h3>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={rentabilidade?.porProduto ?? []} maxBarSize={BAR_MAX}>
              <CartesianGrid stroke={chart.grid} vertical={false} />
              <XAxis dataKey="produto" {...eixo(chart, 12)} />
              <YAxis {...eixo(chart)} width={72} tickFormatter={formatEixoBRL} />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: chart.grid }} />
              {temNegativo(rentabilidade?.porProduto) && (
                <ReferenceLine y={0} stroke={chart.axis} />
              )}
              <Bar dataKey="lucro" name="Lucro" radius={BAR_RADIUS_V}>
                {(rentabilidade?.porProduto ?? []).map((item) => (
                  <Cell key={item.produto} fill={corLucro(item.lucro)} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="glass chart-panel">
          <h3>Lucro por cliente</h3>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart
              data={rentabilidade?.porCliente ?? []}
              layout="vertical"
              margin={{ left: 8 }}
              maxBarSize={BAR_MAX}
            >
              <CartesianGrid stroke={chart.grid} horizontal={false} />
              <XAxis type="number" {...eixo(chart)} tickFormatter={formatEixoBRL} />
              <YAxis
                type="category"
                dataKey="cliente"
                width={110}
                {...eixo(chart)}
              />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: chart.grid }} />
              {temNegativo(rentabilidade?.porCliente) && (
                <ReferenceLine x={0} stroke={chart.axis} />
              )}
              <Bar dataKey="lucro" name="Lucro" radius={BAR_RADIUS_H}>
                {(rentabilidade?.porCliente ?? []).map((item) => (
                  <Cell key={item.cliente} fill={corLucro(item.lucro)} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
          {(rentabilidade?.porCliente?.length ?? 0) === 0 && (
            <p className="chart-note">Sem vendas com cliente neste mês.</p>
          )}
        </div>

        <div className="glass chart-panel analise-tabela-painel">
          <h3>Custos fixos / vencimentos</h3>
          <div className="table-wrap">
            <table className="data compact">
              <thead>
                <tr>
                  <th>Descrição</th>
                  <th className="date">Vencimento</th>
                  <th className="num">Valor</th>
                </tr>
              </thead>
              <tbody>
                {(custosFixos?.itens.length ?? 0) === 0 ? (
                  <tr className="table-empty">
                    <td colSpan={3}>Nenhuma parcela vence neste mês</td>
                  </tr>
                ) : (
                  custosFixos?.itens.map((item) => (
                    <tr key={`${item.dataVencimento}-${item.categoria}-${item.subcategoria}`}>
                      <td className="strong">
                        {item.categoria}
                        {item.subcategoria ? ` / ${item.subcategoria}` : ''}
                      </td>
                      <td className="date">{item.dataVencimento}</td>
                      <td className="num">
                        {(item.valorAcrescimo ?? 0) > 0 && (
                          <span
                            className="analise-juros"
                            role="img"
                            title={`Inclui ${formatCurrency(item.valorAcrescimo!)} de juros, multa ou taxas (valor padrão ${formatCurrency(item.valorPrevisto)})`}
                            aria-label={`Inclui ${formatCurrency(item.valorAcrescimo!)} de juros, multa ou taxas`}
                          >
                            <BadgePercent size={13} aria-hidden="true" />
                          </span>
                        )}
                        {formatCurrency(item.valorRealizado ?? item.valorPrevisto)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <section className="glass analise-tabela">
        <header className="panel-head">
          <div>
            <h3>Cores informadas no mês</h3>
            <p>
              Conta itens e peças em que a cor foi preenchida. O mesmo item pode
              aparecer em mais de uma cor, então esta tabela não soma o
              faturamento.
            </p>
          </div>
        </header>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Tipo</th>
                <th>Cor</th>
                <th className="num">Itens</th>
                <th className="num">Peças</th>
              </tr>
            </thead>
            <tbody>
              {(rentabilidade?.mixPorSlot?.length ?? 0) === 0 ? (
                <tr className="table-empty">
                  <td colSpan={4}>Sem cores lançadas neste mês</td>
                </tr>
              ) : (
                rentabilidade?.mixPorSlot?.map((item) => (
                  <tr key={`${item.slot}-${item.cor}`}>
                    <td className="strong">{rotuloTipoCor(item.slot)}</td>
                    <td>{item.cor}</td>
                    <td className="num">{item.qtdItens}</td>
                    <td className="num">{item.quantidade.toLocaleString('pt-BR')}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="glass analise-tabela">
        <header className="panel-head">
          <div>
            <h3>Ranking de rentabilidade por produto</h3>
            <p>
              Lucro da venda: receita menos o custo lançado nela. Custos sem venda e
              custo fixo ficam na DRE.
            </p>
          </div>
        </header>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th className="num">#</th>
                <th>Produto</th>
                <th>Linha</th>
                <th className="num">Receita</th>
                <th className="num">Custo</th>
                <th className="num">Lucro</th>
              </tr>
            </thead>
            <tbody>
              {(rentabilidade?.porProduto.length ?? 0) === 0 ? (
                <tr className="table-empty">
                  <td colSpan={6}>Sem dados de rentabilidade neste mês</td>
                </tr>
              ) : (
                rentabilidade?.porProduto.map((item, index) => (
                  <tr key={item.produto}>
                    <td className="num cell-muted">{index + 1}</td>
                    <td className="strong">{item.produto}</td>
                    <td>{item.linha ?? '—'}</td>
                    <td className="num">{formatCurrency(item.receita)}</td>
                    <td className="num">{formatCurrency(item.custo)}</td>
                    <td className={`num strong ${item.lucro >= 0 ? 'pos' : 'neg'}`}>
                      {formatCurrency(item.lucro)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {confirmReceber && (
        <div className="df-drawer-backdrop" role="presentation">
          <div
            className="df-confirm df-confirm-wide glass"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="analise-receber-title"
          >
            <h3 id="analise-receber-title">Quanto foi pago?</h3>
            <p>
              <strong>
                {confirmReceber.cliente ||
                  textoSemCodigoInterno(confirmReceber.descricao) ||
                  'Esta parcela'}
              </strong>
              {' · '}
              saldo em aberto {formatCurrency(confirmReceber.valorPrevisto)}.
              O valor entra no <strong>fluxo de caixa</strong> do mês em que
              foi recebido — a DRE não muda.
            </p>
            <div className="field df-confirm-field">
              <label htmlFor="analise-recebido-em">Recebido em</label>
              <input
                id="analise-recebido-em"
                type="date"
                value={dataRecebimento}
                min={analiseInicio ?? undefined}
                max={hojeLocalIso()}
                disabled={Boolean(recebendoId)}
                onChange={(e) =>
                  setDataRecebimento(e.target.value || hojeLocalIso())
                }
              />
            </div>
            {receberModo === 'escolher' ? (
              <div className="df-confirm-stack">
                <button
                  type="button"
                  className="btn btn-accent"
                  disabled={Boolean(recebendoId)}
                  aria-busy={Boolean(recebendoId) || undefined}
                  onClick={() => void confirmarRecebimento()}
                >
                  {recebendoId ? (
                    <>
                      <GlaziaSpinner size={16} /> Confirmando…
                    </>
                  ) : (
                    `Recebi o valor total (${formatCurrency(confirmReceber.valorPrevisto)})`
                  )}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={Boolean(recebendoId)}
                  onClick={() => {
                    setReceberModo('menor')
                    setErroReceber(null)
                  }}
                >
                  Recebi um valor menor
                </button>
              </div>
            ) : (
              <>
                <div className="field df-confirm-field">
                  <label htmlFor="valor-recebido">Valor pago (R$)</label>
                  <input
                    id="valor-recebido"
                    inputMode="decimal"
                    placeholder="0,00"
                    value={valorMenor}
                    autoFocus
                    onChange={(e) => {
                      setValorMenor(e.target.value)
                      setErroReceber(null)
                    }}
                  />
                </div>
                {(() => {
                  const pago = Number(String(valorMenor).replace(',', '.'))
                  const valido =
                    pago > 0 && pago <= confirmReceber.valorPrevisto + 0.001
                  if (!valido) return null
                  const pendente =
                    Math.round((confirmReceber.valorPrevisto - pago) * 100) /
                    100
                  return (
                    <p className="df-confirm-saldo">
                      {pendente > 0
                        ? `Ficará pendente ${formatCurrency(pendente)} para marcar depois.`
                        : 'Esse valor quita o saldo em aberto.'}
                    </p>
                  )
                })()}
                {erroReceber && (
                  <p className="lanc-error df-confirm-field">{erroReceber}</p>
                )}
                <div className="df-form-actions">
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={Boolean(recebendoId)}
                    onClick={() => {
                      setReceberModo('escolher')
                      setValorMenor('')
                      setErroReceber(null)
                    }}
                  >
                    Voltar
                  </button>
                  <button
                    type="button"
                    className="btn btn-accent"
                    disabled={Boolean(recebendoId)}
                    aria-busy={Boolean(recebendoId) || undefined}
                    onClick={confirmarValorMenor}
                  >
                    {recebendoId ? (
                      <>
                        <GlaziaSpinner size={16} /> Confirmando…
                      </>
                    ) : (
                      'Confirmar recebimento'
                    )}
                  </button>
                </div>
              </>
            )}
            {receberModo === 'escolher' && (
              <div className="df-form-actions df-confirm-foot">
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={Boolean(recebendoId)}
                  onClick={fecharReceber}
                >
                  Cancelar
                </button>
              </div>
            )}
            {receberModo === 'escolher' && erroReceber && (
              <p className="lanc-error">{erroReceber}</p>
            )}
          </div>
        </div>
      )}

      {tourDemoReceber !== 'off' && (
        <div className="df-drawer-backdrop" role="presentation">
          <div
            className="df-confirm df-confirm-wide glass tour-demo-dialog"
            data-tour="receber-demo"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="analise-receber-demo-title"
          >
            <p className="tour-demo-kicker">Demonstração</p>
            <h3 id="analise-receber-demo-title">Quanto foi pago?</h3>
            <p>
              <strong>Cliente exemplo</strong>
              {' · '}
              saldo em aberto {formatCurrency(5000)}. O valor entra no{' '}
              <strong>fluxo de caixa</strong> do mês — a DRE não muda.
            </p>
            {tourDemoReceber === 'escolher' ? (
              <div className="df-confirm-stack">
                <button type="button" className="btn btn-accent" tabIndex={-1}>
                  Recebi o valor total ({formatCurrency(5000)})
                </button>
                <button type="button" className="btn btn-ghost" tabIndex={-1}>
                  Recebi um valor menor
                </button>
              </div>
            ) : (
              <>
                <div className="field df-confirm-field">
                  <label htmlFor="valor-recebido-demo">Valor pago (R$)</label>
                  <input
                    id="valor-recebido-demo"
                    readOnly
                    tabIndex={-1}
                    value="3.000,00"
                  />
                </div>
                <p className="df-confirm-saldo">
                  Ficará pendente {formatCurrency(2000)} para marcar depois.
                </p>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
