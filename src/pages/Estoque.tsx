import {
  ArrowDownToLine,
  ArrowUpFromLine,
  ClipboardCheck,
  Compass,
  History,
  PackagePlus,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertaCustoReposicao } from '../components/AlertaCustoReposicao'
import { SearchableSelect } from '../components/SearchableSelect'
import { EmptyState } from '../components/ui/EmptyState'
import { GlaziaSpinner } from '../components/ui/GlaziaSpinner'
import { KpiCard } from '../components/ui/KpiCard'
import { PageHeader } from '../components/ui/PageHeader'
import { useToast } from '../components/ui/toast-context'
import { useApp } from '../context/AppContext'
import {
  lancarEstoqueInicial,
  listarCustosCatalogo,
  listarTiposCustoCatalogo,
  obterEstoque,
  obterHistoricoEstoque,
  registrarContagemEstoque,
} from '../services/api'
import { useTour } from '../tour/TourContext'
import type {
  CatalogoCustoItem,
  EstoqueHistoricoLinha,
  EstoqueItem,
  EstoqueResumo,
} from '../types'
import { formatCurrency } from '../utils/format'
import { formatQtd, NOME_METODO, paraNumero } from '../utils/estoque'

function dataBr(iso: string | null | undefined) {
  return iso ? iso.slice(0, 10).split('-').reverse().join('/') : '—'
}

function nomeItem(i: Pick<EstoqueItem, 'descricao' | 'espessura'>) {
  return i.espessura ? `${i.descricao} · ${i.espessura}` : i.descricao
}

/** "Agora não" no estoque inicial: lembrado por empresa neste navegador. */
function chaveDispensa(empresaId: string | undefined) {
  return `glazia:estoque-inicial-dispensado:${empresaId ?? ''}`
}

const TIPO_HISTORICO: Record<
  EstoqueHistoricoLinha['tipo'],
  { rotulo: string; entrada: boolean }
> = {
  COMPRA: { rotulo: 'Compra', entrada: true },
  ESTOQUE_INICIAL: { rotulo: 'Estoque inicial', entrada: true },
  USO_EM_VENDA: { rotulo: 'Usado em venda', entrada: false },
  PERDA: { rotulo: 'Perda na contagem', entrada: false },
}

