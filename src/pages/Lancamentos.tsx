import {
  ArrowLeft,
  ChevronRight,
  Frame,
  Layers,
  List,
  Pencil,
  Plus,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wrench,
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react'
import {
  atualizarVendaLancamento,
  criarVendaLancamento,
  excluirVendaLancamento,
  listarClientes,
  listarCustosCatalogo,
  listarLinhasCatalogo,
  listarLinhasCustoCatalogo,
  listarProdutosCatalogo,
  listarTiposCustoCatalogo,
  listarVendasLancamento,
  listarEstoqueDisponivel,
  obterVendaLancamento,
  simularSaidaEstoque,
} from '../services/api'
import type {
  CatalogoCustoItem,
  CatalogoProdutoItem,
  Cliente,
  CriarVendaPayload,
  EstoqueDisponivel,
  GastoLancamentoPayload,
  SimulacaoEstoque,
  VendaResumo,
} from '../types'
import { AlertaCustoReposicao } from '../components/AlertaCustoReposicao'
import { formatQtd, NOME_METODO, paraNumero } from '../utils/estoque'
import { ClienteFormModal } from '../components/ClienteFormModal'
import { ItemPreview } from '../components/ItemPreview'
import { SearchableSelect } from '../components/SearchableSelect'
import { useSearchParams } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import { mesComercialDaData, normalizarDiaInicio } from '../utils/periodo'
import { onTourAction } from '../tour/events'
import { FormCusto, GerenciarCustos } from './LancamentosCustos'
import {
  COR_SENTINELA,
  aplicarCoresCatalogo,
  chipsCoresItem,
  coresDimPadrao,
  isErroRotaCoresCatalogo,
  labelCorPrincipal,
  mensagemFalhaSalvarVenda,
  perguntaOptIn,
  politicaDaLinha,
  rotuloTipoCor,
  slotsExtras,
  type PoliticaCorLinha,
  type TipoCorPrincipal,
} from '../utils/coresVenda'
import { GlaziaSpinner } from '../components/ui/GlaziaSpinner'
import { EmptyState } from '../components/ui/EmptyState'
import { PageHeader } from '../components/ui/PageHeader'
import { useToast } from '../components/ui/toast-context'

type Modo = null | 'venda' | 'custo' | 'gerenciar' | 'gerenciar-custos'

type ItemForm = {
  key: string
  produto: string
  linha: string
  cor: string
  tipoCorPrincipal: TipoCorPrincipal | ''
  corPerfilExtra: string
  corVidroExtra: string
  corAcessorioExtra: string
  informarPerfil: boolean
  informarVidro: boolean
  informarAcessorio: boolean
  quantidade: string
  valorUnitario: string
}

type GastoForm = {
  key: string
  itemKey: string
  /** COMPRA = comprado para esta venda; ESTOQUE = saiu do estoque. */
  origem: 'COMPRA' | 'ESTOQUE'
  tipoCusto: string
  linhaCusto: string
  idCusto: string
  itemLivre: string
  quantidade: string
  valorUnitario: string
  /** ESTOQUE: material (id do catálogo de custos). */
  idEstoque: string
  /** ESTOQUE na edição: nome do material, caso ele não tenha mais saldo. */
  rotuloEstoque: string
  /** ESTOQUE sem saldo suficiente: preço pago por unidade no que faltou. */
  valorUnitarioFaltante: string
}

function emptyGasto(itemKey: string): GastoForm {
  return {
    key: uid(),
    itemKey,
    origem: 'COMPRA',
    tipoCusto: '',
    linhaCusto: '',
    idCusto: '',
    itemLivre: '',
    quantidade: '1',
    valorUnitario: '',
    idEstoque: '',
    rotuloEstoque: '',
    valorUnitarioFaltante: '',
  }
}

function ordenarTiposCusto(tipos: string[]) {
  const outros = tipos.filter((t) => t.toUpperCase() === 'OUTROS')
  const rest = tipos
    .filter((t) => t.toUpperCase() !== 'OUTROS')
    .sort((a, b) => a.localeCompare(b, 'pt-BR'))
  return [...rest, ...outros]
}

function money(value: number) {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

function parseDecimal(value: string) {
  return Number(String(value).replace(',', '.'))
}

function totalGastoForm(g: { quantidade: string; valorUnitario: string }) {
  const q = parseDecimal(g.quantidade)
  const u = parseDecimal(g.valorUnitario)
  if (!(q > 0) || Number.isNaN(u) || u < 0) return 0
  return Math.round(q * u * 100) / 100
}

function todayInput() {
  const agora = new Date()
  const ano = agora.getFullYear()
  const mes = String(agora.getMonth() + 1).padStart(2, '0')
  const dia = String(agora.getDate()).padStart(2, '0')
  return `${ano}-${mes}-${dia}`
}

const MSG_RECEBIMENTO_FUTURO =
  'Recebimento não pode ser em data futura. Se ainda não foi pago, informe a data prevista.'

function uid() {
  return `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

function emptyItem(): ItemForm {
  return {
    key: uid(),
    produto: '',
    linha: '',
    cor: '',
    tipoCorPrincipal: '',
    corPerfilExtra: '',
    corVidroExtra: '',
    corAcessorioExtra: '',
    informarPerfil: false,
    informarVidro: false,
    informarAcessorio: false,
    quantidade: '1',
    valorUnitario: '',
  }
}

const TIPO_COR_UI: Array<{
  id: TipoCorPrincipal
  label: string
  hint: string
  Icon: typeof Frame
}> = [
  { id: 'PERFIL', label: 'Perfil', hint: 'Acabamento do alumínio', Icon: Frame },
  { id: 'VIDRO', label: 'Vidro', hint: 'Incolor, fumê, extra clear…', Icon: Layers },
  {
    id: 'ACESSORIO',
    label: 'Acessórios',
    hint: 'Ferragem, puxador, kit',
    Icon: Wrench,
  },
]

export function Lancamentos() {
  const toast = useToast()
  const [searchParams, setSearchParams] = useSearchParams()
  // "Lançar compra" na página Estoque abre o custo já marcado para o estoque.
  const [compraEstoque, setCompraEstoque] = useState(
    () => searchParams.get('novo') === 'custo-estoque',
  )
  const [modo, setModo] = useState<Modo>(() =>
    searchParams.get('novo') === 'custo-estoque' ? 'custo' : null,
  )
  const [editVendaId, setEditVendaId] = useState<string | null>(null)
  const [editCustoId, setEditCustoId] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [tourDemoSinal, setTourDemoSinal] = useState<
    'off' | 'escolher' | 'sim'
  >('off')

  useEffect(() => {
    if (searchParams.has('novo')) {
      setSearchParams({}, { replace: true })
    }
  }, [searchParams, setSearchParams])

  useEffect(() => {
    return onTourAction((action) => {
      if (action === 'reset-lancamentos') {
        setModo(null)
        setEditVendaId(null)
        setEditCustoId(null)
        setErro(null)
        setTourDemoSinal('off')
      }
      if (action === 'reset-feature-demo') {
        setTourDemoSinal('off')
      }
      if (action === 'open-venda') {
        setErro(null)
        setEditVendaId(null)
        setEditCustoId(null)
        setModo('venda')
      }
      if (action === 'open-sinal-demo') {
        setErro(null)
        setEditVendaId(null)
        setEditCustoId(null)
        setModo('venda')
        setTourDemoSinal('escolher')
      }
      if (action === 'sinal-demo-sim') {
        setErro(null)
        setEditVendaId(null)
        setModo('venda')
        setTourDemoSinal('sim')
      }
      if (action === 'open-custo') {
        setErro(null)
        setEditCustoId(null)
        setModo('custo')
      }
    })
  }, [])

  return (
    <div className="lanc-page">
      {modo === null && (
        <>
          <PageHeader
            eyebrow="Operação do dia"
            title="O que você quer lançar?"
            description="Formulários com menus do catálogo. Os fatos vão para o analytics."
          />

          <div className="lanc-hub">
            <button
              type="button"
              data-tour="lanc-venda"
              className="lanc-choice glass sale fade-up fade-up-delay-1"
              onClick={() => {
                setErro(null)
                setEditVendaId(null)
                setModo('venda')
              }}
            >
              <span className="lanc-choice-icon">
                <TrendingUp size={20} />
              </span>
              <span className="lanc-choice-copy">
                <strong>Lançar venda</strong>
                <span>Itens, valores e previsão de recebimento</span>
              </span>
              <ChevronRight size={18} className="lanc-choice-go" aria-hidden="true" />
            </button>

            <button
              type="button"
              data-tour="lanc-custo"
              className="lanc-choice glass cost fade-up fade-up-delay-2"
              onClick={() => {
                setErro(null)
                setEditCustoId(null)
                setModo('custo')
              }}
            >
              <span className="lanc-choice-icon">
                <TrendingDown size={20} />
              </span>
              <span className="lanc-choice-copy">
                <strong>Lançar custo</strong>
                <span>Estoque ou associado a uma venda</span>
              </span>
              <ChevronRight size={18} className="lanc-choice-go" aria-hidden="true" />
            </button>

            <button
              type="button"
              data-tour="lanc-gerenciar"
              className="lanc-choice glass neutral fade-up fade-up-delay-3"
              onClick={() => {
                setErro(null)
                setModo('gerenciar')
              }}
            >
              <span className="lanc-choice-icon">
                <List size={20} />
              </span>
              <span className="lanc-choice-copy">
                <strong>Gerenciar vendas</strong>
                <span>Editar ou excluir lançamentos recentes</span>
              </span>
              <ChevronRight size={18} className="lanc-choice-go" aria-hidden="true" />
            </button>

            <button
              type="button"
              data-tour="lanc-gerenciar-custos"
              className="lanc-choice glass cost fade-up fade-up-delay-3"
              onClick={() => {
                setErro(null)
                setModo('gerenciar-custos')
              }}
            >
              <span className="lanc-choice-icon">
                <List size={20} />
              </span>
              <span className="lanc-choice-copy">
                <strong>Gerenciar custos</strong>
                <span>Estoque e custos associados a vendas</span>
              </span>
              <ChevronRight size={18} className="lanc-choice-go" aria-hidden="true" />
            </button>
          </div>
        </>
      )}

      {modo === 'venda' && (
        <FormVenda
          vendaId={editVendaId}
          tourDemoSinal={tourDemoSinal}
          onBack={() => {
            setEditVendaId(null)
            setModo(editVendaId ? 'gerenciar' : null)
          }}
          onDone={(msg) => {
            toast.success(msg)
            setEditVendaId(null)
            setModo(null)
          }}
          erro={erro}
          setErro={setErro}
        />
      )}

      {modo === 'gerenciar' && (
        <GerenciarVendas
          onBack={() => setModo(null)}
          onEdit={(id) => {
            setErro(null)
            setEditVendaId(id)
            setModo('venda')
          }}
          onDeleted={(msg) => toast.success(msg)}
          erro={erro}
          setErro={setErro}
        />
      )}

      {modo === 'gerenciar-custos' && (
        <GerenciarCustos
          onBack={() => setModo(null)}
          onEdit={(id) => {
            setErro(null)
            setEditCustoId(id)
            setModo('custo')
          }}
          onDeleted={(msg) => toast.success(msg)}
          erro={erro}
          setErro={setErro}
        />
      )}

      {modo === 'custo' && (
        <FormCusto
          custoId={editCustoId}
          paraEstoqueInicial={compraEstoque && !editCustoId}
          onBack={() => {
            setCompraEstoque(false)
            setEditCustoId(null)
            setModo(editCustoId ? 'gerenciar-custos' : null)
          }}
          onDone={(msg) => {
            toast.success(msg)
            setCompraEstoque(false)
            setEditCustoId(null)
            setModo(null)
          }}
          erro={erro}
          setErro={setErro}
        />
      )}

    </div>
  )
}

function FormShell({
  title,
  tone,
  onBack,
  children,
  previews,
}: {
  title: string
  tone: 'sale' | 'cost'
  onBack: () => void
  children: ReactNode
  previews: Array<{ key: string; kind: string; label: string }>
}) {
  return (
    <div className={`lanc-form-shell glass fade-up ${tone}`}>
      <div className="lanc-form-layout">
        <div className="lanc-form-main">
          <div className="lanc-wizard-top">
            <button type="button" className="btn btn-ghost btn-sm lanc-back" onClick={onBack}>
              <ArrowLeft size={16} /> Voltar
            </button>
            <h2>{title}</h2>
          </div>
          {children}
        </div>
        <aside className="lanc-preview" aria-hidden="true">
          {previews.length === 0 ? (
            <ItemPreview kind="JANELA" label="Selecione um produto" tone={tone} />
          ) : (
            <div className="lanc-preview-stack">
              {previews.map((p, index) => (
                <ItemPreview
                  key={p.key}
                  kind={p.kind}
                  label={p.label}
                  tone={tone}
                  index={index}
                />
              ))}
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}

function FormVenda({
  vendaId,
  tourDemoSinal = 'off',
  onBack,
  onDone,
  erro,
  setErro: setErroProp,
}: {
  vendaId?: string | null
  tourDemoSinal?: 'off' | 'escolher' | 'sim'
  onBack: () => void
  onDone: (msg: string) => void
  erro: string | null
  setErro: (v: string | null) => void
}) {
  const setErro = useCallback(
    (v: string | null) => {
      if (v && isErroRotaCoresCatalogo(v)) {
        setErroProp(null)
        return
      }
      setErroProp(v)
    },
    [setErroProp],
  )
  const editando = Boolean(vendaId)
  const { usuario } = useApp()
  /** Material com saldo no estoque (null = ainda não carregado). */
  const [estoqueDisp, setEstoqueDisp] = useState<EstoqueDisponivel[] | null>(null)
  /** Prévia do custo de cada gasto "saiu do estoque", por chave do gasto. */
  const [previas, setPrevias] = useState<
    Record<string, { chave: string; sim: SimulacaoEstoque | null; erro?: string }>
  >({})
  const pedidosPrevia = useRef<Record<string, string>>({})
  const diaInicio = normalizarDiaInicio(usuario?.diaInicioPeriodo)
  const [linhasOpts, setLinhasOpts] = useState<string[]>([])
  const [politicaPorLinha, setPoliticaPorLinha] = useState<
    Record<string, PoliticaCorLinha>
  >({})
  const [coresDim, setCoresDim] = useState<Record<string, string[]>>(
    coresDimPadrao,
  )
  /** Cache de SKUs por linha � carrega sob demanda (evita truncar o catálogo). */
  const [skusPorLinha, setSkusPorLinha] = useState<
    Record<string, CatalogoProdutoItem[]>
  >({})
  const [custosPorFiltro, setCustosPorFiltro] = useState<
    Record<string, CatalogoCustoItem[]>
  >({})
  const [linhasCustoPorTipo, setLinhasCustoPorTipo] = useState<
    Record<string, string[]>
  >({})
  const [tiposCusto, setTiposCusto] = useState<string[]>([])
  const [clientes, setClientes] = useState<Cliente[]>([])
  const [idCliente, setIdCliente] = useState('')
  const [modalCliente, setModalCliente] = useState(false)
  const [itens, setItens] = useState<ItemForm[]>([emptyItem()])
  const [gastos, setGastos] = useState<GastoForm[]>([])
  const [incluirGastos, setIncluirGastos] = useState(false)
  const [dataVenda, setDataVenda] = useState(todayInput())
  const [previsao, setPrevisao] = useState(todayInput())
  const [observacao, setObservacao] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [loading, setLoading] = useState(true)
  const [carregandoLinha, setCarregandoLinha] = useState<string | null>(null)
  const [confirmEdit, setConfirmEdit] = useState(false)
  const [confirmSinal, setConfirmSinal] = useState(false)
  const [sinalModo, setSinalModo] = useState<'escolher' | 'sim'>('escolher')
  const [valorSinalInput, setValorSinalInput] = useState('')
  const [erroSinal, setErroSinal] = useState<string | null>(null)
  const [confirmPago, setConfirmPago] = useState(false)
  const [pagoModo, setPagoModo] = useState<'escolher' | 'nao' | 'total' | 'parcial'>(
    'escolher',
  )
  const [dataRecebimento, setDataRecebimento] = useState(todayInput())
  const [previsaoSaldo, setPrevisaoSaldo] = useState(todayInput())
  const [valorPagoInput, setValorPagoInput] = useState('')
  const [erroPago, setErroPago] = useState<string | null>(null)
  const [jaRecebido, setJaRecebido] = useState(false)
  const [recebimentoParcial, setRecebimentoParcial] = useState(false)
  const [pendingPayload, setPendingPayload] = useState<CriarVendaPayload | null>(
    null,
  )

  const carregarClientes = async () => {
    const res = await listarClientes()
    setClientes(res.itens.filter((c) => c.matricula !== '00000001'))
  }

  const garantirSkusLinha = async (linha: string) => {
    if (!linha || skusPorLinha[linha]) return
    setCarregandoLinha(linha)
    try {
      const res = await listarProdutosCatalogo({ linha })
      setSkusPorLinha((prev) => ({ ...prev, [linha]: res.itens }))
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao carregar produtos da linha')
    } finally {
      setCarregandoLinha(null)
    }
  }

  const chaveCusto = (tipo: string, linha: string) => `${tipo}::${linha}`

  const carregarTiposCusto = async () => {
    if (tiposCusto.length) return
    try {
      const res = await listarTiposCustoCatalogo()
      setTiposCusto(ordenarTiposCusto(res.itens.map((i) => i.tipoCusto)))
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao carregar tipos de custo')
    }
  }

  const garantirLinhasCustoTipo = async (tipo: string) => {
    if (!tipo) return [] as string[]
    const cached = linhasCustoPorTipo[tipo]
    if (cached) return cached
    const res = await listarLinhasCustoCatalogo(tipo)
    const linhas = res.itens.map((i) => i.linha)
    setLinhasCustoPorTipo((prev) => ({ ...prev, [tipo]: linhas }))
    return linhas
  }

  const garantirCustosTipo = async (tipo: string, linha: string) => {
    if (!tipo) return
    const key = chaveCusto(tipo, linha)
    if (custosPorFiltro[key]) return
    const res = await listarCustosCatalogo(
      linha ? { tipoCusto: tipo, linha } : { tipoCusto: tipo },
    )
    setCustosPorFiltro((prev) => ({ ...prev, [key]: res.itens }))
  }

  const resolverLinhaCusto = (tipo: string, linhas: string[]) => {
    if (tipo.toUpperCase() === 'OUTROS') {
      return linhas.find((l) => l.toUpperCase() === 'GERAL') ?? linhas[0] ?? 'GERAL'
    }
    if (linhas.length === 1) return linhas[0]
    return ''
  }

  const aplicarTipoNoGasto = async (gastoKey: string, tipo: string) => {
    if (!tipo) {
      setGastos((prev) =>
        prev.map((x) =>
          x.key === gastoKey
            ? { ...x, tipoCusto: '', linhaCusto: '', idCusto: '', itemLivre: '' }
            : x,
        ),
      )
      return
    }
    const linhas = await garantirLinhasCustoTipo(tipo)
    const linha = resolverLinhaCusto(tipo, linhas)
    if (linha || linhas.length === 0) {
      await garantirCustosTipo(tipo, linha)
    }
    setGastos((prev) =>
      prev.map((x) =>
        x.key === gastoKey
          ? { ...x, tipoCusto: tipo, linhaCusto: linha, idCusto: '', itemLivre: '' }
          : x,
      ),
    )
  }

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const [linhas, cli] = await Promise.all([
          listarLinhasCatalogo(),
          listarClientes(),
        ])
        if (!alive) return
        setLinhasOpts(linhas.itens.map((i) => i.linha))
        setPoliticaPorLinha(
          Object.fromEntries(
            linhas.itens.map((i) => [
              i.linha,
              politicaDaLinha(i.linha, i.corPrincipal),
            ]),
          ),
        )
        setClientes(cli.itens.filter((c) => c.matricula !== '00000001'))
        setCoresDim(aplicarCoresCatalogo(linhas.cores))

        if (!vendaId) return

        const det = await obterVendaLancamento(vendaId)
        if (!alive) return
        setIdCliente(det.idCliente ?? '')
        setDataVenda((det.dataVenda || todayInput()).slice(0, 10))
        setPrevisao(det.dataPrevisaoRecebimento || todayInput())
        setObservacao(det.observacao ?? '')
        setJaRecebido(det.jaRecebido)
        setRecebimentoParcial(Boolean(det.recebimentoParcial))

        const nextItens: ItemForm[] = []
        const nextGastos: GastoForm[] = []
        const linhasUsadas = new Set<string>()

        for (const item of det.itens) {
          const key = uid()
          const tipo = (item.tipoCorPrincipal ?? 'PERFIL') as TipoCorPrincipal
          nextItens.push({
            key,
            linha: item.linha,
            produto: item.produto,
            cor: item.cor,
            tipoCorPrincipal: tipo,
            informarPerfil: Boolean(item.corPerfil) && tipo !== 'PERFIL',
            informarVidro: Boolean(item.corVidro) && tipo !== 'VIDRO',
            informarAcessorio:
              Boolean(item.corAcessorio) && tipo !== 'ACESSORIO',
            corPerfilExtra: tipo === 'PERFIL' ? '' : (item.corPerfil ?? ''),
            corVidroExtra: tipo === 'VIDRO' ? '' : (item.corVidro ?? ''),
            corAcessorioExtra:
              tipo === 'ACESSORIO' ? '' : (item.corAcessorio ?? ''),
            quantidade: String(item.quantidade).replace('.', ','),
            valorUnitario: String(item.valorUnitario).replace('.', ','),
          })
          if (item.linha) linhasUsadas.add(item.linha)
          for (const g of item.gastos) {
            if (g.origem === 'ESTOQUE') {
              nextGastos.push({
                ...emptyGasto(key),
                origem: 'ESTOQUE',
                idEstoque: String(g.idCustoCatalogo),
                rotuloEstoque: g.descricao,
                quantidade: String(g.quantidade ?? 1).replace('.', ','),
              })
              continue
            }
            const tipo = g.tipoCusto ?? ''
            nextGastos.push({
              ...emptyGasto(key),
              key: uid(),
              itemKey: key,
              tipoCusto: tipo,
              linhaCusto: g.linha ?? '',
              idCusto: String(g.idCustoCatalogo),
              itemLivre:
                tipo.toUpperCase() === 'OUTROS' ? g.descricao : '',
              quantidade: String(g.quantidade ?? 1).replace('.', ','),
              valorUnitario: String(
                g.valorUnitario ?? g.valor,
              ).replace('.', ','),
            })
          }
        }

        setItens(nextItens.length ? nextItens : [emptyItem()])
        setGastos(nextGastos)
        setIncluirGastos(nextGastos.length > 0)
        if (nextGastos.length) {
          listarEstoqueDisponivel()
            .then((r) => alive && setEstoqueDisp(r.itens))
            .catch(() => alive && setEstoqueDisp([]))
        }

        await Promise.all(
          [...linhasUsadas].map(async (linha) => {
            const prods = await listarProdutosCatalogo({ linha })
            if (!alive) return
            setSkusPorLinha((prev) => ({ ...prev, [linha]: prods.itens }))
          }),
        )

        if (nextGastos.length) {
          const tiposRes = await listarTiposCustoCatalogo()
          if (!alive) return
          setTiposCusto(
            ordenarTiposCusto(tiposRes.itens.map((i) => i.tipoCusto)),
          )
          const tiposUsados = [
            ...new Set(nextGastos.map((g) => g.tipoCusto).filter(Boolean)),
          ]
          await Promise.all(
            tiposUsados.map(async (tipo) => {
              const linhasRes = await listarLinhasCustoCatalogo(tipo)
              const linhas = linhasRes.itens.map((i) => i.linha)
              if (!alive) return
              setLinhasCustoPorTipo((prev) => ({ ...prev, [tipo]: linhas }))
              const linhasGasto = [
                ...new Set(
                  nextGastos
                    .filter((g) => g.tipoCusto === tipo)
                    .map((g) => g.linhaCusto),
                ),
              ]
              await Promise.all(
                linhasGasto.map(async (linha) => {
                  const custs = await listarCustosCatalogo(
                    linha
                      ? { tipoCusto: tipo, linha }
                      : { tipoCusto: tipo },
                  )
                  if (!alive) return
                  setCustosPorFiltro((prev) => ({
                    ...prev,
                    [chaveCusto(tipo, linha)]: custs.itens,
                  }))
                }),
              )
            }),
          )
        }
      } catch (e) {
        if (alive) {
          const msg =
            e instanceof Error ? e.message : 'Erro ao carregar catálogo/venda'
          if (!isErroRotaCoresCatalogo(msg)) setErro(msg)
        }
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [setErro, vendaId])

  /** Cascata canônica: Linha �  Produto �  Cor (dados da linha carregada). */
  const produtosPara = (linha: string) =>
    [
      ...new Set((skusPorLinha[linha] ?? []).map((c) => c.produto)),
    ].sort((a, b) => a.localeCompare(b, 'pt-BR'))

  const politicaDa = (linha: string): PoliticaCorLinha =>
    politicaPorLinha[linha] ?? politicaDaLinha(linha)

  const tipoDoItem = (item: ItemForm): TipoCorPrincipal | '' => {
    const politica = politicaDa(item.linha)
    if (politica === 'PERFIL' || politica === 'VIDRO') return politica
    return item.tipoCorPrincipal
  }

  const coresPara = (item: ItemForm) => {
    const tipo = tipoDoItem(item)
    const politica = politicaDa(item.linha)
    if (politica === 'PERGUNTAR') {
      if (!tipo) return []
      return coresDim[tipo] ?? []
    }
    return [
      ...new Set(
        (skusPorLinha[item.linha] ?? [])
          .filter((c) => c.produto === item.produto && c.cor !== COR_SENTINELA)
          .map((c) => c.cor),
      ),
    ].sort((a, b) => a.localeCompare(b, 'pt-BR'))
  }

  const coresOptIn = (tipo: TipoCorPrincipal) => coresDim[tipo] ?? []

  const resolveSku = (item: ItemForm) => {
    const lista = skusPorLinha[item.linha] ?? []
    if (politicaDa(item.linha) === 'PERGUNTAR') {
      return lista.find(
        (c) => c.produto === item.produto && c.cor === COR_SENTINELA,
      )
    }
    return lista.find(
      (c) =>
        c.linha === item.linha &&
        c.produto === item.produto &&
        c.cor === item.cor,
    )
  }

  const custosDoGasto = (g: GastoForm) =>
    custosPorFiltro[chaveCusto(g.tipoCusto, g.linhaCusto)] ?? []

  const total = itens.reduce((acc, item) => {
    const q = parseDecimal(item.quantidade)
    const v = parseDecimal(item.valorUnitario)
    if (!(q > 0) || !(v >= 0)) return acc
    return acc + q * v
  }, 0)

  const carregarEstoque = () => {
    if (estoqueDisp) return
    listarEstoqueDisponivel()
      .then((r) => setEstoqueDisp(r.itens))
      .catch(() => setEstoqueDisp([]))
  }

  // Prévia do custo do material do estoque, com uma pequena espera na digitação.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      for (const g of gastos) {
        const q = paraNumero(g.quantidade)
        if (g.origem !== 'ESTOQUE' || !g.idEstoque || !(q > 0)) continue
        const chave = `${g.idEstoque}|${q}`
        if (pedidosPrevia.current[g.key] === chave) continue
        pedidosPrevia.current[g.key] = chave
        // Resposta atrasada de um pedido anterior não sobrescreve a atual.
        const vigente = () => pedidosPrevia.current[g.key] === chave
        simularSaidaEstoque(Number(g.idEstoque), q, vendaId ?? undefined)
          .then((sim) => {
            if (vigente()) setPrevias((p) => ({ ...p, [g.key]: { chave, sim } }))
          })
          .catch((e) => {
            if (!vigente()) return
            setPrevias((p) => ({
              ...p,
              [g.key]: {
                chave,
                sim: null,
                erro: e instanceof Error ? e.message : 'Não foi possível calcular',
              },
            }))
          })
      }
    }, 350)
    return () => window.clearTimeout(timer)
  }, [gastos, vendaId])

  /** Prévia vigente do gasto (descarta a de item ou quantidade antigos). */
  const previaDe = (g: GastoForm) => {
    const p = previas[g.key]
    const chave = `${g.idEstoque}|${paraNumero(g.quantidade)}`
    return p && p.chave === chave ? p : null
  }

  const materialDoEstoque = (g: GastoForm) =>
    estoqueDisp?.find((m) => String(m.idCustoCatalogo) === g.idEstoque) ?? null

  const custoDoGasto = (g: GastoForm) => {
    if (g.origem !== 'ESTOQUE') return totalGastoForm(g)
    const sim = previaDe(g)?.sim
    if (!sim) return 0
    const faltante = paraNumero(g.valorUnitarioFaltante)
    const extra = sim.faltam > 0 && faltante > 0 ? sim.faltam * faltante : 0
    return Math.round((sim.valor + extra) * 100) / 100
  }

  const mudarOrigem = (key: string, origem: GastoForm['origem']) => {
    if (origem === 'ESTOQUE') carregarEstoque()
    setGastos((prev) =>
      prev.map((x) =>
        x.key === key
          ? { ...x, origem, idEstoque: '', rotuloEstoque: '', valorUnitarioFaltante: '' }
          : x,
      ),
    )
  }

  const alterarGasto = (key: string, patch: Partial<GastoForm>) =>
    setGastos((prev) => prev.map((x) => (x.key === key ? { ...x, ...patch } : x)))

  const temGastoDoEstoque = gastos.some((g) => g.origem === 'ESTOQUE')

  const totalCustos = incluirGastos
    ? gastos.reduce((acc, g) => acc + custoDoGasto(g), 0)
    : 0

  const vendaDeMesAnterior =
    !editando &&
    dataVenda.length === 10 &&
    mesComercialDaData(dataVenda, diaInicio) <
      mesComercialDaData(todayInput(), diaInicio)

  const previewList = itens
    .filter((i) => i.linha || i.produto)
    .map((i, index) => ({
      key: i.key,
      kind: i.produto || i.linha,
      label: [
        `Item ${itens.findIndex((x) => x.key === i.key) + 1}`,
        i.linha,
        i.produto,
        ...chipsCoresItem({
          tipoCorPrincipal: tipoDoItem(i) || undefined,
          cor: i.cor,
          corPerfil: i.informarPerfil ? i.corPerfilExtra : i.tipoCorPrincipal === 'PERFIL' || tipoDoItem(i) === 'PERFIL' ? i.cor : '',
          corVidro:
            tipoDoItem(i) === 'VIDRO'
              ? i.cor
              : i.informarVidro
                ? i.corVidroExtra
                : '',
          corAcessorio:
            tipoDoItem(i) === 'ACESSORIO'
              ? i.cor
              : i.informarAcessorio
                ? i.corAcessorioExtra
                : '',
        }).map((c) => `${rotuloTipoCor(c.tipo)} ${c.cor}`),
      ]
        .filter(Boolean)
        .join(' · '),
      index,
    }))

  const updateItem = (key: string, patch: Partial<ItemForm>) => {
    if (patch.linha) {
      void garantirSkusLinha(patch.linha)
    }
    setItens((prev) =>
      prev.map((item) => {
        if (item.key !== key) return item
        const next = { ...item, ...patch }
        if (patch.linha !== undefined) {
          const politica = politicaDa(patch.linha)
          next.produto = ''
          next.cor = ''
          next.tipoCorPrincipal =
            politica === 'PERGUNTAR' ? '' : politica
          next.informarPerfil = false
          next.informarVidro = false
          next.informarAcessorio = false
          next.corPerfilExtra = ''
          next.corVidroExtra = ''
          next.corAcessorioExtra = ''
        } else if (patch.produto !== undefined) {
          next.cor = ''
        } else if (patch.tipoCorPrincipal !== undefined) {
          next.cor = ''
          next.informarPerfil = false
          next.informarVidro = false
          next.informarAcessorio = false
          next.corPerfilExtra = ''
          next.corVidroExtra = ''
          next.corAcessorioExtra = ''
        }
        return next
      }),
    )
  }

  const salvar = async (e: FormEvent) => {
    e.preventDefault()
    setErro(null)

    const payloadItens = []
    for (const item of itens) {
      const sku = resolveSku(item)
      const tipo = tipoDoItem(item)
      if (!sku || !tipo || !item.cor) {
        setErro(
          politicaDa(item.linha) === 'PERGUNTAR'
            ? 'Em cada item, escolha linha, produto, o tipo da cor principal e a cor'
            : 'Preencha linha, produto e cor em todos os itens',
        )
        return
      }
      for (const extra of slotsExtras(tipo)) {
        const on =
          extra === 'PERFIL'
            ? item.informarPerfil
            : extra === 'VIDRO'
              ? item.informarVidro
              : item.informarAcessorio
        const val =
          extra === 'PERFIL'
            ? item.corPerfilExtra
            : extra === 'VIDRO'
              ? item.corVidroExtra
              : item.corAcessorioExtra
        if (on && !val) {
          setErro(`Informe a ${labelCorPrincipal(extra).toLowerCase()} ou desmarque a opção`)
          return
        }
      }
      const quantidade = Number(item.quantidade.replace(',', '.'))
      const valorUnitario = Number(item.valorUnitario.replace(',', '.'))
      if (!(quantidade > 0) || Number.isNaN(valorUnitario) || valorUnitario < 0) {
        setErro('Quantidade e valor unitário inválidos')
        return
      }

      const gastosDoItem = incluirGastos
        ? gastos.filter((g) => g.itemKey === item.key)
        : []

      const gastosPayload: GastoLancamentoPayload[] = []
      for (const g of gastosDoItem) {
        if (g.origem === 'ESTOQUE') {
          const material = materialDoEstoque(g)
          const quantidadeUsada = paraNumero(g.quantidade)
          if (!g.idEstoque || !(quantidadeUsada > 0)) {
            setErro(
              'Em cada material do estoque, escolha o material e quantas unidades foram usadas',
            )
            return
          }
          const sim = previaDe(g)?.sim
          const faltante = paraNumero(g.valorUnitarioFaltante)
          if (sim && sim.faltam > 0 && !(faltante > 0)) {
            setErro(
              `Faltam ${formatQtd(sim.faltam, material?.unidade)} de ${material?.descricao ?? g.rotuloEstoque} no estoque. Informe quanto foi pago por unidade no que faltou.`,
            )
            return
          }
          gastosPayload.push({
            idCustoCatalogo: Number(g.idEstoque),
            descricao: material?.descricao ?? g.rotuloEstoque,
            tipoCusto: material?.tipoCusto ?? undefined,
            espessura: material?.espessura ?? null,
            linha: material?.linha ?? null,
            origem: 'ESTOQUE',
            quantidade: quantidadeUsada,
            ...(faltante > 0 ? { valorUnitarioFaltante: faltante } : {}),
          })
          continue
        }
        const cat = g.tipoCusto.toUpperCase() === 'OUTROS'
          ? custosDoGasto(g)[0]
          : custosDoGasto(g).find((c) => String(c.idCusto) === g.idCusto)
        const descricao =
          g.tipoCusto.toUpperCase() === 'OUTROS'
            ? g.itemLivre.trim()
            : cat?.descricao
        const quantidade = parseDecimal(g.quantidade)
        const valorUnitario = parseDecimal(g.valorUnitario)
        const valor = totalGastoForm(g)
        if (
          !cat ||
          !descricao ||
          !(quantidade > 0) ||
          Number.isNaN(valorUnitario) ||
          valorUnitario < 0 ||
          !(valor > 0)
        ) {
          setErro(
            'Selecione o custo e informe quantidade e valor unitário em todos os gastos',
          )
          return
        }
        gastosPayload.push({
          idCustoCatalogo: cat.idCusto,
          descricao,
          tipoCusto: cat.tipoCusto || g.tipoCusto,
          espessura: cat.espessura,
          linha: g.tipoCusto.toUpperCase() === 'OUTROS' ? 'GERAL' : cat.linha,
          valor,
          quantidade,
          valorUnitario,
        })
      }

      payloadItens.push({
        idProdutoCatalogo: sku.idProduto,
        linha: sku.linha,
        produto: sku.produto,
        cor: item.cor,
        tipoCorPrincipal: tipo,
        corPerfil:
          tipo === 'PERFIL'
            ? item.cor
            : item.informarPerfil
              ? item.corPerfilExtra
              : null,
        corVidro:
          tipo === 'VIDRO'
            ? item.cor
            : item.informarVidro
              ? item.corVidroExtra
              : null,
        corAcessorio:
          tipo === 'ACESSORIO'
            ? item.cor
            : item.informarAcessorio
              ? item.corAcessorioExtra
              : null,
        unidadeVenda: sku.unidadeVenda,
        quantidade,
        valorUnitario,
        gastos: gastosPayload,
      })
    }

    if (!idCliente) {
      setErro('Selecione o cliente da venda')
      return
    }

    if (!dataVenda) {
      setErro('Informe a data da venda')
      return
    }

    const mesAnterior =
      !editando &&
      mesComercialDaData(dataVenda, diaInicio) <
        mesComercialDaData(todayInput(), diaInicio)

    if (!mesAnterior && !previsao) {
      setErro('Informe a previsão de recebimento')
      return
    }

    const payload: CriarVendaPayload = {
      idCliente,
      dataVenda,
      observacao: observacao.trim() || undefined,
      itens: payloadItens,
      ...(mesAnterior ? {} : { dataPrevisaoRecebimento: previsao }),
    }

    if (editando) {
      setPendingPayload({
        ...payload,
        dataPrevisaoRecebimento: previsao,
      })
      setConfirmEdit(true)
      return
    }

    setPendingPayload(payload)
    if (mesAnterior) {
      setPagoModo('escolher')
      setDataRecebimento(todayInput())
      setPrevisaoSaldo(todayInput())
      setValorPagoInput('')
      setErroPago(null)
      setConfirmPago(true)
      return
    }

    setSinalModo('escolher')
    setValorSinalInput('')
    setErroSinal(null)
    setConfirmSinal(true)
  }

  const fecharPago = () => {
    setConfirmPago(false)
    setPendingPayload(null)
    setPagoModo('escolher')
    setErroPago(null)
  }

  const dataRecebimentoValida = () => {
    if (!dataRecebimento) {
      setErroPago('Informe a data do recebimento')
      return false
    }
    if (dataRecebimento > todayInput()) {
      setErroPago(MSG_RECEBIMENTO_FUTURO)
      return false
    }
    return true
  }

  const confirmarCriacao = async (opts: {
    houveSinal: boolean
    valorSinal?: number
    dataRecebimento?: string
    dataPrevisaoRecebimento?: string
  }) => {
    if (!pendingPayload) return
    setSalvando(true)
    setErro(null)
    setErroSinal(null)
    setErroPago(null)
    try {
      const res = await criarVendaLancamento({
        ...pendingPayload,
        ...(opts.dataPrevisaoRecebimento
          ? { dataPrevisaoRecebimento: opts.dataPrevisaoRecebimento }
          : {}),
        houveSinal: opts.houveSinal,
        valorSinal: opts.valorSinal,
        ...(opts.dataRecebimento
          ? { dataRecebimento: opts.dataRecebimento }
          : {}),
      })
      setConfirmSinal(false)
      setConfirmPago(false)
      setPendingPayload(null)
      onDone(
        `${res.mensagem} · ${money(res.valorTotal)} · ${res.qtdItens} item(ns)`,
      )
    } catch (cause) {
      const msg = mensagemFalhaSalvarVenda(cause)
      if (confirmPago) setErroPago(msg)
      else setErroSinal(msg)
    } finally {
      setSalvando(false)
    }
  }

  const confirmarSemSinal = () => {
    void confirmarCriacao({ houveSinal: false })
  }

  const confirmarComSinal = () => {
    if (dataVenda > todayInput()) {
      setErroSinal(MSG_RECEBIMENTO_FUTURO)
      return
    }
    const valor = parseDecimal(valorSinalInput)
    if (!(valor > 0) || Number.isNaN(valor)) {
      setErroSinal('Informe o valor do sinal')
      return
    }
    if (valor > total + 0.001) {
      setErroSinal('O sinal não pode ser maior que o total da venda')
      return
    }
    void confirmarCriacao({
      houveSinal: true,
      valorSinal: Math.round(valor * 100) / 100,
    })
  }

  const confirmarNaoPago = () => {
    if (!previsaoSaldo) {
      setErroPago('Informe a previsão de recebimento')
      return
    }
    void confirmarCriacao({
      houveSinal: false,
      dataPrevisaoRecebimento: previsaoSaldo,
    })
  }

  const confirmarPagoTotal = () => {
    if (!dataRecebimentoValida()) return
    void confirmarCriacao({
      houveSinal: true,
      valorSinal: Math.round(total * 100) / 100,
      dataRecebimento,
    })
  }

  const confirmarPagoParcial = () => {
    const valor = parseDecimal(valorPagoInput)
    const teto = Math.round(total * 100) / 100
    if (!(valor > 0) || Number.isNaN(valor)) {
      setErroPago('Informe o valor pago')
      return
    }
    if (valor > teto + 0.001) {
      setErroPago('O valor pago não pode ser maior que o total da venda')
      return
    }
    if (valor >= teto - 0.001) {
      setErroPago('Para quitar o total, escolha 100%')
      return
    }
    if (!dataRecebimentoValida()) return
    if (!previsaoSaldo) {
      setErroPago('Informe a previsão de recebimento do saldo')
      return
    }
    void confirmarCriacao({
      houveSinal: true,
      valorSinal: Math.round(valor * 100) / 100,
      dataRecebimento,
      dataPrevisaoRecebimento: previsaoSaldo,
    })
  }

  const confirmarEdicao = async () => {
    if (!vendaId || !pendingPayload) return
    setSalvando(true)
    setErro(null)
    try {
      const res = await atualizarVendaLancamento(vendaId, pendingPayload)
      setConfirmEdit(false)
      setPendingPayload(null)
      onDone(
        `${res.mensagem} · ${money(res.valorTotal)} · ${res.qtdItens} item(ns)`,
      )
    } catch (cause) {
      setErro(mensagemFalhaSalvarVenda(cause))
    } finally {
      setSalvando(false)
    }
  }

  const opcoesItemVenda = itens.map((i, idx) => ({
    value: i.key,
    label: `Item ${idx + 1}${i.linha ? ` · ${i.linha}` : ''}${i.produto ? ` · ${i.produto}` : ''}`,
  }))

  /** Campos do gasto "saiu do estoque": material, quantidade e a prévia do custo. */
  const blocoEstoque = (g: GastoForm) => {
    const material = materialDoEstoque(g)
    const unidade = material?.unidade ?? 'UN'
    const opcoes = (estoqueDisp ?? []).map((m) => ({
      value: String(m.idCustoCatalogo),
      label: [
        m.espessura ? `${m.descricao} · ${m.espessura}` : m.descricao,
        `tem ${formatQtd(m.quantidade, m.unidade)}`,
        `${money(m.precoDaProximaSaida)}/${m.unidade.toLowerCase()}`,
      ].join(' · '),
    }))
    if (g.idEstoque && !material) {
      opcoes.unshift({
        value: g.idEstoque,
        label: `${g.rotuloEstoque || 'Material'} · usado nesta venda`,
      })
    }
    const previa = previaDe(g)
    const sim = previa?.sim ?? null
    const faltante = paraNumero(g.valorUnitarioFaltante)
    return (
      <>
        <div className="lanc-fields-row">
          <div className="field">
            <label>Item da venda</label>
            <SearchableSelect
              value={g.itemKey}
              options={opcoesItemVenda}
              onChange={(itemKey) => alterarGasto(g.key, { itemKey })}
            />
          </div>
          <div className="field grow">
            <label>Material do estoque</label>
            <SearchableSelect
              value={g.idEstoque}
              required={incluirGastos}
              disabled={estoqueDisp == null}
              placeholder={estoqueDisp == null ? 'Carregando o estoque…' : 'Busque o material…'}
              emptyMessage="Nenhum material com saldo"
              options={opcoes}
              onChange={(idEstoque) =>
                alterarGasto(g.key, { idEstoque, valorUnitarioFaltante: '' })
              }
            />
          </div>
        </div>
        <div className="lanc-fields-row compact">
          <div className="field">
            <label>Quantas usou? ({unidade.toLowerCase()})</label>
            <input
              inputMode="decimal"
              value={g.quantidade}
              onChange={(e) => alterarGasto(g.key, { quantidade: e.target.value })}
              required={incluirGastos}
            />
          </div>
          <div className="field">
            <label>Custo calculado</label>
            <input
              className="lanc-computed"
              readOnly
              tabIndex={-1}
              value={sim ? money(custoDoGasto(g)) : '—'}
            />
          </div>
          <button
            type="button"
            className="btn-ghost lanc-remove"
            aria-label="Remover gasto"
            onClick={() => setGastos((prev) => prev.filter((x) => x.key !== g.key))}
          >
            <Trash2 size={16} />
          </button>
        </div>
        {g.idEstoque && paraNumero(g.quantidade) > 0 && !previa && (
          <p className="lanc-muted">
            <GlaziaSpinner size={14} /> Calculando o custo…
          </p>
        )}
        {previa?.erro && <p className="lanc-error">{previa.erro}</p>}
        {sim && sim.quantidade > 0 && (
          <p className="gasto-estoque-previa">
            {formatQtd(sim.quantidade, unidade)} do estoque custaram{' '}
            <strong>{money(sim.valor)}</strong> ({NOME_METODO[sim.metodo].toLowerCase()}
            {sim.mantemCustoAnterior ? ', mantido do lançamento original' : ''}).{' '}
            {sim.faltam === 0 &&
              `Ficam ${formatQtd(Math.max(sim.disponivel - sim.quantidade, 0), unidade)} no estoque.`}
          </p>
        )}
        {sim && sim.faltam > 0 && (
          <div className="notice" data-tone="warn">
            <div className="estoque-form">
              <span>
                {sim.disponivel > 0
                  ? `O estoque só tem ${formatQtd(sim.disponivel, unidade)}. `
                  : 'Este material acabou no estoque. '}
                Faltam <strong>{formatQtd(sim.faltam, unidade)}</strong>: quanto você pagou por
                unidade nas que faltaram? Esse valor sai do caixa na data da venda.
              </span>
              <div className="lanc-fields-row compact">
                <div className="field">
                  <label>Pagou por unidade no que faltou (R$)</label>
                  <input
                    inputMode="decimal"
                    placeholder="0,00"
                    value={g.valorUnitarioFaltante}
                    onChange={(e) =>
                      alterarGasto(g.key, { valorUnitarioFaltante: e.target.value })
                    }
                    required={incluirGastos}
                  />
                </div>
                <div className="field">
                  <label>Sai do caixa</label>
                  <input
                    className="lanc-computed"
                    readOnly
                    tabIndex={-1}
                    value={money(faltante > 0 ? Math.round(sim.faltam * faltante * 100) / 100 : 0)}
                  />
                </div>
              </div>
            </div>
          </div>
        )}
      </>
    )
  }

  return (
    <>
    <FormShell
      title={editando ? 'Editar venda' : 'Nova venda'}
      tone="sale"
      onBack={onBack}
      previews={previewList}
    >
      {loading ? (
        <p className="lanc-muted">
          <GlaziaSpinner size={16} /> Carregando catálogo…
        </p>
      ) : (
        <form className="lanc-form-grid" onSubmit={(e) => void salvar(e)}>
          <fieldset className="lanc-fieldset" data-tour="lanc-cliente">
            <legend>Cliente</legend>
            <div className="lanc-fields-row">
              <div className="field full">
                <label htmlFor="venda-cliente">Quem comprou?</label>
                <div className="cliente-select-row">
                  <SearchableSelect
                    id="venda-cliente"
                    value={idCliente}
                    required
                    placeholder="Busque o cliente…"
                    options={clientes.map((c) => ({
                      value: c.matricula,
                      label: `${c.matricula} · ${c.nome} (${c.tipoPessoa})`,
                    }))}
                    onChange={setIdCliente}
                  />
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => setModalCliente(true)}
                  >
                    <Plus size={16} /> Novo cliente
                  </button>
                </div>
              </div>
            </div>
          </fieldset>

          {itens.map((item, index) => (
            <fieldset
              key={item.key}
              className="lanc-fieldset"
              data-tour={index === 0 ? 'lanc-itens' : undefined}
            >
              <legend>Item {index + 1}</legend>
              {item.cor ? (
                <div className="lanc-item-chips">
                  {chipsCoresItem({
                    tipoCorPrincipal: tipoDoItem(item) || undefined,
                    cor: item.cor,
                    corPerfil:
                      tipoDoItem(item) === 'PERFIL'
                        ? item.cor
                        : item.informarPerfil
                          ? item.corPerfilExtra
                          : '',
                    corVidro:
                      tipoDoItem(item) === 'VIDRO'
                        ? item.cor
                        : item.informarVidro
                          ? item.corVidroExtra
                          : '',
                    corAcessorio:
                      tipoDoItem(item) === 'ACESSORIO'
                        ? item.cor
                        : item.informarAcessorio
                          ? item.corAcessorioExtra
                          : '',
                  }).map((c) => (
                    <span key={c.tipo} className="lanc-cor-chip">
                      {rotuloTipoCor(c.tipo)} {c.cor}
                    </span>
                  ))}
                </div>
              ) : null}

              <div className="lanc-fields-row">
                <div className="field">
                  <label htmlFor={`linha-${item.key}`}>1. Linha</label>
                  <SearchableSelect
                    id={`linha-${item.key}`}
                    value={item.linha}
                    required
                    placeholder="Busque a linha…"
                    options={linhasOpts.map((l) => ({ value: l, label: l }))}
                    onChange={(linha) => updateItem(item.key, { linha })}
                  />
                  {carregandoLinha === item.linha && (
                    <span className="field-hint">Carregando produtos…</span>
                  )}
                </div>

                <div className="field">
                  <label htmlFor={`prod-${item.key}`}>2. Produto</label>
                  <SearchableSelect
                    id={`prod-${item.key}`}
                    value={item.produto}
                    required
                    disabled={!item.linha || !skusPorLinha[item.linha]}
                    placeholder={
                      !item.linha
                        ? 'Escolha a linha'
                        : !skusPorLinha[item.linha]
                          ? 'Carregando…'
                          : 'Busque o produto…'
                    }
                    options={produtosPara(item.linha).map((p) => ({
                      value: p,
                      label: p,
                    }))}
                    onChange={(produto) => updateItem(item.key, { produto })}
                  />
                </div>
              </div>

              {politicaDa(item.linha) === 'PERGUNTAR' && item.produto ? (
                <div className="lanc-tipo-cor">
                  <p className="lanc-tipo-cor-label">Qual é a cor principal?</p>
                  <div className="lanc-tipo-cor-grid" role="radiogroup">
                    {TIPO_COR_UI.map(({ id, label, hint, Icon }) => {
                      const ativo = item.tipoCorPrincipal === id
                      return (
                        <button
                          key={id}
                          type="button"
                          role="radio"
                          aria-checked={ativo}
                          className={`lanc-tipo-cor-card${ativo ? ' active' : ''}`}
                          onClick={() =>
                            updateItem(item.key, { tipoCorPrincipal: id })
                          }
                        >
                          <Icon size={18} />
                          <strong>{label}</strong>
                          <span>{hint}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              ) : null}

              <div className="lanc-fields-row">
                <div className="field">
                  <label htmlFor={`cor-${item.key}`}>
                    {tipoDoItem(item)
                      ? `3. ${labelCorPrincipal(tipoDoItem(item))}`
                      : '3. Cor'}
                  </label>
                  <SearchableSelect
                    id={`cor-${item.key}`}
                    value={item.cor}
                    required
                    disabled={
                      !item.produto ||
                      (politicaDa(item.linha) === 'PERGUNTAR' &&
                        !item.tipoCorPrincipal)
                    }
                    placeholder={
                      !item.produto
                        ? 'Escolha o produto'
                        : politicaDa(item.linha) === 'PERGUNTAR' &&
                            !item.tipoCorPrincipal
                          ? 'Escolha o tipo da cor'
                          : 'Busque a cor…'
                    }
                    options={coresPara(item).map((c) => ({
                      value: c,
                      label: c,
                    }))}
                    onChange={(cor) => updateItem(item.key, { cor })}
                  />
                </div>
              </div>

              {tipoDoItem(item) && item.produto ? (
                <div className="lanc-opt-cores">
                  <p className="lanc-opt-cores-title">Cores opcionais</p>
                  <p className="lanc-opt-cores-hint">
                    Informe só se quiser. O que ficar em branco entra como não
                    informado na análise.
                  </p>
                  {slotsExtras(tipoDoItem(item) as TipoCorPrincipal).map(
                    (slot) => {
                      const ligado =
                        slot === 'PERFIL'
                          ? item.informarPerfil
                          : slot === 'VIDRO'
                            ? item.informarVidro
                            : item.informarAcessorio
                      const valor =
                        slot === 'PERFIL'
                          ? item.corPerfilExtra
                          : slot === 'VIDRO'
                            ? item.corVidroExtra
                            : item.corAcessorioExtra
                      return (
                        <div key={slot} className="lanc-opt-row">
                          <label className="lanc-opt-toggle">
                            <input
                              type="checkbox"
                              checked={ligado}
                              onChange={(e) => {
                                const on = e.target.checked
                                if (slot === 'PERFIL') {
                                  updateItem(item.key, {
                                    informarPerfil: on,
                                    corPerfilExtra: on
                                      ? item.corPerfilExtra
                                      : '',
                                  })
                                } else if (slot === 'VIDRO') {
                                  updateItem(item.key, {
                                    informarVidro: on,
                                    corVidroExtra: on ? item.corVidroExtra : '',
                                  })
                                } else {
                                  updateItem(item.key, {
                                    informarAcessorio: on,
                                    corAcessorioExtra: on
                                      ? item.corAcessorioExtra
                                      : '',
                                  })
                                }
                              }}
                            />
                            <span>{perguntaOptIn(slot)}</span>
                          </label>
                          {ligado ? (
                            <div className="lanc-opt-select">
                              <SearchableSelect
                                id={`extra-${slot}-${item.key}`}
                                value={valor}
                                placeholder={`Busque a ${rotuloTipoCor(slot).toLowerCase()}…`}
                                options={coresOptIn(slot).map((c) => ({
                                  value: c,
                                  label: c,
                                }))}
                                onChange={(cor) => {
                                  if (slot === 'PERFIL') {
                                    updateItem(item.key, {
                                      corPerfilExtra: cor,
                                    })
                                  } else if (slot === 'VIDRO') {
                                    updateItem(item.key, {
                                      corVidroExtra: cor,
                                    })
                                  } else {
                                    updateItem(item.key, {
                                      corAcessorioExtra: cor,
                                    })
                                  }
                                }}
                              />
                              <button
                                type="button"
                                className="btn-ghost lanc-opt-clear"
                                onClick={() => {
                                  if (slot === 'PERFIL') {
                                    updateItem(item.key, {
                                      informarPerfil: false,
                                      corPerfilExtra: '',
                                    })
                                  } else if (slot === 'VIDRO') {
                                    updateItem(item.key, {
                                      informarVidro: false,
                                      corVidroExtra: '',
                                    })
                                  } else {
                                    updateItem(item.key, {
                                      informarAcessorio: false,
                                      corAcessorioExtra: '',
                                    })
                                  }
                                }}
                              >
                                Não informar
                              </button>
                            </div>
                          ) : null}
                        </div>
                      )
                    },
                  )}
                </div>
              ) : null}

              <div className="lanc-fields-row compact">
                <div className="field">
                  <label htmlFor={`qtd-${item.key}`}>Quantidade</label>
                  <input
                    id={`qtd-${item.key}`}
                    inputMode="decimal"
                    value={item.quantidade}
                    onChange={(e) =>
                      updateItem(item.key, { quantidade: e.target.value })
                    }
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor={`vu-${item.key}`}>Valor unitário (R$)</label>
                  <input
                    id={`vu-${item.key}`}
                    inputMode="decimal"
                    placeholder="0,00"
                    value={item.valorUnitario}
                    onChange={(e) =>
                      updateItem(item.key, { valorUnitario: e.target.value })
                    }
                    required
                  />
                </div>
                {itens.length > 1 && (
                  <button
                    type="button"
                    className="btn-ghost lanc-remove"
                    onClick={() =>
                      setItens((prev) => prev.filter((i) => i.key !== item.key))
                    }
                  >
                    <Trash2 size={16} /> Remover
                  </button>
                )}
              </div>
            </fieldset>
          ))}

          <button
            type="button"
            className="btn btn-ghost lanc-add-row"
            onClick={() => setItens((prev) => [...prev, emptyItem()])}
          >
            <Plus size={16} /> Adicionar item
          </button>

          <div className="lanc-fields-row" data-tour="lanc-previsao">
            <div className="field">
              <label htmlFor="data-venda">Data da venda</label>
              <input
                id="data-venda"
                type="date"
                value={dataVenda}
                onChange={(e) => setDataVenda(e.target.value)}
                required
              />
            </div>
            {!vendaDeMesAnterior && (
              <div className="field">
                <label htmlFor="previsao">Previsão de recebimento</label>
                <input
                  id="previsao"
                  type="date"
                  value={previsao}
                  onChange={(e) => setPrevisao(e.target.value)}
                  required
                />
              </div>
            )}
            <div className="field full">
              <label htmlFor="obs-venda">Observação (opcional)</label>
              <input
                id="obs-venda"
                value={observacao}
                onChange={(e) => setObservacao(e.target.value)}
                placeholder="Obra, referência, observações…"
              />
            </div>
          </div>

          {vendaDeMesAnterior && (
            <p className="lanc-muted">
              Esta venda entra nas análises do mês da data informada. Ao
              confirmar, diga se o valor já foi pago.
            </p>
          )}

          <label className="lanc-check">
            <input
              type="checkbox"
              checked={incluirGastos}
              onChange={(e) => {
                setIncluirGastos(e.target.checked)
                if (!e.target.checked) {
                  setGastos([])
                  return
                }
                void carregarTiposCusto()
                carregarEstoque()
              }}
            />
            Incluir gastos nestes itens (custos variáveis atrelados à venda e ao
            cliente)
          </label>

          {incluirGastos && (
            <fieldset className="lanc-fieldset soft">
              <legend>Gastos</legend>
              {temGastoDoEstoque && <AlertaCustoReposicao compacto />}
              {gastos.map((g) => {
                const isOutros = g.tipoCusto.toUpperCase() === 'OUTROS'
                const linhasTipo = linhasCustoPorTipo[g.tipoCusto] ?? []
                const mostraLinha =
                  Boolean(g.tipoCusto) && !isOutros && linhasTipo.length > 1
                const itensCusto = custosDoGasto(g)
                return (
                <div key={g.key} className="lanc-gasto-block">
                  <div
                    className="gasto-origem"
                    role="group"
                    aria-label="De onde veio este material?"
                  >
                    <button
                      type="button"
                      className="gasto-origem-opcao"
                      aria-pressed={g.origem === 'COMPRA'}
                      onClick={() => mudarOrigem(g.key, 'COMPRA')}
                    >
                      <strong>Comprado para esta venda</strong>
                      <span>Você informa o valor. Sai do caixa na data da venda.</span>
                    </button>
                    <button
                      type="button"
                      className="gasto-origem-opcao"
                      aria-pressed={g.origem === 'ESTOQUE'}
                      disabled={
                        g.origem !== 'ESTOQUE' &&
                        estoqueDisp != null &&
                        estoqueDisp.length === 0
                      }
                      onClick={() => mudarOrigem(g.key, 'ESTOQUE')}
                    >
                      <strong>Saiu do estoque</strong>
                      <span>
                        {estoqueDisp != null && estoqueDisp.length === 0
                          ? 'Nada no estoque agora.'
                          : 'Diga quantas unidades usou: o Glazia calcula o custo.'}
                      </span>
                    </button>
                  </div>
                  {g.origem === 'ESTOQUE' ? (
                    blocoEstoque(g)
                  ) : (
                  <>
                  <div className="lanc-fields-row">
                    <div className="field">
                      <label>Item da venda</label>
                      <SearchableSelect
                        value={g.itemKey}
                        options={itens.map((i, idx) => ({
                          value: i.key,
                          label: `Item ${idx + 1}${i.linha ? ` · ${i.linha}` : ''}${i.produto ? ` · ${i.produto}` : ''}`,
                        }))}
                        onChange={(itemKey) =>
                          setGastos((prev) =>
                            prev.map((x) =>
                              x.key === g.key ? { ...x, itemKey } : x,
                            ),
                          )
                        }
                      />
                    </div>
                    <div className="field">
                      <label>Tipo de custo</label>
                      <SearchableSelect
                        value={g.tipoCusto}
                        required={incluirGastos}
                        placeholder="Busque o tipo…"
                        options={tiposCusto.map((t) => ({ value: t, label: t }))}
                        onChange={(tipo) => void aplicarTipoNoGasto(g.key, tipo)}
                      />
                    </div>
                    {mostraLinha && (
                      <div className="field">
                        <label>Linha</label>
                        <SearchableSelect
                          value={g.linhaCusto}
                          required={incluirGastos}
                          placeholder="Busque a linha…"
                          options={linhasTipo.map((l) => ({ value: l, label: l }))}
                          onChange={(linha) => {
                            setGastos((prev) =>
                              prev.map((x) =>
                                x.key === g.key
                                  ? { ...x, linhaCusto: linha, idCusto: '' }
                                  : x,
                              ),
                            )
                            if (g.tipoCusto) void garantirCustosTipo(g.tipoCusto, linha)
                          }}
                        />
                      </div>
                    )}
                    <div className="field grow">
                      <label>Item</label>
                      {isOutros ? (
                        <input
                          value={g.itemLivre}
                          onChange={(e) =>
                            setGastos((prev) =>
                              prev.map((x) =>
                                x.key === g.key
                                  ? { ...x, itemLivre: e.target.value }
                                  : x,
                              ),
                            )
                          }
                          placeholder="Digite o item"
                          required={incluirGastos}
                        />
                      ) : (
                        <SearchableSelect
                          value={g.idCusto}
                          required={incluirGastos}
                          disabled={
                            !g.tipoCusto ||
                            (linhasTipo.length > 1 && !g.linhaCusto)
                          }
                          placeholder={
                            !g.tipoCusto
                              ? 'Escolha o tipo'
                              : linhasTipo.length > 1 && !g.linhaCusto
                                ? 'Escolha a linha'
                                : 'Busque o item…'
                          }
                          options={itensCusto.map((c) => ({
                            value: String(c.idCusto),
                            label: c.rotulo,
                          }))}
                          onChange={(idCusto) =>
                            setGastos((prev) =>
                              prev.map((x) =>
                                x.key === g.key ? { ...x, idCusto } : x,
                              ),
                            )
                          }
                        />
                      )}
                    </div>
                  </div>
                  <div className="lanc-fields-row compact">
                    <div className="field">
                      <label>Quantidade</label>
                      <input
                        inputMode="decimal"
                        value={g.quantidade}
                        onChange={(e) =>
                          setGastos((prev) =>
                            prev.map((x) =>
                              x.key === g.key
                                ? { ...x, quantidade: e.target.value }
                                : x,
                            ),
                          )
                        }
                        required={incluirGastos}
                      />
                    </div>
                    <div className="field">
                      <label>Valor unitário (R$)</label>
                      <input
                        inputMode="decimal"
                        placeholder="0,00"
                        value={g.valorUnitario}
                        onChange={(e) =>
                          setGastos((prev) =>
                            prev.map((x) =>
                              x.key === g.key
                                ? { ...x, valorUnitario: e.target.value }
                                : x,
                            ),
                          )
                        }
                        required={incluirGastos}
                      />
                    </div>
                    <div className="field">
                      <label>Valor total</label>
                      <input
                        className="lanc-computed"
                        readOnly
                        tabIndex={-1}
                        value={money(totalGastoForm(g))}
                      />
                    </div>
                    <button
                      type="button"
                      className="btn-ghost lanc-remove"
                      onClick={() =>
                        setGastos((prev) => prev.filter((x) => x.key !== g.key))
                      }
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                  </>
                  )}
                </div>
                )
              })}
              <button
                type="button"
                className="btn btn-ghost lanc-add-row"
                onClick={() => {
                  void carregarTiposCusto()
                  carregarEstoque()
                  setGastos((prev) => [
                    ...prev,
                    emptyGasto(itens[0]?.key ?? ''),
                  ])
                }}
              >
                <Plus size={16} /> Adicionar gasto
              </button>
            </fieldset>
          )}

          <div className="lanc-form-footer">
            <div className="lanc-total-stack">
              {incluirGastos && gastos.length > 0 ? (
                <div className="lanc-custos">
                  Custos <strong>{money(totalCustos)}</strong>
                </div>
              ) : null}
              <div className="lanc-total">
                Total <strong>{money(total)}</strong>
              </div>
            </div>
            <button
              type="submit"
              data-tour="lanc-salvar-venda"
              className="btn btn-accent"
              disabled={salvando}
            >
              {salvando ? (
                <>
                  <GlaziaSpinner size={16} /> Salvando…
                </>
              ) : editando ? (
                'Salvar alterações'
              ) : (
                'Confirmar venda'
              )}
            </button>
          </div>

          {erro && !isErroRotaCoresCatalogo(erro) && (
            <p className="lanc-error">{erro}</p>
          )}
        </form>
      )}
    </FormShell>

    <ClienteFormModal
      open={modalCliente}
      onClose={() => setModalCliente(false)}
      onSaved={(cli) => {
        void carregarClientes().then(() => setIdCliente(cli.matricula))
      }}
    />

    {confirmEdit && (
      <div className="df-drawer-backdrop" role="presentation">
        <div
          className="df-confirm glass"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="lanc-edit-venda-title"
        >
          <h3 id="lanc-edit-venda-title">Confirmar edição da venda</h3>
          <p>
            Tem certeza que deseja salvar as alterações nesta venda?
            {recebimentoParcial
              ? ' Esta venda tem sinal ou recebimento parcial — o saldo em aberto será ajustado ao novo total. Os valores já recebidos não mudam.'
              : jaRecebido
                ? ' Esta venda já foi recebida por completo — se o total aumentar, a diferença fica a receber. Não é possível reduzir abaixo do já recebido.'
                : ' Itens, cliente, valores e previsão serão substituídos.'}
          </p>
          <div className="df-form-actions">
            <button
              type="button"
              className="btn btn-ghost"
              disabled={salvando}
              onClick={() => {
                setConfirmEdit(false)
                setPendingPayload(null)
              }}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="btn btn-accent"
              disabled={salvando}
              onClick={() => void confirmarEdicao()}
            >
              {salvando ? (
                <>
                  <GlaziaSpinner size={16} /> Salvando…
                </>
              ) : (
                'Sim, salvar edição'
              )}
            </button>
          </div>
        </div>
      </div>
    )}

    {confirmSinal && (
      <div className="df-drawer-backdrop" role="presentation">
        <div
          className="df-confirm df-confirm-wide glass"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="lanc-sinal-title"
        >
          <h3 id="lanc-sinal-title">Houve algum sinal de pagamento?</h3>
          <p>
            No fechamento do contrato, às vezes entra um sinal e o restante
            fica a receber. O total desta venda é{' '}
            <strong>{money(total)}</strong>.
          </p>
          {sinalModo === 'escolher' ? (
            <div className="df-confirm-stack">
              <button
                type="button"
                className="btn btn-accent"
                disabled={salvando}
                onClick={confirmarSemSinal}
              >
                {salvando ? (
                  <>
                    <GlaziaSpinner size={16} /> Salvando…
                  </>
                ) : (
                  'Não, o valor fica completo'
                )}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={salvando}
                onClick={() => {
                  setSinalModo('sim')
                  setErroSinal(null)
                }}
              >
                Sim, houve sinal
              </button>
            </div>
          ) : (
            <>
              <div className="field df-confirm-field">
                <label htmlFor="valor-sinal">Valor do sinal (R$)</label>
                <input
                  id="valor-sinal"
                  inputMode="decimal"
                  placeholder="0,00"
                  value={valorSinalInput}
                  autoFocus
                  onChange={(e) => {
                    setValorSinalInput(e.target.value)
                    setErroSinal(null)
                  }}
                />
              </div>
              {(() => {
                const v = parseDecimal(valorSinalInput)
                const valido = v > 0 && v <= total + 0.001
                const pendente = valido
                  ? Math.round((total - v) * 100) / 100
                  : null
                if (pendente == null) return null
                return (
                  <p className="df-confirm-saldo">
                    {pendente > 0
                      ? `Ficará pendente ${money(pendente)}.`
                      : 'O sinal cobre o total — nada fica a receber.'}
                  </p>
                )
              })()}
              {erroSinal && <p className="lanc-error">{erroSinal}</p>}
              <div className="df-form-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={salvando}
                  onClick={() => {
                    setSinalModo('escolher')
                    setValorSinalInput('')
                    setErroSinal(null)
                  }}
                >
                  Voltar
                </button>
                <button
                  type="button"
                  className="btn btn-accent"
                  disabled={salvando}
                  onClick={confirmarComSinal}
                >
                  {salvando ? (
                    <>
                      <GlaziaSpinner size={16} /> Salvando…
                    </>
                  ) : (
                    'Confirmar venda'
                  )}
                </button>
              </div>
            </>
          )}
          {sinalModo === 'escolher' && (
            <div className="df-form-actions df-confirm-foot">
              <button
                type="button"
                className="btn btn-ghost"
                disabled={salvando}
                onClick={() => {
                  setConfirmSinal(false)
                  setPendingPayload(null)
                  setErroSinal(null)
                }}
              >
                Cancelar
              </button>
            </div>
          )}
          {sinalModo === 'escolher' && erroSinal && (
            <p className="lanc-error">{erroSinal}</p>
          )}
        </div>
      </div>
    )}

    {confirmPago && (
      <div className="df-drawer-backdrop" role="presentation">
        <div
          className="df-confirm df-confirm-wide glass"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="lanc-pago-title"
        >
          <h3 id="lanc-pago-title">Este valor já foi pago?</h3>
          {pagoModo === 'escolher' ? (
            <>
              <p>
                A venda é de um mês anterior e entra nas análises desse mês. O
                total é <strong>{money(total)}</strong>. Se o dinheiro já
                entrou, informe quanto e em que dia. Recebimento não pode ser
                em data futura.
              </p>
              <div className="df-confirm-stack">
                <button
                  type="button"
                  className="btn btn-accent"
                  disabled={salvando}
                  onClick={() => {
                    setPagoModo('nao')
                    setErroPago(null)
                  }}
                >
                  Não, ainda não foi pago
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={salvando}
                  onClick={() => {
                    setPagoModo('total')
                    setDataRecebimento(todayInput())
                    setErroPago(null)
                  }}
                >
                  Sim, foi pago 100%
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={salvando}
                  onClick={() => {
                    setPagoModo('parcial')
                    setDataRecebimento(todayInput())
                    setErroPago(null)
                  }}
                >
                  Sim, foi pago em parte
                </button>
              </div>
              <div className="df-form-actions" style={{ marginTop: '0.85rem' }}>
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={salvando}
                  onClick={fecharPago}
                >
                  Cancelar
                </button>
              </div>
            </>
          ) : pagoModo === 'nao' ? (
            <>
              <p>
                Informe a data prevista para receber{' '}
                <strong>{money(total)}</strong>. Pode ser hoje ou uma data
                futura.
              </p>
              <div className="field" style={{ marginBottom: '0.75rem' }}>
                <label htmlFor="previsao-saldo">Data prevista</label>
                <input
                  id="previsao-saldo"
                  type="date"
                  value={previsaoSaldo}
                  autoFocus
                  onChange={(e) => {
                    setPrevisaoSaldo(e.target.value)
                    setErroPago(null)
                  }}
                />
              </div>
              {erroPago && <p className="lanc-error">{erroPago}</p>}
              <div className="df-form-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={salvando}
                  onClick={() => {
                    setPagoModo('escolher')
                    setErroPago(null)
                  }}
                >
                  Voltar
                </button>
                <button
                  type="button"
                  className="btn btn-accent"
                  disabled={salvando}
                  onClick={confirmarNaoPago}
                >
                  {salvando ? (
                    <>
                      <GlaziaSpinner size={16} /> Salvando…
                    </>
                  ) : (
                    'Confirmar venda'
                  )}
                </button>
              </div>
            </>
          ) : pagoModo === 'total' ? (
            <>
              <p>
                <strong>{money(total)}</strong> entra no caixa do mês da data
                do recebimento. O padrão é hoje.
              </p>
              <div className="field" style={{ marginBottom: '0.75rem' }}>
                <label htmlFor="data-recebimento-total">
                  Data do recebimento
                </label>
                <input
                  id="data-recebimento-total"
                  type="date"
                  value={dataRecebimento}
                  max={todayInput()}
                  autoFocus
                  onChange={(e) => {
                    setDataRecebimento(e.target.value)
                    setErroPago(null)
                  }}
                />
              </div>
              {erroPago && <p className="lanc-error">{erroPago}</p>}
              <div className="df-form-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={salvando}
                  onClick={() => {
                    setPagoModo('escolher')
                    setErroPago(null)
                  }}
                >
                  Voltar
                </button>
                <button
                  type="button"
                  className="btn btn-accent"
                  disabled={salvando}
                  onClick={confirmarPagoTotal}
                >
                  {salvando ? (
                    <>
                      <GlaziaSpinner size={16} /> Salvando…
                    </>
                  ) : (
                    'Confirmar venda'
                  )}
                </button>
              </div>
            </>
          ) : (
            <>
              <p>
                Informe o que já entrou e a data. O restante fica com a
                previsão. Recebimento não pode ser em data futura.
              </p>
              <div className="field" style={{ marginBottom: '0.75rem' }}>
                <label htmlFor="valor-pago-parcial">Valor pago (R$)</label>
                <input
                  id="valor-pago-parcial"
                  inputMode="decimal"
                  placeholder="0,00"
                  value={valorPagoInput}
                  autoFocus
                  onChange={(e) => {
                    setValorPagoInput(e.target.value)
                    setErroPago(null)
                  }}
                />
              </div>
              <div className="field" style={{ marginBottom: '0.75rem' }}>
                <label htmlFor="data-recebimento-parcial">
                  Data do recebimento
                </label>
                <input
                  id="data-recebimento-parcial"
                  type="date"
                  value={dataRecebimento}
                  max={todayInput()}
                  onChange={(e) => {
                    setDataRecebimento(e.target.value)
                    setErroPago(null)
                  }}
                />
              </div>
              <div className="field" style={{ marginBottom: '0.75rem' }}>
                <label htmlFor="previsao-saldo-parcial">
                  Previsão do saldo
                </label>
                <input
                  id="previsao-saldo-parcial"
                  type="date"
                  value={previsaoSaldo}
                  onChange={(e) => {
                    setPrevisaoSaldo(e.target.value)
                    setErroPago(null)
                  }}
                />
              </div>
              {(() => {
                const v = parseDecimal(valorPagoInput)
                const teto = Math.round(total * 100) / 100
                const valido = v > 0 && v < teto - 0.001
                if (!valido) return null
                const pendente = Math.round((teto - v) * 100) / 100
                return (
                  <p className="df-confirm-saldo">
                    Ficará pendente {money(pendente)}.
                  </p>
                )
              })()}
              {erroPago && <p className="lanc-error">{erroPago}</p>}
              <div className="df-form-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={salvando}
                  onClick={() => {
                    setPagoModo('escolher')
                    setErroPago(null)
                  }}
                >
                  Voltar
                </button>
                <button
                  type="button"
                  className="btn btn-accent"
                  disabled={salvando}
                  onClick={confirmarPagoParcial}
                >
                  {salvando ? (
                    <>
                      <GlaziaSpinner size={16} /> Salvando…
                    </>
                  ) : (
                    'Confirmar venda'
                  )}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    )}

    {tourDemoSinal !== 'off' && (
      <div className="df-drawer-backdrop" role="presentation">
        <div
          className="df-confirm df-confirm-wide glass tour-demo-dialog"
          data-tour="sinal-demo"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="lanc-sinal-demo-title"
        >
          <p className="tour-demo-kicker">Demonstração</p>
          <h3 id="lanc-sinal-demo-title">Houve algum sinal de pagamento?</h3>
          <p>
            No fechamento do contrato, às vezes entra um sinal e o restante
            fica a receber. O total desta venda é{' '}
            <strong>{money(10000)}</strong>.
          </p>
          {tourDemoSinal === 'escolher' ? (
            <div className="df-confirm-stack">
              <button
                type="button"
                className="btn btn-accent"
                data-tour="sinal-demo-nao"
                tabIndex={-1}
              >
                Não, o valor fica completo
              </button>
              <button type="button" className="btn btn-ghost" tabIndex={-1}>
                Sim, houve sinal
              </button>
            </div>
          ) : (
            <>
              <div className="field df-confirm-field" data-tour="sinal-demo-valor">
                <label htmlFor="valor-sinal-demo">Valor do sinal (R$)</label>
                <input
                  id="valor-sinal-demo"
                  readOnly
                  tabIndex={-1}
                  value="5.000,00"
                />
              </div>
              <p className="df-confirm-saldo">
                Ficará pendente {money(5000)}.
              </p>
            </>
          )}
        </div>
      </div>
    )}
    </>
  )
}

function GerenciarVendas({
  onBack,
  onEdit,
  onDeleted,
  erro,
  setErro,
}: {
  onBack: () => void
  onEdit: (idVenda: string) => void
  onDeleted: (msg: string) => void
  erro: string | null
  setErro: (v: string | null) => void
}) {
  const [busca, setBusca] = useState('')
  const [itens, setItens] = useState<VendaResumo[]>([])
  const [loading, setLoading] = useState(true)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [excluindo, setExcluindo] = useState(false)

  useEffect(() => {
    let alive = true
    const t = window.setTimeout(() => {
      setLoading(true)
      setErro(null)
      listarVendasLancamento(busca)
        .then((res) => {
          if (!alive) return
          setItens(res.itens)
          setErro(null)
        })
        .catch((e) => {
          if (!alive) return
          setErro(e instanceof Error ? e.message : 'Erro ao listar vendas')
        })
        .finally(() => {
          if (alive) setLoading(false)
        })
    }, busca ? 250 : 0)
    return () => {
      alive = false
      window.clearTimeout(t)
    }
  }, [busca, setErro])

  const alvo = itens.find((v) => v.idVenda === confirmId)

  const confirmarExclusao = async () => {
    if (!confirmId) return
    setExcluindo(true)
    setErro(null)
    try {
      const res = await excluirVendaLancamento(confirmId)
      setItens((prev) => prev.filter((v) => v.idVenda !== confirmId))
      setConfirmId(null)
      onDeleted(res.mensagem)
    } catch (cause) {
      setErro(
        cause instanceof Error ? cause.message : 'Falha ao excluir a venda',
      )
    } finally {
      setExcluindo(false)
    }
  }

  return (
    <div className="lanc-form-shell glass fade-up sale">
      <div className="lanc-wizard-top">
        <button type="button" className="btn btn-ghost btn-sm lanc-back" onClick={onBack}>
          <ArrowLeft size={16} /> Voltar
        </button>
        <h2>Gerenciar vendas</h2>
      </div>

      <div className="field lanc-busca">
        <label htmlFor="gerenciar-busca">Pesquisar</label>
        <input
          id="gerenciar-busca"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Cliente, linha, observação…"
        />
      </div>

      {loading ? (
        <p className="lanc-muted">
          <GlaziaSpinner size={16} /> Carregando vendas…
        </p>
      ) : itens.length === 0 ? (
        <EmptyState compact title="Nenhuma venda encontrada" description="Ajuste a pesquisa ou lance uma nova venda." />
      ) : (
        <div className="table-wrap lanc-tabela">
          <table className="data">
            <thead>
              <tr>
                <th className="date">Data</th>
                <th>Cliente / itens</th>
                <th className="num">Valor</th>
                <th className="actions">Ações</th>
              </tr>
            </thead>
            <tbody>
              {itens.map((v) => (
                <tr key={v.idVenda}>
                  <td className="date">
                    {v.dataVenda.split('-').reverse().join('/')}
                  </td>
                  <td>
                    <span className="strong">{v.cliente || 'Venda'}</span>
                    {v.resumo && <span className="cell-sub">{v.resumo}</span>}
                  </td>
                  <td className="num strong">{money(v.valorTotal)}</td>
                  <td className="actions">
                    <div className="btn-group">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => onEdit(v.idVenda)}
                        title="Editar"
                      >
                        <Pencil size={14} /> Editar
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setConfirmId(v.idVenda)}
                        title="Excluir"
                      >
                        <Trash2 size={14} /> Excluir
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {erro && <p className="lanc-error">{erro}</p>}

      {confirmId && alvo && (
        <div className="df-drawer-backdrop" role="presentation">
          <div
            className="df-confirm glass"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="lanc-del-venda-title"
          >
            <h3 id="lanc-del-venda-title">Confirmar exclusão</h3>
            <p>
              Tem certeza que deseja excluir a venda de{' '}
              <strong>
                {alvo.dataVenda.split('-').reverse().join('/')} ·{' '}
                {money(alvo.valorTotal)}
              </strong>
              {alvo.cliente ? ` (${alvo.cliente})` : ''}? Esta ação remove
              itens, custos vinculados e a previsão/recebimento no caixa.
            </p>
            <div className="df-form-actions">
              <button
                type="button"
                className="btn btn-ghost"
                disabled={excluindo}
                onClick={() => setConfirmId(null)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={excluindo}
                aria-busy={excluindo || undefined}
                onClick={() => void confirmarExclusao()}
              >
                {excluindo ? (
                  <>
                    <GlaziaSpinner size={16} /> Excluindo…
                  </>
                ) : (
                  'Sim, excluir venda'
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

