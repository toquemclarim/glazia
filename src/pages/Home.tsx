import {
  ArrowRight,
  BarChart3,
  Boxes,
  CalendarClock,
  Check,
  ChevronRight,
  History,
  Lock,
  PlusCircle,
  Receipt,
  ScanSearch,
  UserPlus,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ClienteFormModal } from '../components/ClienteFormModal'
import { EmptyState } from '../components/ui/EmptyState'
import { KpiCard } from '../components/ui/KpiCard'
import { PageHeader } from '../components/ui/PageHeader'
import { Skeleton } from '../components/ui/Skeleton'
import { StatusBadge } from '../components/ui/StatusBadge'
import { useApp } from '../context/AppContext'
import { mesAnterior, variacaoPercentual } from '../lib/comparativo'
import { useTour } from '../tour/TourContext'
import {
  listarClientes,
  listarDespesasFixas,
  listarProximosVencimentos,
  listarVendasLancamento,
  obterResultado,
} from '../services/api'
import type { Cargo, ProximoVencimento, ResultadoMensal } from '../types'
import {
  mesAtualComercial,
  normalizarDiaInicio,
  rotuloPeriodo,
} from '../utils/periodo'

const CARGO_LABEL: Record<Cargo, string> = {
  ADM: 'Operação · ADM',
  DIRETOR: 'Diretoria',
  SOCIO: 'Sócio',
  VENDAS: 'Vendas',
  PLATFORM: 'Platform Ops',
}

function saudacaoPorHora(hora: number) {
  if (hora < 12) return 'Bom dia'
  if (hora < 18) return 'Boa tarde'
  return 'Boa noite'
}

function formatCurrency(value: number) {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

function formatDia(iso: string) {
  return iso.split('-').reverse().join('/')
}

const dataLonga = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'long',
  day: '2-digit',
  month: 'long',
})

const dataCurta = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})

const percentual = new Intl.NumberFormat('pt-BR', {
  style: 'percent',
  maximumFractionDigits: 1,
})

