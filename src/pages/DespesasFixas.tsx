import {
  ArrowRight,
  BadgePercent,
  History,
  Infinity as InfinityIcon,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import { CustoFixoInicio } from '../components/CustoFixoInicio'
import { CATEGORIAS_CUSTO_FIXO } from '../data/categoriasCustoFixo'
import {
  atualizarDespesaFixa,
  criarDespesaFixa,
  historicoPagamentosDespesa,
  listarDespesasFixas,
  marcarDespesaPaga,
  removerDespesaFixa,
} from '../services/api'
import type {
  AtualizarDespesaFixaPayload,
  DespesaFixaCadastro,
  EscolhaVencimentoParcela,
  HistoricoPagamentoItem,
  ParcelaPassadaPayload,
} from '../types'
import {
  dataInicioDoMes,
  mesesDeInicio,
  vencimentosQueJaPassaram,
  type InicioModo,
  type RespostaMes,
} from '../utils/custoFixoPassado'
import { formatCurrency } from '../utils/format'
import { normalizarDiaInicio } from '../utils/periodo'
import { EmptyState } from '../components/ui/EmptyState'
import { GlaziaSpinner } from '../components/ui/GlaziaSpinner'
import { KpiCard } from '../components/ui/KpiCard'
import { PageHeader } from '../components/ui/PageHeader'
import { StatusBadge } from '../components/ui/StatusBadge'

function todayInput() {
  return new Date().toISOString().slice(0, 10)
}

function hojeBrasil() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

function ymd(value: string | null | undefined) {
  return value ? String(value).slice(0, 10) : null
}

function formatDataIso(value: string | null | undefined) {
  const data = ymd(value)
  return data ? data.split('-').reverse().join('/') : '—'
}

type FormState = {
  descricao: string
  categoriaId: string
  valorMensal: string
  diaVencimento: string
  dataInicio: string
  semTermino: boolean
  dataFim: string
  observacao: string
  /** Lançar como pagas as parcelas desde o início dos registros (edição). */
  retroativoPago: boolean
  /** Cadastro novo: começou agora, num mês que já passou ou numa data futura. */
  inicioModo: InicioModo
  /** YYYY-MM do mês em que começou, quando inicioModo = 'passado'. */
  inicioMes: string
  dataFutura: string
  /** Resposta para cada vencimento que já passou, pela data do vencimento. */
  respostas: Record<string, RespostaMes>
}

const INICIO_PADRAO = {
  inicioModo: 'agora' as InicioModo,
  inicioMes: '',
  dataFutura: '',
  respostas: {} as Record<string, RespostaMes>,
}

function emptyForm(dataInicio = todayInput(), retroativoPago = false): FormState {
  return {
    ...INICIO_PADRAO,
    descricao: '',
    categoriaId: CATEGORIAS_CUSTO_FIXO[0]?.id ?? 'outros',
    valorMensal: '',
    diaVencimento: '10',
    dataInicio,
    semTermino: true,
    dataFim: '',
    observacao: '',
    retroativoPago,
  }
}

function formFromItem(
  item: DespesaFixaCadastro,
  retroativoPago = false,
): FormState {
  return {
    ...INICIO_PADRAO,
    retroativoPago,
    descricao: item.descricao,
    categoriaId: item.categoriaId,
    valorMensal: String(item.valorMensal).replace('.', ','),
    diaVencimento: String(item.diaVencimento),
    dataInicio: item.dataInicio,
    semTermino: item.semTermino,
    dataFim: item.dataFim ?? '',
    observacao: item.observacao ?? '',
  }
}

function parseMoney(raw: string) {
  return Number(raw.replace(/\./g, '').replace(',', '.'))
}

type VistaCustos = 'grade' | 'lista'

const VISTA_STORAGE_KEY = 'glazia-despesas-vista'

function lerVista(): VistaCustos {
  try {
    return localStorage.getItem(VISTA_STORAGE_KEY) === 'lista' ? 'lista' : 'grade'
  } catch {
    return 'grade'
  }
}

type SituacaoCusto = {
  temParcelaAberta: boolean
  pagoMes: boolean
  pagoHoje: boolean
  parcelaEmAtraso: boolean
  vencimentoLabel: string
  titulo: string
  historico: string
  tom: 'ok' | 'late' | 'soon' | 'muted'
}

function situacaoCusto(item: DespesaFixaCadastro): SituacaoCusto {
  const temParcelaAberta = Boolean(
    item.proximaParcela || (item.parcelaMesAtualId && !item.parcelaMesAtualPaga),
  )
  const pagoMes = Boolean(item.parcelaMesAtualPaga)
  const pagoHoje = Boolean(item.pagoHoje)
  const vencimentoAlvo = ymd(item.proximaParcela?.dataVencimento)
  const parcelaEmAtraso = Boolean(vencimentoAlvo && vencimentoAlvo < hojeBrasil())
  const vencimentoLabel = formatDataIso(item.proximaParcela?.dataVencimento)
  const titulo = pagoMes
    ? 'Parcela do mês paga'
    : pagoHoje
      ? `Registrado hoje · próxima ${vencimentoLabel}`
      : temParcelaAberta
        ? parcelaEmAtraso
          ? `Em atraso · vencimento ${vencimentoLabel}`
          : `Próximo vencimento ${vencimentoLabel}`
        : 'Sem parcela em aberto'
  const historico =
    (item.qtdPagamentos ?? 0) > 0
      ? `${item.qtdPagamentos} pagamento(s) no histórico`
      : 'Ainda sem pagamentos registrados'
  const tom: SituacaoCusto['tom'] =
    pagoMes || pagoHoje
      ? 'ok'
      : parcelaEmAtraso
        ? 'late'
        : temParcelaAberta
          ? 'soon'
          : 'muted'

  return {
    temParcelaAberta,
    pagoMes,
    pagoHoje,
    parcelaEmAtraso,
    vencimentoLabel,
    titulo,
    historico,
    tom,
  }
}

const TOM_BADGE = {
  ok: 'pos',
  late: 'neg',
  soon: 'warn',
  muted: 'neutral',
} as const

function AcoesDespesa({
  item,
  removendo,
  podeEditar,
  onHistorico,
  onEditar,
  onExcluir,
}: {
  item: DespesaFixaCadastro
  removendo: boolean
  /** Sem custos_fixos:editar só o histórico aparece. */
  podeEditar: boolean
  onHistorico: (item: DespesaFixaCadastro) => void
  onEditar: (item: DespesaFixaCadastro) => void
  onExcluir: (item: DespesaFixaCadastro) => void
}) {
  return (
    <div className="df-card-actions">
      <button
        type="button"
        className="btn-icon sm quiet"
        aria-label="Histórico de pagamentos"
        title="Histórico de pagamentos"
        onClick={() => onHistorico(item)}
      >
        <History size={16} />
      </button>
      {podeEditar && (
      <>
      <button
        type="button"
        className="btn-icon sm quiet"
        aria-label="Editar"
        title="Editar"
        onClick={() => onEditar(item)}
      >
        <Pencil size={16} />
      </button>
      <button
        type="button"
        className="btn-icon sm quiet danger"
        aria-label="Remover"
        title="Remover"
        disabled={removendo}
        onClick={() => onExcluir(item)}
      >
        {removendo ? <GlaziaSpinner size={16} /> : <Trash2 size={16} />}
      </button>
      </>
      )}
    </div>
  )
}

function SwitchPago({
  situacao,
  onMarcar,
}: {
  situacao: SituacaoCusto
  onMarcar: () => void
}) {
  const { pagoMes, temParcelaAberta } = situacao
  return (
    <label
      className={`df-switch${pagoMes || !temParcelaAberta ? ' disabled' : ''}`}
      title={
        pagoMes
          ? 'Já quitada neste período'
          : temParcelaAberta
            ? 'Marcar como pago'
            : 'Nada a pagar'
      }
    >
      <span>Pago</span>
      <input
        type="checkbox"
        checked={pagoMes}
        disabled={pagoMes || !temParcelaAberta}
        onChange={() => {
          if (!pagoMes && temParcelaAberta) onMarcar()
        }}
      />
      <span className="df-switch-track" aria-hidden="true" />
    </label>
  )
}

export function DespesasFixas() {
  const { usuario, podeEditarCaixa, permissao } = useApp()
  const podePagar = podeEditarCaixa
  /** Ver custos fixos não basta para criar, editar ou remover. */
  const podeEditar = permissao('custos_fixos') === 'editar'
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const guia = searchParams.get('guia') === '1'
  const analiseInicio = ymd(usuario?.analiseInicio)
  const hoje = hojeBrasil()
  // Começou a registrar numa data passada: os meses já pagos podem entrar como pagos.
  const retroDisponivel = Boolean(podePagar && analiseInicio && analiseInicio < hoje)
  const diaInicio = normalizarDiaInicio(usuario?.diaInicioPeriodo)
  /** Meses que o cadastro oferece como início: do primeiro mês registrado até hoje. */
  const mesesInicio = useMemo(
    () => mesesDeInicio(analiseInicio, diaInicio, hoje),
    [analiseInicio, diaInicio, hoje],
  )
  const mesMaisAntigo = mesesInicio[mesesInicio.length - 1] ?? ''
  /** Custo que ainda não cobre o período desde o início dos registros. */
  const aRevisar = (item: DespesaFixaCadastro) =>
    guia && retroDisponivel && Boolean(analiseInicio) && item.dataInicio > analiseInicio!

  const [itens, setItens] = useState<DespesaFixaCadastro[]>([])
  const [totalMensal, setTotalMensal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const [ok, setOk] = useState<string | null>(null)

  const [panelOpen, setPanelOpen] = useState(false)
  const [editing, setEditing] = useState<DespesaFixaCadastro | null>(null)
  const [form, setForm] = useState<FormState>(emptyForm)
  const [salvando, setSalvando] = useState(false)
  const [removendoId, setRemovendoId] = useState<string | null>(null)
  const [confirmRemover, setConfirmRemover] =
    useState<DespesaFixaCadastro | null>(null)
  const [descartarPagamentos, setDescartarPagamentos] = useState(false)
  const [escolhaVencimento, setEscolhaVencimento] = useState<
    | (EscolhaVencimentoParcela & {
        id: string
        payload: AtualizarDespesaFixaPayload
      })
    | null
  >(null)
  /** null = ainda não escolheu; true = dia novo; false = mantém a data. */
  const [escolhaParcela, setEscolhaParcela] = useState<boolean | null>(null)

  const [confirmPago, setConfirmPago] = useState<DespesaFixaCadastro | null>(
    null,
  )
  const [marcandoPago, setMarcandoPago] = useState(false)
  const [dataPago, setDataPago] = useState(hoje)
  /** Resposta à pergunta dos juros/multa/taxas no pagamento. */
  const [teveAcrescimo, setTeveAcrescimo] = useState(false)
  const [acrescimoTexto, setAcrescimoTexto] = useState('')
  const [erroPago, setErroPago] = useState<string | null>(null)
  const [histOpen, setHistOpen] = useState<DespesaFixaCadastro | null>(null)
  const [histItens, setHistItens] = useState<HistoricoPagamentoItem[]>([])
  const [histLoading, setHistLoading] = useState(false)
  const [vista, setVista] = useState<VistaCustos>(lerVista)

  const definirVista = (next: VistaCustos) => {
    setVista(next)
    try {
      localStorage.setItem(VISTA_STORAGE_KEY, next)
    } catch {
      /* preferência local é opcional */
    }
  }

  const carregar = useCallback(async () => {
    setLoading(true)
    setErro(null)
    try {
      const res = await listarDespesasFixas()
      setItens(res.itens)
      setTotalMensal(res.totalMensal)
    } catch (cause) {
      setErro(
        cause instanceof Error
          ? cause.message
          : 'Não foi possível carregar os custos fixos',
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void carregar()
  }, [carregar])

  /** Início do cadastro novo conforme a resposta a "Quando começou?". */
  const dataInicioNovo =
    form.inicioModo === 'passado' && form.inicioMes
      ? dataInicioDoMes(form.inicioMes, diaInicio, analiseInicio)
      : form.inicioModo === 'futuro'
        ? form.dataFutura
        : hoje
  const vencimentosPassados = useMemo(
    () =>
      !editing && form.inicioModo === 'passado'
        ? vencimentosQueJaPassaram(
            dataInicioNovo,
            form.semTermino ? null : form.dataFim || null,
            Number(form.diaVencimento),
            analiseInicio,
            hoje,
          )
        : [],
    [
      editing,
      form.inicioModo,
      dataInicioNovo,
      form.semTermino,
      form.dataFim,
      form.diaVencimento,
      analiseInicio,
      hoje,
    ],
  )
  /**
   * A conta do mês do início que vence antes do primeiro dia considerado não
   * entra na lista (ex.: vence 05/11, registros desde 11/11). A tela avisa,
   * para ninguém marcar esse pagamento na conta seguinte.
   */
  const contaForaDaLista = useMemo(() => {
    if (editing || form.inicioModo !== 'passado') return null
    const dia = Number(form.diaVencimento)
    if (!Number.isInteger(dia) || dia < 1 || dia > 28) return null
    const vencimento = `${dataInicioNovo.slice(0, 7)}-${String(dia).padStart(2, '0')}`
    if (!(vencimento < dataInicioNovo)) return null
    return {
      vencimento,
      motivo:
        analiseInicio && vencimento < analiseInicio
          ? ('registros' as const)
          : ('mes' as const),
    }
  }, [editing, form.inicioModo, form.diaVencimento, dataInicioNovo, analiseInicio])
  const faltamResponder = vencimentosPassados.filter(
    (v) => form.respostas[v]?.pago == null,
  ).length

  const maxValor = useMemo(
    () => Math.max(...itens.map((i) => i.valorMensal), 0),
    [itens],
  )

  const abrirNovo = () => {
    setEditing(null)
    // Vindo do assistente inicial, o mais comum é o custo já existir desde o
    // primeiro mês registrado: a pergunta já abre nessa resposta.
    setForm({
      ...emptyForm(),
      inicioModo: guia && mesMaisAntigo ? 'passado' : 'agora',
      inicioMes: mesMaisAntigo,
    })
    setErro(null)
    setOk(null)
    setPanelOpen(true)
  }

  const abrirEdicao = (item: DespesaFixaCadastro) => {
    setEditing(item)
    setForm(formFromItem(item, aRevisar(item)))
    setErro(null)
    setOk(null)
    setPanelOpen(true)
  }

  const fecharPainel = () => {
    if (salvando) return
    setPanelOpen(false)
    setEditing(null)
  }

  const salvar = async (e: FormEvent) => {
    e.preventDefault()
    setErro(null)
    setOk(null)

    const valor = parseMoney(form.valorMensal)
    const dia = Number(form.diaVencimento)
    if (!(valor > 0)) {
      setErro('Informe um valor mensal válido')
      return
    }
    if (!(dia >= 1 && dia <= 28)) {
      setErro('Dia de vencimento deve ser entre 1 e 28')
      return
    }
    if (!form.semTermino && !form.dataFim) {
      setErro('Informe a data de término ou marque “Sem data de término”')
      return
    }

    setSalvando(true)
    try {
      if (editing) {
        const payload: AtualizarDespesaFixaPayload = {
          descricao: form.descricao.trim(),
          categoriaId: form.categoriaId,
          valorMensal: valor,
          diaVencimento: dia,
          dataInicio: form.dataInicio,
          semTermino: form.semTermino,
          dataFim: form.semTermino ? null : form.dataFim,
          observacao: form.observacao.trim() || null,
          ...(retroDisponivel && form.retroativoPago
            ? { retroativoPago: true }
            : {}),
        }
        try {
          const res = await atualizarDespesaFixa(editing.id, payload)
          setOk(res.mensagem)
        } catch (cause) {
          // O dia mudou e a parcela do período já venceu sem ser paga: a API
          // pergunta se ela fica na data antiga ou vai para a nova.
          const falha = cause as { code?: string; dados?: Record<string, unknown> | null }
          if (falha?.code === 'ESCOLHER_VENCIMENTO_PARCELA' && falha.dados) {
            setEscolhaParcela(null)
            setEscolhaVencimento({
              id: editing.id,
              payload,
              vencimentoAtual: String(falha.dados.vencimentoAtual ?? ''),
              vencimentoNovo: String(falha.dados.vencimentoNovo ?? ''),
              valor: Number(falha.dados.valor ?? 0),
            })
            return
          }
          throw cause
        }
      } else {
        if (form.inicioModo === 'futuro' && !(form.dataFutura > hoje)) {
          setErro('Informe uma data futura para o início do custo')
          return
        }
        let parcelasPassadas: ParcelaPassadaPayload[] | undefined
        if (form.inicioModo === 'passado') {
          if (faltamResponder) {
            setErro(
              faltamResponder === 1
                ? 'Falta dizer se 1 mês que já passou foi pago ou está pendente'
                : `Falta dizer se ${faltamResponder} meses que já passaram foram pagos ou estão pendentes`,
            )
            return
          }
          parcelasPassadas = vencimentosPassados.map((v) => {
            const r = form.respostas[v]!
            return r.pago
              ? { vencimento: v, pago: true, dataPagamento: r.data }
              : { vencimento: v, pago: false }
          })
          const semData = parcelasPassadas.find(
            (p) =>
              p.pago &&
              (!p.dataPagamento ||
                p.dataPagamento > hoje ||
                (analiseInicio != null && p.dataPagamento < analiseInicio)),
          )
          if (semData) {
            setErro(
              `Confira o dia do pagamento da parcela que venceu em ${formatDataIso(semData.vencimento)}`,
            )
            return
          }
        }
        const res = await criarDespesaFixa({
          descricao: form.descricao.trim(),
          categoriaId: form.categoriaId,
          valorMensal: valor,
          diaVencimento: dia,
          dataInicio: dataInicioNovo,
          semTermino: form.semTermino,
          dataFim: form.semTermino ? undefined : form.dataFim,
          observacao: form.observacao.trim() || undefined,
          ...(parcelasPassadas ? { parcelasPassadas } : {}),
        })
        setOk(res.mensagem)
      }
      setPanelOpen(false)
      setEditing(null)
      await carregar()
    } catch (cause) {
      setErro(
        cause instanceof Error ? cause.message : 'Falha ao salvar custo fixo',
      )
    } finally {
      setSalvando(false)
    }
  }

  /** Reenvia a edição com a resposta: true = parcela do período vai para o dia novo. */
  const confirmarEscolhaVencimento = async () => {
    if (!escolhaVencimento || escolhaParcela == null) return
    setSalvando(true)
    setErro(null)
    try {
      const res = await atualizarDespesaFixa(escolhaVencimento.id, {
        ...escolhaVencimento.payload,
        parcelaAtualNoNovoDia: escolhaParcela,
      })
      setOk(res.mensagem)
      setEscolhaVencimento(null)
      setPanelOpen(false)
      setEditing(null)
      await carregar()
    } catch (cause) {
      setEscolhaVencimento(null)
      setErro(
        cause instanceof Error ? cause.message : 'Falha ao salvar custo fixo',
      )
    } finally {
      setSalvando(false)
    }
  }

  const excluir = (item: DespesaFixaCadastro) => {
    setDescartarPagamentos(false)
    setConfirmRemover(item)
  }

  const confirmarRemover = async () => {
    if (!confirmRemover) return
    const item = confirmRemover
    setRemovendoId(item.id)
    setErro(null)
    try {
      const res = await removerDespesaFixa(
        item.id,
        descartarPagamentos && podePagar && (item.qtdPagamentos ?? 0) > 0,
      )
      setOk(res.mensagem)
      setConfirmRemover(null)
      await carregar()
    } catch (cause) {
      setErro(
        cause instanceof Error ? cause.message : 'Falha ao remover custo fixo',
      )
    } finally {
      setRemovendoId(null)
    }
  }

  const abrirHistorico = async (item: DespesaFixaCadastro) => {
    setHistOpen(item)
    setHistLoading(true)
    setHistItens([])
    try {
      const res = await historicoPagamentosDespesa(item.id)
      setHistItens(res.itens)
    } catch (cause) {
      setErro(
        cause instanceof Error
          ? cause.message
          : 'Não foi possível carregar o histórico',
      )
      setHistOpen(null)
    } finally {
      setHistLoading(false)
    }
  }

  const abrirConfirmPago = (item: DespesaFixaCadastro) => {
    setDataPago(hoje)
    setTeveAcrescimo(false)
    setAcrescimoTexto('')
    setErroPago(null)
    setConfirmPago(item)
  }

  const confirmarMarcarPago = async () => {
    if (!confirmPago) return
    const acrescimo = teveAcrescimo
      ? Math.round(parseMoney(acrescimoTexto) * 100) / 100
      : 0
    if (teveAcrescimo && !(acrescimo > 0)) {
      setErroPago('Informe o valor dos juros, multa ou taxas pagos a mais')
      return
    }
    setErroPago(null)
    setMarcandoPago(true)
    setErro(null)
    try {
      const idTransacao =
        confirmPago.proximaParcela?.idTransacao ??
        (!confirmPago.parcelaMesAtualPaga
          ? confirmPago.parcelaMesAtualId
          : undefined) ??
        undefined
      const res = await marcarDespesaPaga(
        confirmPago.id,
        idTransacao,
        dataPago && dataPago !== hoje ? dataPago : undefined,
        acrescimo || undefined,
      )
      setOk(res.mensagem)
      setConfirmPago(null)
      await carregar()
    } catch (cause) {
      // Aparece dentro do modal, que continua aberto.
      setErroPago(
        cause instanceof Error
          ? cause.message
          : 'Não foi possível marcar como pago',
      )
    } finally {
      setMarcandoPago(false)
    }
  }

  return (
    <div className="df-page" data-tour="despesas-intro">
      <PageHeader
        eyebrow="Estrutura recorrente"
        title="Custos fixos"
        description="Cadastre parcelas com vigência ou custos sem término. Eles alimentam o fluxo de caixa e o resultado do mês na Análise."
        actions={
          podeEditar && (
            <button
              type="button"
              className="btn btn-primary"
              data-tour="despesas-novo"
              onClick={abrirNovo}
            >
              <Plus size={16} /> Novo custo fixo
            </button>
          )
        }
      />

      {guia && (
        <section className="df-guia glass fade-up" aria-label="Próximo passo">
          <span className="df-guia-icon" aria-hidden="true">
            <Sparkles size={18} />
          </span>
          <div>
            <h3>Agora, seus custos fixos</h3>
            <p>
              Aluguel, salários, contador, internet… Revise os sugeridos
              (ajuste o valor real ou remova) e adicione os seus.
              {mesMaisAntigo && analiseInicio && (
                <>
                  {' '}
                  Como você começou a registrar em{' '}
                  <strong>{formatDataIso(analiseInicio)}</strong>, ao incluir um
                  custo escolha <strong>“Começou num mês que já passou”</strong> e
                  diga, mês a mês, o que já foi pago e o que está pendente.
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-accent"
            onClick={() => navigate('/home', { replace: true })}
          >
            Concluir e ir para o início <ArrowRight size={16} />
          </button>
        </section>
      )}

      <section className="kpi-row cols-3 fade-up" data-tour="despesas-resumo">
        <KpiCard
          label="Total mensal vigente"
          value={formatCurrency(totalMensal)}
          tone="accent"
        />
        <KpiCard label="Itens ativos" value={String(itens.length)} />
        <KpiCard
          label="Maior custo"
          value={itens[0] ? itens[0].descricao : '—'}
          meta={itens[0] ? formatCurrency(itens[0].valorMensal) : undefined}
          small
        />
      </section>

      {erro && !panelOpen && <p className="lanc-error fade-up">{erro}</p>}
      {ok && !panelOpen && (
        <p className="notice fade-up" data-tone="pos" role="status">
          {ok}
        </p>
      )}

      {loading ? (
        <div className="glass loading-inline fade-up">
          <GlaziaSpinner size={18} /> Carregando custos fixos…
        </div>
      ) : itens.length === 0 ? (
        <div className="glass fade-up" data-tour="despesas-ranking">
          <EmptyState
            title="Nenhum custo fixo cadastrado ainda."
            description="Aluguel, salários, contador, internet: tudo o que se repete todo mês."
            action={
              podeEditar && (
                <button type="button" className="btn btn-primary" onClick={abrirNovo}>
                  <Plus size={16} /> Cadastrar o primeiro
                </button>
              )
            }
          />
        </div>
      ) : (
        <>
          <section
            className="df-ranking glass fade-up"
            data-tour="despesas-ranking"
          >
            <div className="df-ranking-head">
              <h3>Onde está o dinheiro</h3>
              <p>
                Barras proporcionais ao valor mensal — o maior custo aparece em
                destaque.
              </p>
            </div>
            <ul className="df-bars">
              {itens.map((item, index) => {
                const pct =
                  maxValor > 0 ? (item.valorMensal / maxValor) * 100 : 0
                return (
                  <li key={item.id} className={index === 0 ? 'top' : undefined}>
                    <div className="df-bar-meta">
                      <span className="df-bar-rank">{index + 1}</span>
                      <div className="df-bar-copy">
                        <strong>{item.descricao}</strong>
                        <span>{item.categoriaLabel}</span>
                      </div>
                      <strong className="df-bar-valor">
                        {formatCurrency(item.valorMensal)}
                      </strong>
                    </div>
                    <div className="df-bar-track" aria-hidden="true">
                      <div
                        className="df-bar-fill"
                        style={{ width: `${Math.max(pct, 4)}%` }}
                      />
                    </div>
                  </li>
                )
              })}
            </ul>
          </section>

          <section className="df-list fade-up">
            <div className="df-list-head">
              <h3 className="df-list-title">Detalhes e vigência</h3>
              <div
                className="segmented df-vista"
                role="group"
                aria-label="Formato de visualização"
              >
                <button
                  type="button"
                  className={vista === 'grade' ? 'ativo' : undefined}
                  aria-pressed={vista === 'grade'}
                  onClick={() => definirVista('grade')}
                >
                  <LayoutGrid size={15} /> Grade
                </button>
                <button
                  type="button"
                  className={vista === 'lista' ? 'ativo' : undefined}
                  aria-pressed={vista === 'lista'}
                  onClick={() => definirVista('lista')}
                >
                  <List size={15} /> Lista
                </button>
              </div>
            </div>
            {vista === 'grade' ? (
              <div className="df-cards">
                {itens.map((item) => {
                  const situacao = situacaoCusto(item)
                  return (
                    <article key={item.id} className="df-card glass">
                      <div className="df-card-top">
                        <div>
                          <strong>{item.descricao}</strong>
                          <p>{item.categoriaLabel}</p>
                          {aRevisar(item) && (
                            <button
                              type="button"
                              className="df-revisar"
                              onClick={() => abrirEdicao(item)}
                            >
                              A revisar · confirmar valor e meses pagos
                            </button>
                          )}
                        </div>
                        <AcoesDespesa
                          item={item}
                          removendo={removendoId === item.id}
                          podeEditar={podeEditar}
                          onHistorico={(atual) => void abrirHistorico(atual)}
                          onEditar={abrirEdicao}
                          onExcluir={(atual) => void excluir(atual)}
                        />
                      </div>
                      <div className="df-card-valor">
                        {formatCurrency(item.valorMensal)}
                        <span>/ mês · dia {item.diaVencimento}</span>
                      </div>
                      <div className="df-card-vigencia">
                        {item.semTermino ? (
                          <span className="df-chip forever">
                            <InfinityIcon size={13} /> Sem data de término
                          </span>
                        ) : (
                          <span className="df-chip">
                            Até {item.dataFim?.split('-').reverse().join('/')}
                          </span>
                        )}
                        <span className="df-chip muted">
                          Desde {item.dataInicio.split('-').reverse().join('/')}
                        </span>
                        {item.ultimoPagamento && (
                          <span className="df-chip paid">
                            Último pagamento{' '}
                            {item.ultimoPagamento.split('-').reverse().join('/')}
                          </span>
                        )}
                      </div>

                      {podePagar && (
                        <div className="df-pay-row">
                          <div>
                            <strong>{situacao.titulo}</strong>
                            <p>{situacao.historico}</p>
                          </div>
                          <SwitchPago
                            situacao={situacao}
                            onMarcar={() => abrirConfirmPago(item)}
                          />
                        </div>
                      )}
                    </article>
                  )
                })}
              </div>
            ) : (
              <div className="table-wrap glass df-table-wrap">
                <table className="data df-table">
                  <thead>
                    <tr>
                      <th>Custo</th>
                      <th className="num">Valor</th>
                      <th>Vigência</th>
                      <th>Situação</th>
                      {podePagar && <th>Pago</th>}
                      <th className="actions">Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {itens.map((item) => {
                      const situacao = situacaoCusto(item)
                      return (
                        <tr key={item.id}>
                          <td className="df-table-nome">
                            <strong>{item.descricao}</strong>
                            <span>{item.categoriaLabel}</span>
                            {aRevisar(item) && (
                              <button
                                type="button"
                                className="df-revisar"
                                onClick={() => abrirEdicao(item)}
                              >
                                A revisar
                              </button>
                            )}
                          </td>
                          <td className="num df-table-valor">
                            {formatCurrency(item.valorMensal)}
                            <span className="df-table-sub">
                              / mês · dia {item.diaVencimento}
                            </span>
                          </td>
                          <td>
                            <span>
                              {item.semTermino
                                ? 'Sem término'
                                : `Até ${item.dataFim?.split('-').reverse().join('/')}`}
                            </span>
                            <span className="df-table-sub">
                              Desde{' '}
                              {item.dataInicio.split('-').reverse().join('/')}
                            </span>
                            {item.ultimoPagamento && (
                              <span className="df-table-sub paid">
                                Último pagamento{' '}
                                {item.ultimoPagamento
                                  .split('-')
                                  .reverse()
                                  .join('/')}
                              </span>
                            )}
                          </td>
                          <td>
                            <StatusBadge tone={TOM_BADGE[situacao.tom]}>
                              {situacao.titulo}
                            </StatusBadge>
                            <span className="df-table-sub">
                              {situacao.historico}
                            </span>
                          </td>
                          {podePagar && (
                            <td>
                              <SwitchPago
                                situacao={situacao}
                                onMarcar={() => abrirConfirmPago(item)}
                              />
                            </td>
                          )}
                          <td className="actions">
                            <AcoesDespesa
                              item={item}
                              removendo={removendoId === item.id}
                              podeEditar={podeEditar}
                              onHistorico={(atual) => void abrirHistorico(atual)}
                              onEditar={abrirEdicao}
                              onExcluir={(atual) => void excluir(atual)}
                            />
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {panelOpen && (
        <div className="df-drawer-backdrop" role="presentation">
          <div
            className="df-drawer glass"
            role="dialog"
            aria-modal="true"
            aria-labelledby="df-drawer-title"
          >
            <header className="df-drawer-head">
              <div>
                <h3 id="df-drawer-title">
                  {editing ? 'Editar custo fixo' : 'Novo custo fixo'}
                </h3>
                <p>
                  {editing
                    ? 'Nome livre + categoria. A vigência define até quando entra no fluxo de caixa.'
                    : 'Preencha o custo e diga quando ele começou. Se foi num mês que já passou, você informa o que já foi pago.'}
                </p>
              </div>
              <button
                type="button"
                className="btn-icon"
                onClick={fecharPainel}
                aria-label="Fechar"
              >
                <X size={18} />
              </button>
            </header>

            <form className="df-form" onSubmit={(e) => void salvar(e)}>
              <div className="field">
                <label htmlFor="df-nome">Nome do custo</label>
                <input
                  id="df-nome"
                  value={form.descricao}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, descricao: e.target.value }))
                  }
                  placeholder="Ex.: Aluguel do galpão"
                  required
                  maxLength={120}
                />
              </div>

              <div className="field">
                <label htmlFor="df-cat">Categoria</label>
                <select
                  id="df-cat"
                  value={form.categoriaId}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, categoriaId: e.target.value }))
                  }
                  required
                >
                  {CATEGORIAS_CUSTO_FIXO.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="df-form-row">
                <div className="field">
                  <label htmlFor="df-valor">Valor mensal (R$)</label>
                  <input
                    id="df-valor"
                    inputMode="decimal"
                    placeholder="0,00"
                    value={form.valorMensal}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, valorMensal: e.target.value }))
                    }
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="df-dia">Dia do vencimento</label>
                  <input
                    id="df-dia"
                    type="number"
                    min={1}
                    max={28}
                    value={form.diaVencimento}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, diaVencimento: e.target.value }))
                    }
                    required
                  />
                </div>
              </div>

              <div className={editing ? 'df-form-row' : 'df-form-row df-form-row-1'}>
                {editing && (
                <div className="field">
                  <label htmlFor="df-inicio">Início da vigência</label>
                  <input
                    id="df-inicio"
                    type="date"
                    value={form.dataInicio}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, dataInicio: e.target.value }))
                    }
                    required
                  />
                </div>
                )}
                <div className="field">
                  <label htmlFor="df-fim">Término</label>
                  <input
                    id="df-fim"
                    type="date"
                    value={form.dataFim}
                    disabled={form.semTermino}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, dataFim: e.target.value }))
                    }
                    required={!form.semTermino}
                  />
                </div>
              </div>

              <label className="lanc-check">
                <input
                  type="checkbox"
                  checked={form.semTermino}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      semTermino: e.target.checked,
                      dataFim: e.target.checked ? '' : f.dataFim,
                    }))
                  }
                />
                Sem data de término (custo contínuo)
              </label>

              {!editing && (
                <CustoFixoInicio
                  modo={form.inicioModo}
                  mes={form.inicioMes || mesMaisAntigo}
                  dataFutura={form.dataFutura}
                  meses={mesesInicio}
                  vencimentos={vencimentosPassados}
                  respostas={form.respostas}
                  descricao={form.descricao}
                  valor={parseMoney(form.valorMensal) || 0}
                  diaInicio={diaInicio}
                  analiseInicio={analiseInicio}
                  hoje={hoje}
                  podePagar={podePagar}
                  contaForaDaLista={contaForaDaLista}
                  desabilitado={salvando}
                  onModo={(inicioModo) =>
                    setForm((f) => ({
                      ...f,
                      inicioModo,
                      inicioMes: f.inicioMes || mesMaisAntigo,
                    }))
                  }
                  onMes={(inicioMes) => setForm((f) => ({ ...f, inicioMes }))}
                  onDataFutura={(dataFutura) => setForm((f) => ({ ...f, dataFutura }))}
                  onResposta={(v, r) =>
                    setForm((f) => ({ ...f, respostas: { ...f.respostas, [v]: r } }))
                  }
                />
              )}

              {editing && retroDisponivel && analiseInicio && (
                <label className="lanc-check df-check-topo">
                  <input
                    type="checkbox"
                    checked={form.retroativoPago}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        retroativoPago: e.target.checked,
                      }))
                    }
                  />
                  <span>
                    Já paguei as parcelas desde{' '}
                    {formatDataIso(analiseInicio)}
                    <small className="df-check-hint">
                      Os vencimentos até ontem entram como pagos no próprio
                      dia, e o caixa já desconta. O início da vigência recua
                      para {formatDataIso(analiseInicio)} se for depois.
                    </small>
                  </span>
                </label>
              )}

              <div className="field">
                <label htmlFor="df-obs">Observação (opcional)</label>
                <input
                  id="df-obs"
                  value={form.observacao}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, observacao: e.target.value }))
                  }
                  placeholder="Contrato, banco, referência…"
                  maxLength={500}
                />
              </div>

              {erro && panelOpen && <p className="lanc-error">{erro}</p>}

              <div className="df-form-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={fecharPainel}
                  disabled={salvando}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="btn btn-accent"
                  disabled={salvando || (!editing && faltamResponder > 0)}
                  title={
                    !editing && faltamResponder > 0
                      ? 'Responda os meses que já passaram'
                      : undefined
                  }
                >
                  {salvando ? (
                    <>
                      <GlaziaSpinner size={16} /> Salvando…
                    </>
                  ) : editing ? (
                    'Salvar alterações'
                  ) : faltamResponder > 0 ? (
                    `Responda ${faltamResponder === 1 ? '1 mês' : `${faltamResponder} meses`} para incluir`
                  ) : (
                    'Incluir custo fixo'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {escolhaVencimento && (() => {
        const atual = formatDataIso(escolhaVencimento.vencimentoAtual)
        const novo = formatDataIso(escolhaVencimento.vencimentoNovo)
        const novoJaPassou = escolhaVencimento.vencimentoNovo < hoje
        return (
          <div className="df-drawer-backdrop" role="presentation">
            <div
              className="df-confirm glass"
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="df-escolha-title"
            >
              <h3 id="df-escolha-title">Quando vence a parcela deste mês?</h3>
              <p>
                Você mudou o vencimento de{' '}
                <strong>{escolhaVencimento.payload.descricao}</strong> para o
                dia {escolhaVencimento.payload.diaVencimento}. A parcela deste
                período, de {formatCurrency(escolhaVencimento.valor)}, venceu em{' '}
                <strong>{atual}</strong> e ainda não foi paga.
              </p>
              <div
                className="corte-mes df-confirm-field"
                role="radiogroup"
                aria-label="Data da parcela deste mês"
              >
                <label
                  className={`corte-mes-opcao${escolhaParcela === false ? ' ativa' : ''}`}
                >
                  <input
                    type="radio"
                    name="df-escolha-vencimento"
                    checked={escolhaParcela === false}
                    disabled={salvando}
                    onChange={() => setEscolhaParcela(false)}
                  />
                  <span>
                    <strong>Manter em {atual}</strong>
                    <span>
                      Só os próximos meses mudam para o dia{' '}
                      {escolhaVencimento.payload.diaVencimento}. A parcela deste
                      mês continua vencida desde {atual} e aparece em atraso até
                      ser paga.
                    </span>
                  </span>
                </label>
                <label
                  className={`corte-mes-opcao${escolhaParcela === true ? ' ativa' : ''}`}
                >
                  <input
                    type="radio"
                    name="df-escolha-vencimento"
                    checked={escolhaParcela === true}
                    disabled={salvando}
                    onChange={() => setEscolhaParcela(true)}
                  />
                  <span>
                    <strong>Passar para {novo}</strong>
                    <span>
                      {novoJaPassou
                        ? `Este mês também muda. A parcela passa a vencer em ${novo}, que também já passou: continua em atraso até ser paga.`
                        : `Este mês também muda. A parcela passa a vencer em ${novo} e deixa de aparecer em atraso.`}
                    </span>
                  </span>
                </label>
              </div>
              <p>
                Nos dois casos ela continua sendo a parcela deste período e
                conta uma vez só na análise do mês.
              </p>
              <div className="df-form-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={salvando}
                  onClick={() => setEscolhaVencimento(null)}
                >
                  Voltar à edição
                </button>
                <button
                  type="button"
                  className="btn btn-accent"
                  disabled={salvando || escolhaParcela == null}
                  onClick={() => void confirmarEscolhaVencimento()}
                >
                  {salvando ? (
                    <>
                      <GlaziaSpinner size={16} /> Salvando…
                    </>
                  ) : (
                    'Salvar'
                  )}
                </button>
              </div>
            </div>
          </div>
        )
      })()}

      {confirmRemover && (
        <div className="df-drawer-backdrop" role="presentation">
          <div
            className="df-confirm glass"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="df-remover-title"
          >
            <h3 id="df-remover-title">Remover custo fixo</h3>
            <p>
              <strong>{confirmRemover.descricao}</strong> sai da lista e as
              previsões futuras no fluxo são canceladas. Para corrigir
              categoria, nome ou valor, use <strong>Editar</strong>: não é
              preciso remover.
            </p>
            {(confirmRemover.qtdPagamentos ?? 0) > 0 && (
              <div
                className="corte-mes df-confirm-field"
                role="radiogroup"
                aria-label="O que fazer com os pagamentos"
              >
                <label
                  className={`corte-mes-opcao${!descartarPagamentos ? ' ativa' : ''}`}
                >
                  <input
                    type="radio"
                    name="df-remover-pagamentos"
                    checked={!descartarPagamentos}
                    disabled={removendoId === confirmRemover.id}
                    onChange={() => setDescartarPagamentos(false)}
                  />
                  <span>
                    <strong>Manter os pagamentos</strong>
                    <span>
                      O custo existiu e foi pago. Os{' '}
                      {confirmRemover.qtdPagamentos} pagamento(s) continuam na
                      análise e no caixa.
                    </span>
                  </span>
                </label>
                {podePagar && (
                  <label
                    className={`corte-mes-opcao${descartarPagamentos ? ' ativa' : ''}`}
                  >
                    <input
                      type="radio"
                      name="df-remover-pagamentos"
                      checked={descartarPagamentos}
                      disabled={removendoId === confirmRemover.id}
                      onChange={() => setDescartarPagamentos(true)}
                    />
                    <span>
                      <strong>Apagar os pagamentos</strong>
                      <span>
                        Foi cadastrado por engano ou em dobro. As parcelas e os
                        pagamentos deste custo saem da análise e do caixa.
                      </span>
                    </span>
                  </label>
                )}
              </div>
            )}
            <div className="df-form-actions">
              <button
                type="button"
                className="btn btn-ghost"
                disabled={removendoId === confirmRemover.id}
                onClick={() => setConfirmRemover(null)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={removendoId === confirmRemover.id}
                onClick={() => void confirmarRemover()}
              >
                {removendoId === confirmRemover.id ? (
                  <>
                    <GlaziaSpinner size={16} /> Removendo…
                  </>
                ) : descartarPagamentos ? (
                  'Remover e apagar pagamentos'
                ) : (
                  'Remover'
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmPago && (() => {
        const valorPadrao =
          confirmPago.proximaParcela?.valor ?? confirmPago.valorMensal
        const acrescimo = teveAcrescimo
          ? Math.round(parseMoney(acrescimoTexto) * 100) / 100
          : 0
        return (
        <div className="df-drawer-backdrop" role="presentation">
          <div
            className="df-confirm df-confirm-wide glass"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="df-confirm-title"
          >
            <h3 id="df-confirm-title">Confirmar pagamento</h3>
            <p>
              Tem certeza que deseja sinalizar{' '}
              <strong>{confirmPago.descricao}</strong> como pago?
              {confirmPago.proximaParcela?.dataVencimento && (
                <>
                  {' '}
                  {ymd(confirmPago.proximaParcela.dataVencimento) &&
                  ymd(confirmPago.proximaParcela.dataVencimento)! <
                    hojeBrasil()
                    ? 'A parcela em atraso com vencimento em'
                    : 'A parcela com vencimento em'}{' '}
                  <strong>
                    {formatDataIso(confirmPago.proximaParcela.dataVencimento)}
                  </strong>{' '}
                  ({formatCurrency(valorPadrao)}) sai da lista de
                  próximos vencimentos.
                </>
              )}
            </p>
            <div className="field df-confirm-field">
              <label htmlFor="df-pago-em">Pago em</label>
              <input
                id="df-pago-em"
                type="date"
                value={dataPago}
                min={analiseInicio ?? undefined}
                max={hoje}
                disabled={marcandoPago}
                onChange={(e) => setDataPago(e.target.value || hoje)}
              />
            </div>
            <p id="df-acrescimo-pergunta" className="df-confirm-pergunta">
              Algum valor de juros, multa ou taxa contratual foi somado ao
              valor padrão de <strong>{confirmPago.descricao}</strong>?
            </p>
            <div
              className="corte-mes df-confirm-field"
              role="radiogroup"
              aria-labelledby="df-acrescimo-pergunta"
            >
              <label
                className={`corte-mes-opcao${!teveAcrescimo ? ' ativa' : ''}`}
              >
                <input
                  type="radio"
                  name="df-acrescimo"
                  checked={!teveAcrescimo}
                  disabled={marcandoPago}
                  onChange={() => {
                    setTeveAcrescimo(false)
                    setErroPago(null)
                  }}
                />
                <span>
                  <strong>Não, paguei o valor padrão</strong>
                  <span>{formatCurrency(valorPadrao)}</span>
                </span>
              </label>
              <label
                className={`corte-mes-opcao${teveAcrescimo ? ' ativa' : ''}`}
              >
                <input
                  type="radio"
                  name="df-acrescimo"
                  checked={teveAcrescimo}
                  disabled={marcandoPago}
                  onChange={() => {
                    setTeveAcrescimo(true)
                    setErroPago(null)
                  }}
                />
                <span>
                  <strong>Sim, paguei com acréscimo</strong>
                  <span>Juros por atraso, multa ou taxa do contrato.</span>
                </span>
              </label>
            </div>
            {teveAcrescimo && (
              <>
                <div className="field df-confirm-field">
                  <label htmlFor="df-acrescimo-valor">
                    Valor dos juros, multa ou taxas (R$)
                  </label>
                  <input
                    id="df-acrescimo-valor"
                    inputMode="decimal"
                    placeholder="0,00"
                    value={acrescimoTexto}
                    autoFocus
                    disabled={marcandoPago}
                    onChange={(e) => {
                      setAcrescimoTexto(e.target.value)
                      setErroPago(null)
                    }}
                  />
                </div>
                {acrescimo > 0 && (
                  <p className="df-confirm-saldo">
                    Total pago:{' '}
                    <strong>{formatCurrency(valorPadrao + acrescimo)}</strong>.
                    Esse total entra no caixa e no resultado deste mês. Os
                    próximos meses continuam com o valor padrão de{' '}
                    {formatCurrency(confirmPago.valorMensal)}.
                  </p>
                )}
              </>
            )}
            {erroPago && (
              <p className="lanc-error df-confirm-field" role="alert">
                {erroPago}
              </p>
            )}
            <div className="df-form-actions">
              <button
                type="button"
                className="btn btn-ghost"
                disabled={marcandoPago}
                onClick={() => setConfirmPago(null)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="btn btn-accent"
                disabled={marcandoPago}
                onClick={() => void confirmarMarcarPago()}
              >
                {marcandoPago ? (
                  <>
                    <GlaziaSpinner size={16} /> Confirmando…
                  </>
                ) : (
                  'Sim, marcar como pago'
                )}
              </button>
            </div>
          </div>
        </div>
        )
      })()}

      {histOpen && (
        <div className="df-drawer-backdrop" role="presentation">
          <div
            className="df-drawer glass"
            role="dialog"
            aria-modal="true"
            aria-labelledby="df-hist-title"
          >
            <header className="df-drawer-head">
              <div>
                <h3 id="df-hist-title">Histórico de pagamentos</h3>
                <p>
                  {histOpen.descricao} · cada linha é uma sinalização de
                  quitação.
                </p>
              </div>
              <button
                type="button"
                className="btn-icon"
                onClick={() => setHistOpen(null)}
                aria-label="Fechar"
              >
                <X size={18} />
              </button>
            </header>

            {histLoading ? (
              <p className="lanc-muted">
                <GlaziaSpinner size={16} /> Carregando…
              </p>
            ) : histItens.length === 0 ? (
              <p className="lanc-muted">
                Nenhum pagamento registrado para este custo ainda.
              </p>
            ) : (
              <ul className="df-hist-list">
                {histItens.map((h) => {
                  const acrescimo = h.valorAcrescimo ?? 0
                  const dica = acrescimo
                    ? `Pago com ${formatCurrency(acrescimo)} de juros, multa ou taxas (valor padrão ${formatCurrency(h.valorPadrao ?? h.valorPago - acrescimo)})`
                    : undefined
                  return (
                    <li key={h.id}>
                      <div>
                        <strong>
                          Pago em{' '}
                          {h.dataPagamento.split('-').reverse().join('/')}
                        </strong>
                        <span>
                          Competência{' '}
                          {h.competencia.split('-').reverse().join('/')}
                          {acrescimo > 0 &&
                            ` · ${formatCurrency(h.valorPadrao ?? h.valorPago - acrescimo)} + ${formatCurrency(acrescimo)} de juros/taxas`}
                        </span>
                      </div>
                      <em className="df-hist-valor">
                        {acrescimo > 0 && (
                          <span
                            className="df-hist-juros"
                            title={dica}
                            aria-label={dica}
                            role="img"
                          >
                            <BadgePercent size={15} aria-hidden="true" />
                          </span>
                        )}
                        {formatCurrency(h.valorPago)}
                      </em>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