export function Estoque() {
  const { usuario, podeEditarEstoque, podeOperar } = useApp()
  const { startFlow } = useTour()
  const navigate = useNavigate()
  const toast = useToast()

  const [dados, setDados] = useState<EstoqueResumo | null>(null)
  const [loading, setLoading] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const [historicoDe, setHistoricoDe] = useState<EstoqueItem | null>(null)
  const [contagemDe, setContagemDe] = useState<EstoqueItem | null>(null)
  const [inicialAberto, setInicialAberto] = useState(false)
  const [inicialDispensado, setInicialDispensado] = useState(
    () => localStorage.getItem(chaveDispensa(usuario?.empresaId)) === '1',
  )

  const carregar = useCallback(async () => {
    setLoading(true)
    setErro(null)
    try {
      setDados(await obterEstoque())
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível carregar o estoque')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void carregar()
  }, [carregar])

  const itens = useMemo(() => dados?.itens ?? [], [dados])
  const comSaldo = useMemo(() => itens.filter((i) => i.quantidade > 0), [itens])
  const zerados = useMemo(() => itens.filter((i) => i.quantidade <= 0), [itens])
  const metodo = dados?.metodo ?? 'MEDIO'

  const mostrarInicial =
    podeEditarEstoque && dados != null && !dados.temEstoqueInicial && !inicialDispensado

  const dispensarInicial = () => {
    localStorage.setItem(chaveDispensa(usuario?.empresaId), '1')
    setInicialDispensado(true)
  }

  const lancarCompra = () => navigate('/lancamentos?novo=custo-estoque')

  return (
    <div className="estoque-page">
      <PageHeader
        eyebrow={
          <>
            Material <span className="tag">Novo</span>
          </>
        }
        title="Estoque"
        description="O material que você comprou e ainda não usou: quantas unidades tem e quanto pagou por elas."
        actions={
          <>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => startFlow('estoque')}
            >
              <Compass size={16} /> Tour pelo estoque
            </button>
            {podeOperar && (
              <button type="button" className="btn btn-primary" onClick={lancarCompra}>
                <Plus size={16} /> Lançar compra
              </button>
            )}
          </>
        }
      />

      <AlertaCustoReposicao />

      <section className="kpi-row cols-3 fade-up" data-tour="estoque-resumo">
        <KpiCard
          label="Dinheiro parado em material"
          value={formatCurrency(dados?.valorTotal ?? 0)}
          tone="accent"
          meta="Já saiu do caixa. Vira custo quando for usado numa venda."
        />
        <KpiCard
          label="Materiais com saldo"
          value={String(dados?.itensComSaldo ?? 0)}
          meta={zerados.length ? `${zerados.length} já esgotado(s)` : undefined}
        />
        <KpiCard
          label="Como o custo é calculado"
          value={NOME_METODO[metodo]}
          small
          dataTour="estoque-metodo"
          meta={
            dados?.metodoEscolhido
              ? 'Escolhido pelo Diretor em Configurações da conta'
              : 'Padrão. O Diretor pode escolher em Configurações da conta'
          }
        />
      </section>

      <section className="estoque-como fade-up" aria-label="Como funciona">
        <article className="estoque-como-passo glass" data-tour="estoque-entra">
          <span className="estoque-como-icone entra" aria-hidden="true">
            <ArrowDownToLine size={18} />
          </span>
          <div>
            <h3>1. Entra</h3>
            <p>
              Lance a compra em Custos e marque <strong>“Vai para o estoque”</strong>. O
              dinheiro sai do caixa hoje; o custo fica guardado aqui.
            </p>
          </div>
        </article>
        <article className="estoque-como-passo glass" data-tour="estoque-sai">
          <span className="estoque-como-icone sai" aria-hidden="true">
            <ArrowUpFromLine size={18} />
          </span>
          <div>
            <h3>2. Sai</h3>
            <p>
              Na venda, escolha <strong>“Saiu do estoque”</strong> e quantas unidades usou.
              O Glazia calcula o custo e baixa do estoque. Se faltar, pergunta quanto você
              pagou no que faltou.
            </p>
          </div>
        </article>
        <article className="estoque-como-passo glass" data-tour="estoque-confere">
          <span className="estoque-como-icone confere" aria-hidden="true">
            <ClipboardCheck size={18} />
          </span>
          <div>
            <h3>3. Confere</h3>
            <p>
              Conte o galpão de vez em quando e use <strong>“Contar”</strong>. O que
              faltar vira perda no resultado do mês.
            </p>
          </div>
        </article>
      </section>

      {mostrarInicial && (
        <section className="estoque-inicial glass fade-up" aria-label="Estoque inicial">
          <span className="estoque-como-icone entra" aria-hidden="true">
            <PackagePlus size={18} />
          </span>
          <div>
            <h3>Já tinha material antes de usar o Glazia?</h3>
            <p>
              Informe o que já estava no galpão e quanto pagou por unidade. Ele entra no
              estoque sem sair do caixa (o dinheiro saiu antes) e só vira custo quando for
              usado numa venda. É opcional.
            </p>
          </div>
          <div className="estoque-inicial-acoes">
            <button type="button" className="btn btn-ghost" onClick={dispensarInicial}>
              Agora não
            </button>
            <button
              type="button"
              className="btn btn-accent"
              onClick={() => setInicialAberto(true)}
            >
              Informar estoque inicial
            </button>
          </div>
        </section>
      )}

      {erro && <p className="lanc-error fade-up">{erro}</p>}

      {loading ? (
        <div className="glass loading-inline fade-up">
          <GlaziaSpinner size={18} /> Carregando o estoque…
        </div>
      ) : itens.length === 0 ? (
        <div className="glass fade-up" data-tour="estoque-tabela">
          <EmptyState
            title="Nenhum material no estoque ainda."
            description="Quando você lançar uma compra marcada como “Vai para o estoque”, ela aparece aqui com a quantidade e o valor pagos."
            action={
              podeOperar && (
                <button type="button" className="btn btn-primary" onClick={lancarCompra}>
                  <Plus size={16} /> Lançar a primeira compra
                </button>
              )
            }
          />
        </div>
      ) : (
        <section className="table-wrap glass fade-up" data-tour="estoque-tabela">
          <table className="data">
            <thead>
              <tr>
                <th>Material</th>
                <th className="num">Tenho</th>
                <th className="num">Vale</th>
                <th className="num" title="Pelo método escolhido">
                  Próximo uso custa
                </th>
                <th>Última entrada</th>
                <th aria-label="Ações" />
              </tr>
            </thead>
            <tbody>
              {[...comSaldo, ...zerados].map((item) => (
                <tr key={item.idCustoCatalogo} className={item.quantidade > 0 ? undefined : 'estoque-zerado'}>
                  <td>
                    <strong>{nomeItem(item)}</strong>
                    <span className="estoque-sub">
                      {[item.tipoCusto, item.linha].filter(Boolean).join(' · ')}
                    </span>
                  </td>
                  <td className="num">
                    {item.quantidade > 0 ? formatQtd(item.quantidade, item.unidade) : 'Esgotado'}
                  </td>
                  <td className="num">{formatCurrency(item.valor)}</td>
                  <td className="num">
                    {item.quantidade > 0 ? (
                      <>
                        {formatCurrency(item.precoDaProximaSaida)}
                        <span className="estoque-sub">por {item.unidade.toLowerCase()}</span>
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td>{dataBr(item.ultimaEntrada)}</td>
                  <td>
                    <div className="estoque-acoes">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setHistoricoDe(item)}
                      >
                        <History size={14} /> Histórico
                      </button>
                      {podeEditarEstoque && item.quantidade > 0 && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setContagemDe(item)}
                        >
                          <ClipboardCheck size={14} /> Contar
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {podeEditarEstoque && dados?.temEstoqueInicial === false && inicialDispensado && (
        <p className="estoque-rodape">
          Já tinha material antes do Glazia?{' '}
          <button type="button" className="btn-link" onClick={() => setInicialAberto(true)}>
            Informar estoque inicial
          </button>
        </p>
      )}

      {historicoDe && (
        <HistoricoDrawer item={historicoDe} onClose={() => setHistoricoDe(null)} />
      )}

      {contagemDe && (
        <ContagemDialog
          item={contagemDe}
          onClose={() => setContagemDe(null)}
          onConcluido={(mensagem, tom) => {
            setContagemDe(null)
            if (tom === 'warn') toast.show({ title: mensagem, tone: 'warn' })
            else toast.success(mensagem)
            void carregar()
          }}
        />
      )}

      {inicialAberto && (
        <EstoqueInicialDialog
          onClose={() => setInicialAberto(false)}
          onConcluido={(mensagem) => {
            setInicialAberto(false)
            toast.success(mensagem)
            void carregar()
          }}
        />
      )}
    </div>
  )
}

function HistoricoDrawer({ item, onClose }: { item: EstoqueItem; onClose: () => void }) {
  const [linhas, setLinhas] = useState<EstoqueHistoricoLinha[] | null>(null)
  const [erro, setErro] = useState<string | null>(null)

  useEffect(() => {
    let ativo = true
    obterHistoricoEstoque(item.idCustoCatalogo)
      .then((r) => ativo && setLinhas(r.historico))
      .catch((e) => ativo && setErro(e instanceof Error ? e.message : 'Erro ao carregar'))
    return () => {
      ativo = false
    }
  }, [item.idCustoCatalogo])

  return (
    <div className="overlay-backdrop" role="presentation" onClick={onClose}>
      <aside
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-label={`Histórico de ${item.descricao}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dialog-head">
          <div>
            <h3>{nomeItem(item)}</h3>
            <p>
              Tenho {formatQtd(item.quantidade, item.unidade)} · vale {formatCurrency(item.valor)}
            </p>
          </div>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Fechar">
            <X size={18} />
          </button>
        </div>
        <div className="dialog-body">
          {erro && <p className="lanc-error">{erro}</p>}
          {!linhas && !erro && (
            <div className="loading-inline">
              <GlaziaSpinner size={16} /> Carregando…
            </div>
          )}
          {linhas && (
            <ul className="estoque-historico">
              {linhas.map((l) => {
                const t = TIPO_HISTORICO[l.tipo]
                return (
                  <li key={l.id} className={t.entrada ? 'entrada' : 'saida'}>
                    <div className="estoque-historico-topo">
                      <strong>{t.rotulo}</strong>
                      <span>{dataBr(l.data)}</span>
                    </div>
                    <div className="estoque-historico-valor">
                      <span>
                        {t.entrada ? '+' : '−'} {formatQtd(l.quantidade, item.unidade)}
                      </span>
                      <strong>{formatCurrency(l.valor)}</strong>
                    </div>
                    <p className="estoque-sub">
                      {formatCurrency(l.precoUnitario)} por {item.unidade.toLowerCase()}
                      {l.cliente ? ` · venda de ${l.cliente}` : ''}
                      {l.metodo ? ` · ${NOME_METODO[l.metodo]}` : ''}
                      {t.entrada && l.saldoQuantidade != null
                        ? ` · restam ${formatQtd(l.saldoQuantidade, item.unidade)} desta entrada`
                        : ''}
                    </p>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </aside>
    </div>
  )
}

function ContagemDialog({
  item,
  onClose,
  onConcluido,
}: {
  item: EstoqueItem
  onClose: () => void
  onConcluido: (mensagem: string, tom: 'pos' | 'warn') => void
}) {
  const [contado, setContado] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const valor = contado.trim() === '' ? null : paraNumero(contado)
  const valido = valor != null && Number.isFinite(valor) && valor >= 0
  const diferenca = valido ? Math.round((item.quantidade - valor) * 10000) / 10000 : 0
  const perdaEstimada = diferenca > 0 ? diferenca * item.precoDaProximaSaida : 0

  const salvar = async (e: FormEvent) => {
    e.preventDefault()
    if (!valido) return
    setSalvando(true)
    setErro(null)
    try {
      const r = await registrarContagemEstoque(item.idCustoCatalogo, valor)
      onConcluido(r.mensagem, r.situacao === 'SOBRA' ? 'warn' : 'pos')
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível registrar a contagem')
      setSalvando(false)
    }
  }

  return (
    <div className="overlay-backdrop" role="presentation" onClick={onClose}>
      <form
        className="dialog sm"
        role="dialog"
        aria-modal="true"
        aria-label="Contar o galpão"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => void salvar(e)}
      >
        <div className="dialog-head">
          <div>
            <h3>Quanto tem no galpão?</h3>
            <p>{nomeItem(item)}</p>
          </div>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Fechar">
            <X size={18} />
          </button>
        </div>
        <div className="dialog-body estoque-form">
          <p>
            Pelo sistema você tem <strong>{formatQtd(item.quantidade, item.unidade)}</strong>. Conte o
            que existe de verdade e informe abaixo.
          </p>
          <label className="field">
            <span>Quantidade contada ({item.unidade.toLowerCase()})</span>
            <input
              inputMode="decimal"
              autoFocus
              value={contado}
              onChange={(e) => setContado(e.target.value)}
              placeholder="Ex.: 10"
            />
          </label>
          {valido && diferenca > 0 && (
            <p className="notice" data-tone="warn">
              Faltam {formatQtd(diferenca, item.unidade)}. Cerca de{' '}
              <strong>{formatCurrency(perdaEstimada)}</strong> saem do estoque como perda e
              entram no resultado deste mês. O caixa não muda.
            </p>
          )}
          {valido && diferenca < 0 && (
            <p className="notice">
              O galpão tem {formatQtd(-diferenca, item.unidade)} a mais que o sistema. Isso
              costuma ser uma compra que não foi lançada: lance-a em Lançamentos → Custos.
              Nada será alterado aqui.
            </p>
          )}
          {valido && diferenca === 0 && (
            <p className="notice" data-tone="pos">
              Confere com o sistema.
            </p>
          )}
          {erro && <p className="lanc-error">{erro}</p>}
        </div>
        <div className="dialog-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primary" disabled={!valido || salvando}>
            {salvando ? 'Registrando…' : 'Registrar contagem'}
          </button>
        </div>
      </form>
    </div>
  )
}

type LinhaInicial = {
  chave: number
  tipoCusto: string
  idCustoCatalogo: string
  quantidade: string
  valorUnitario: string
}

let proximaChave = 1
const linhaVazia = (): LinhaInicial => ({
  chave: proximaChave++,
  tipoCusto: '',
  idCustoCatalogo: '',
  quantidade: '',
  valorUnitario: '',
})

function EstoqueInicialDialog({
  onClose,
  onConcluido,
}: {
  onClose: () => void
  onConcluido: (mensagem: string) => void
}) {
  const [tipos, setTipos] = useState<string[]>([])
  const [itensPorTipo, setItensPorTipo] = useState<Record<string, CatalogoCustoItem[]>>({})
  const [linhas, setLinhas] = useState<LinhaInicial[]>(() => [linhaVazia()])
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  useEffect(() => {
    listarTiposCustoCatalogo()
      .then((r) => setTipos(r.itens.filter((t) => t.estocavel).map((t) => t.tipoCusto)))
      .catch(() => setTipos([]))
  }, [])

  const carregarTipo = (tipo: string) => {
    if (!tipo || itensPorTipo[tipo]) return
    listarCustosCatalogo({ tipoCusto: tipo })
      .then((r) => setItensPorTipo((m) => ({ ...m, [tipo]: r.itens })))
      .catch(() => undefined)
  }

  const alterar = (chave: number, patch: Partial<LinhaInicial>) =>
    setLinhas((ls) => ls.map((l) => (l.chave === chave ? { ...l, ...patch } : l)))

  const preenchidas = linhas.filter(
    (l) => l.idCustoCatalogo && paraNumero(l.quantidade) > 0 && paraNumero(l.valorUnitario) >= 0,
  )
  const total = preenchidas.reduce(
    (s, l) => s + paraNumero(l.quantidade) * paraNumero(l.valorUnitario),
    0,
  )

  const salvar = async (e: FormEvent) => {
    e.preventDefault()
    if (!preenchidas.length) return
    setSalvando(true)
    setErro(null)
    try {
      const r = await lancarEstoqueInicial(
        preenchidas.map((l) => ({
          idCustoCatalogo: Number(l.idCustoCatalogo),
          quantidade: paraNumero(l.quantidade),
          valorUnitario: paraNumero(l.valorUnitario),
        })),
      )
      onConcluido(r.mensagem)
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível lançar o estoque inicial')
      setSalvando(false)
    }
  }

  return (
    <div className="overlay-backdrop" role="presentation" onClick={onClose}>
      <form
        className="dialog lg"
        role="dialog"
        aria-modal="true"
        aria-label="Estoque inicial"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => void salvar(e)}
      >
        <div className="dialog-head">
          <div>
            <h3>Estoque inicial</h3>
            <p>
              O material que já estava no galpão antes do Glazia. Não sai do caixa e não entra
              no resultado agora: vira custo quando for usado numa venda.
            </p>
          </div>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Fechar">
            <X size={18} />
          </button>
        </div>
        <div className="dialog-body estoque-form">
          {linhas.map((l) => {
            const opcoes = (itensPorTipo[l.tipoCusto] ?? []).map((i) => ({
              value: String(i.idCusto),
              label: i.rotulo || i.descricao,
            }))
            const unidade =
              itensPorTipo[l.tipoCusto]?.find((i) => String(i.idCusto) === l.idCustoCatalogo)
                ?.unidadeCusto ?? 'UN'
            return (
              <div key={l.chave} className="estoque-inicial-linha">
                <label className="field">
                  <span>Tipo</span>
                  <select
                    value={l.tipoCusto}
                    onChange={(e) => {
                      alterar(l.chave, { tipoCusto: e.target.value, idCustoCatalogo: '' })
                      carregarTipo(e.target.value)
                    }}
                  >
                    <option value="">Selecione…</option>
                    {tipos.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field estoque-inicial-item">
                  <span>Material</span>
                  <SearchableSelect
                    value={l.idCustoCatalogo}
                    options={opcoes}
                    disabled={!l.tipoCusto}
                    placeholder={l.tipoCusto ? 'Busque o material…' : 'Escolha o tipo antes'}
                    onChange={(v) => alterar(l.chave, { idCustoCatalogo: v })}
                  />
                </label>
                <label className="field">
                  <span>Quantidade ({unidade.toLowerCase()})</span>
                  <input
                    inputMode="decimal"
                    value={l.quantidade}
                    onChange={(e) => alterar(l.chave, { quantidade: e.target.value })}
                    placeholder="12"
                  />
                </label>
                <label className="field">
                  <span>Pagou por unidade (R$)</span>
                  <input
                    inputMode="decimal"
                    value={l.valorUnitario}
                    onChange={(e) => alterar(l.chave, { valorUnitario: e.target.value })}
                    placeholder="1.666,67"
                  />
                </label>
                <button
                  type="button"
                  className="btn-icon sm quiet"
                  aria-label="Remover linha"
                  disabled={linhas.length === 1}
                  onClick={() => setLinhas((ls) => ls.filter((x) => x.chave !== l.chave))}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            )
          })}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setLinhas((ls) => [...ls, linhaVazia()])}
          >
            <Plus size={14} /> Outro material
          </button>
          <p className="estoque-sub">
            Não lembra o preço exato? Use o da última compra. O importante é a quantidade
            estar certa.
          </p>
          {erro && <p className="lanc-error">{erro}</p>}
        </div>
        <div className="dialog-foot">
          <span className="estoque-total">
            {preenchidas.length} material(is) · {formatCurrency(total)}
          </span>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={!preenchidas.length || salvando}
          >
            {salvando ? 'Lançando…' : 'Lançar estoque inicial'}
          </button>
        </div>
      </form>
    </div>
  )
}