export function Home() {
  const {
    usuario,
    podeOperar,
    podeAnalisar,
    podeGestaoFinanceira,
    podeEstoque,
    podeVerCaixa,
    navigateWithLoading,
  } = useApp()
  const { startFlow, maybeAutoStartWelcome, maybeAutoStartSinalTour } = useTour()
  const navigate = useNavigate()
  const [agora, setAgora] = useState(() => new Date())
  const [modalCliente, setModalCliente] = useState(false)
  const [vencimentos, setVencimentos] = useState<ProximoVencimento[]>([])
  const [totalVenc, setTotalVenc] = useState(0)
  const [loadingVenc, setLoadingVenc] = useState(false)
  const [resumo, setResumo] = useState<{
    atual: ResultadoMensal
    anterior: ResultadoMensal | null
  } | null>(null)
  const [loadingResumo, setLoadingResumo] = useState(false)
  const [onboarding, setOnboarding] = useState<{
    clientes: boolean
    despesas: boolean
    vendas: boolean
  } | null>(null)
  const [onboardingDismissed, setOnboardingDismissed] = useState(() => {
    if (!usuario?.empresaId) return false
    return (
      localStorage.getItem(`glazia-onboarding-dismissed-${usuario.empresaId}`) ===
      '1'
    )
  })

  const diaInicio = normalizarDiaInicio(usuario?.diaInicioPeriodo)
  const mesCorrente = mesAtualComercial(diaInicio)

  useEffect(() => {
    const id = setInterval(() => setAgora(new Date()), 30_000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    maybeAutoStartWelcome()
    maybeAutoStartSinalTour()
  }, [maybeAutoStartWelcome, maybeAutoStartSinalTour])

  const carregarVencimentos = useCallback(async () => {
    if (!podeGestaoFinanceira) return
    setLoadingVenc(true)
    try {
      const res = await listarProximosVencimentos(5)
      setVencimentos(res.itens)
      setTotalVenc(res.total)
    } catch {
      setVencimentos([])
      setTotalVenc(0)
    } finally {
      setLoadingVenc(false)
    }
  }, [podeGestaoFinanceira])

  useEffect(() => {
    void carregarVencimentos()
  }, [carregarVencimentos])

  // Indicadores do mês corrente com o anterior como base de comparação.
  useEffect(() => {
    if (!podeAnalisar) {
      setResumo(null)
      return
    }
    let active = true
    setLoadingResumo(true)
    Promise.all([
      obterResultado(mesCorrente),
      obterResultado(mesAnterior(mesCorrente)).catch(() => null),
    ])
      .then(([atual, anterior]) => {
        if (active) setResumo({ atual, anterior })
      })
      .catch(() => {
        if (active) setResumo(null)
      })
      .finally(() => {
        if (active) setLoadingResumo(false)
      })
    return () => {
      active = false
    }
  }, [podeAnalisar, mesCorrente])

  useEffect(() => {
    if (!usuario?.empresaId) return
    setOnboardingDismissed(
      localStorage.getItem(
        `glazia-onboarding-dismissed-${usuario.empresaId}`,
      ) === '1',
    )
  }, [usuario?.empresaId])

  useEffect(() => {
    let active = true
    async function loadOnboarding() {
      if (!podeOperar && !podeGestaoFinanceira) {
        if (active) setOnboarding(null)
        return
      }
      try {
        const [cli, desp, vendas] = await Promise.all([
          podeOperar
            ? listarClientes(undefined, { status: 'todos' })
            : Promise.resolve({ itens: [] as unknown[] }),
          podeGestaoFinanceira
            ? listarDespesasFixas()
            : Promise.resolve({ itens: [] as unknown[] }),
          podeOperar
            ? listarVendasLancamento()
            : Promise.resolve({ itens: [] as unknown[] }),
        ])
        if (!active) return
        setOnboarding({
          clientes: (cli.itens?.length ?? 0) > 0,
          despesas: (desp.itens?.length ?? 0) > 0,
          vendas: (vendas.itens?.length ?? 0) > 0,
        })
      } catch {
        if (active) setOnboarding(null)
      }
    }
    void loadOnboarding()
    return () => {
      active = false
    }
  }, [podeOperar, podeGestaoFinanceira])

  const primeiroNome = useMemo(() => {
    const base = usuario?.nomeCompleto || usuario?.nome || ''
    return base.trim().split(/\s+/)[0] || 'por aqui'
  }, [usuario])

  const atalhos = useMemo(
    () => [
      {
        path: '/lancamentos',
        titulo: 'Lançamentos',
        descricao: 'Registre vendas, itens, custos e retrabalhos do dia.',
        icon: PlusCircle,
        liberado: podeOperar,
      },
      {
        path: '/analise',
        titulo: 'Análise financeira',
        descricao: 'Resultado do mês, rentabilidade por item e por linha.',
        icon: BarChart3,
        liberado: podeAnalisar,
      },
      {
        path: '/analise-vendas',
        titulo: 'Análise de vendas',
        descricao: 'Pesquise ou escolha o dia e leia a margem de cada item.',
        icon: ScanSearch,
        liberado: podeAnalisar,
        novidade: true,
      },
      {
        path: '/caixa/linha-do-tempo',
        titulo: 'Linha do tempo do caixa',
        descricao: 'Veja dia a dia por que o caixa subiu ou desceu, com cada valor e observação.',
        icon: History,
        liberado: podeVerCaixa,
        novidade: true,
      },
      {
        path: '/despesas',
        titulo: 'Despesas fixas',
        descricao: 'Custos recorrentes, vigências e contas a vencer.',
        icon: Receipt,
        liberado: podeGestaoFinanceira,
      },
      {
        path: '/estoque',
        titulo: 'Estoque',
        descricao: 'Quanto material você tem, quanto ele custou e o que cada venda usou.',
        icon: Boxes,
        liberado: podeEstoque,
        novidade: true,
      },
    ],
    [podeOperar, podeAnalisar, podeGestaoFinanceira, podeEstoque, podeVerCaixa],
  )

  const abrir = (path: string, liberado: boolean) => {
    if (!liberado) return
    navigateWithLoading(() => navigate(path))
  }

  const ultimoLogin = usuario?.ultimoLogin
    ? dataCurta.format(new Date(usuario.ultimoLogin))
    : null

  const passos = onboarding
    ? [
        {
          ok: onboarding.clientes,
          title: 'Cadastrar um cliente',
          body: 'Pode ser só o nome — matrícula sai automática.',
          action: () => setModalCliente(true),
          label: 'Novo cliente',
          show: podeOperar,
        },
        {
          ok: onboarding.despesas,
          title: 'Conferir despesas fixas',
          body: 'Se o Ops criou o seed, ajuste valores reais e marque Pago.',
          action: () => abrir('/despesas', podeGestaoFinanceira),
          label: 'Abrir despesas',
          show: podeGestaoFinanceira,
        },
        {
          ok: onboarding.vendas,
          title: 'Lançar a primeira venda',
          body: 'Escolha cliente, itens do catálogo e previsão de recebimento.',
          action: () => abrir('/lancamentos', podeOperar),
          label: 'Lançamentos',
          show: podeOperar,
        },
        {
          ok: false,
          title: 'Marcar Recebido e ver DRE vs caixa',
          body: 'Na Análise, o Recebido muda o caixa — o DRE usa a competência da venda.',
          action: () => {
            if (podeAnalisar) startFlow('primeiro-ciclo')
            else abrir('/analise', podeAnalisar)
          },
          label: podeAnalisar ? 'Iniciar tour' : 'Análise',
          show: podeAnalisar || podeGestaoFinanceira,
        },
      ].filter((s) => s.show)
    : []

  const mostrarOnboarding =
    onboarding &&
    !onboardingDismissed &&
    (!onboarding.clientes || !onboarding.despesas || !onboarding.vendas)
  const concluidos = passos.filter((p) => p.ok).length

  const atual = resumo?.atual
  const anterior = resumo?.anterior

  return (
    <div className="home">
      <PageHeader
        dataTour="home-hero"
        eyebrow={`${saudacaoPorHora(agora.getHours())} · ${dataLonga.format(agora)}`}
        title={
          <>
            Olá, <span className="home-name">{primeiroNome}</span>
          </>
        }
        description={
          <span className="home-meta">
            {usuario?.cargo && <span>{CARGO_LABEL[usuario.cargo]}</span>}
            {usuario?.empresaId && <span>Empresa {usuario.empresaId}</span>}
            {ultimoLogin && <span>Último acesso {ultimoLogin}</span>}
          </span>
        }
        actions={
          <>
            {podeOperar && (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setModalCliente(true)}
              >
                <UserPlus size={15} /> Novo cliente
              </button>
            )}
            {podeOperar && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => abrir('/lancamentos', true)}
              >
                <PlusCircle size={15} /> Lançar venda
              </button>
            )}
          </>
        }
      />

      {podeAnalisar && (
        <section className="home-kpis fade-up" aria-label="Indicadores do mês">
          <p className="section-title">
            {rotuloPeriodo(mesCorrente, diaInicio)} · mês corrente
          </p>
          <div className="kpi-row cols-3">
            {loadingResumo && !atual ? (
              [0, 1, 2].map((i) => (
                <div className="glass kpi" key={i}>
                  <Skeleton width="45%" />
                  <Skeleton variant="value" />
                  <Skeleton width="60%" />
                </div>
              ))
            ) : atual ? (
              <>
                <KpiCard
                  label="Resultado operacional"
                  value={formatCurrency(atual.lucroOperacional)}
                  tone={atual.lucroOperacional >= 0 ? 'pos' : 'neg'}
                  tonedValue
                  delta={variacaoPercentual(
                    atual.lucroOperacional,
                    anterior?.lucroOperacional,
                  )}
                />
                <KpiCard
                  label="Faturamento"
                  value={formatCurrency(atual.faturamento)}
                  tone="accent"
                  delta={variacaoPercentual(
                    atual.faturamento,
                    anterior?.faturamento,
                  )}
                />
                <KpiCard
                  label="Margem de contribuição"
                  value={percentual.format(atual.margemPercentual ?? 0)}
                  meta={formatCurrency(atual.margemContribuicao)}
                />
              </>
            ) : null}
          </div>
        </section>
      )}

      <div className="home-grid">
        <div className="home-main">
          {mostrarOnboarding && (
            <section
              className="glass home-onboard fade-up"
              data-tour="home-onboard"
            >
              <header className="panel-head">
                <div>
                  <h3>Coloque a empresa em operação</h3>
                  <p>
                    Siga esta ordem para ver DRE e caixa funcionando de verdade ·{' '}
                    {concluidos} de {passos.length} concluídos
                  </p>
                </div>
                <button
                  type="button"
                  className="btn-icon sm quiet"
                  aria-label="Dispensar checklist"
                  onClick={() => {
                    if (usuario?.empresaId) {
                      localStorage.setItem(
                        `glazia-onboarding-dismissed-${usuario.empresaId}`,
                        '1',
                      )
                    }
                    setOnboardingDismissed(true)
                  }}
                >
                  <X size={16} />
                </button>
              </header>
              <div
                className="home-progress"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={passos.length}
                aria-valuenow={concluidos}
              >
                <span
                  style={{
                    transform: `scaleX(${passos.length ? concluidos / passos.length : 0})`,
                  }}
                />
              </div>
              <ol className="home-steps">
                {passos.map((step, index) => (
                  <li key={step.title} className={step.ok ? 'done' : undefined}>
                    <span className="home-step-index" aria-hidden="true">
                      {step.ok ? <Check size={13} strokeWidth={2.5} /> : index + 1}
                    </span>
                    <div className="home-step-text">
                      <strong>{step.title}</strong>
                      <p>{step.body}</p>
                    </div>
                    {!step.ok && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={step.action}
                      >
                        {step.label}
                        <ArrowRight size={13} />
                      </button>
                    )}
                  </li>
                ))}
              </ol>
            </section>
          )}

          {podeGestaoFinanceira && (
            <section className="glass home-vencimentos fade-up">
              <header className="panel-head">
                <div>
                  <h3>
                    <CalendarClock size={15} /> Contas a pagar
                  </h3>
                  <p>
                    Vencidas em aberto e parcelas dos próximos 5 dias. Marque
                    como pago em Despesas fixas para sumir daqui.
                  </p>
                </div>
                {totalVenc > 0 && (
                  <div className="home-venc-total">
                    <span>Total</span>
                    <strong>{formatCurrency(totalVenc)}</strong>
                  </div>
                )}
              </header>

              {loadingVenc ? (
                <div className="home-venc-loading" aria-label="Carregando vencimentos…">
                  <Skeleton variant="row" count={3} />
                </div>
              ) : vencimentos.length === 0 ? (
                <EmptyState
                  compact
                  title="Nada a pagar nos próximos 5 dias"
                  description="Nenhuma conta vencida ou a vencer nos próximos 5 dias."
                />
              ) : (
                <div className="table-wrap">
                  <table className="data compact">
                    <thead>
                      <tr>
                        <th>Descrição</th>
                        <th className="date">Vencimento</th>
                        <th>Status</th>
                        <th className="num">Valor</th>
                      </tr>
                    </thead>
                    <tbody>
                      {vencimentos.map((item) => (
                        <tr key={item.idTransacao}>
                          <td className="strong">{item.descricao}</td>
                          <td className="date">{formatDia(item.dataVencimento)}</td>
                          <td>
                            <StatusBadge tone={item.vencida ? 'neg' : 'warn'}>
                              {item.vencida ? 'Vencida' : 'A vencer'}
                            </StatusBadge>
                          </td>
                          <td className="num">{formatCurrency(item.valor)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <footer className="home-panel-foot">
                <button
                  type="button"
                  className="btn btn-link"
                  onClick={() => abrir('/despesas', true)}
                >
                  Gerenciar pagamentos
                  <ArrowRight size={14} />
                </button>
              </footer>
            </section>
          )}
        </div>

        <aside className="home-side">
          <section className="glass home-modules fade-up fade-up-delay-1">
            <header className="panel-head">
              <h3>Atalhos rápidos</h3>
            </header>
            <ul className="home-module-list">
              {podeOperar && (
                <li>
                  <button
                    type="button"
                    className="home-module"
                    onClick={() => setModalCliente(true)}
                  >
                    <span className="home-module-icon">
                      <UserPlus size={16} />
                    </span>
                    <span className="home-module-text">
                      <strong>Novo cliente</strong>
                      <span>
                        Cadastre PF ou PJ com matrícula automática de 8 dígitos.
                      </span>
                    </span>
                    <ChevronRight size={16} className="home-module-go" />
                  </button>
                </li>
              )}
              {atalhos.map(
                ({ path, titulo, descricao, icon: Icon, liberado, novidade }) => (
                  <li key={path}>
                    <button
                      type="button"
                      className={`home-module${liberado ? '' : ' locked'}`}
                      onClick={() => abrir(path, liberado)}
                      disabled={!liberado}
                      aria-disabled={!liberado}
                    >
                      <span className="home-module-icon">
                        <Icon size={16} />
                      </span>
                      <span className="home-module-text">
                        <strong>
                          {titulo}
                          {novidade && <span className="tag">Novo</span>}
                        </strong>
                        <span>
                          {liberado
                            ? descricao
                            : path === '/analise' || path === '/analise-vendas'
                              ? 'Disponível para Diretor e Sócio.'
                              : path === '/despesas'
                                ? 'Disponível para Diretor.'
                                : 'Disponível para ADM e Diretor.'}
                        </span>
                      </span>
                      {liberado ? (
                        <ChevronRight size={16} className="home-module-go" />
                      ) : (
                        <Lock size={14} className="home-module-go" />
                      )}
                    </button>
                  </li>
                ),
              )}
            </ul>
          </section>
        </aside>
      </div>

      <ClienteFormModal
        open={modalCliente}
        onClose={() => setModalCliente(false)}
        onSaved={() => undefined}
      />
    </div>
  )
}
