import {
  ArrowLeft,
  ArrowRight,
  CalendarRange,
  Check,
  LogOut,
  Mail,
  Minus,
  Plus,
  Sparkles,
  Users,
  Wallet,
} from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { BrandLogo } from '../components/BrandLogo'
import { CorteMesField } from '../components/CorteMesField'
import { useApp } from '../context/AppContext'
import { entitlementsFor, WHATSAPP_UPGRADE_URL } from '../lib/plan'
import {
  concluirOnboarding,
  convidarUsuarioEquipe,
  salvarOnboarding,
} from '../services/api'
import { capitalize, formatCurrency, formatMonthLabel } from '../utils/format'
import {
  dataPorExtenso,
  diaDaEscolha,
  escolhaDoDia,
  formatDiaCurto,
  hojeLocalIso,
  opcoesInicioAnalise,
  periodoDoMes,
  rotuloPeriodo,
  type CorteEscolha,
  type OpcaoInicio,
} from '../utils/periodo'
import { mensagemErro } from '../utils/erro'
import {
  marcarOnboardingConcluido,
  ROTA_APOS_ONBOARDING,
} from '../utils/onboarding'
import { markWelcomeSeen } from '../utils/welcome'
import { GlaziaMark } from '../components/brand/GlaziaMark'
import { GlaziaSpinner } from '../components/ui/GlaziaSpinner'

type CargoConvite = 'ADM' | 'SOCIO' | 'VENDAS'

const CARGOS: { value: CargoConvite; label: string; hint: string }[] = [
  { value: 'ADM', label: 'ADM', hint: 'Lança vendas, custos e clientes' },
  {
    value: 'VENDAS',
    label: 'Vendas',
    hint: 'Lança vendas e cadastra clientes',
  },
  { value: 'SOCIO', label: 'Sócio', hint: 'Acompanha vendas, caixa e análise' },
]

type Convite = {
  nome: string
  email: string
  cargo: CargoConvite
  status: 'rascunho' | 'enviando' | 'enviado' | 'erro'
  erro?: string
}

const novoConvite = (): Convite => ({
  nome: '',
  email: '',
  cargo: 'ADM',
  status: 'rascunho',
})

const PASSOS = 4
const MAX_PESSOAS = 20

function lerValor(texto: string): number | null {
  const limpo = texto.trim().replace(/\s/g, '').replace(/^R\$/i, '')
  if (!limpo) return null
  const normalizado = limpo.includes(',')
    ? limpo.replace(/\./g, '').replace(',', '.')
    : limpo
  const valor = Number(normalizado)
  if (!Number.isFinite(valor)) return null
  return Math.round(valor * 100) / 100
}

function nomeMes(mes: string): string {
  return capitalize(formatMonthLabel(mes).split(' ')[0] ?? mes)
}

/** Plano mínimo para N pessoas usarem o Glazia depois do teste. */
function planoParaPessoas(n: number): 'Basic' | 'Standard' | 'Pro' {
  if (n <= 1) return 'Basic'
  if (n === 2) return 'Standard'
  return 'Pro'
}

export function Onboarding() {
  const { usuario, atualizarUsuario, recarregarUsuario, logout } = useApp()
  const navigate = useNavigate()
  const empresa = usuario?.empresaNome?.trim() || 'sua empresa'
  const primeiroNome = usuario?.nome?.trim().split(/\s+/)[0] ?? ''
  const hoje = useMemo(() => hojeLocalIso(), [])

  const jaRespondeu =
    Boolean(usuario?.analiseInicio) && usuario?.saldoCaixaInicial != null
  const [passo, setPasso] = useState(jaRespondeu ? 4 : 0)

  const inicial = escolhaDoDia(usuario?.diaInicioPeriodo ?? 1)
  const [corte, setCorte] = useState<CorteEscolha | ''>(inicial.escolha)
  const [outroDia, setOutroDia] = useState(inicial.outro)
  const dia = diaDaEscolha(corte, outroDia)

  const opcoes = useMemo(
    () => (dia ? opcoesInicioAnalise(dia, hoje) : []),
    [dia, hoje],
  )
  const [inicioChave, setInicioChave] = useState<string | null>(null)
  const inicio: OpcaoInicio | null =
    opcoes.find((o) => o.chave === inicioChave) ?? null

  const [capitalTexto, setCapitalTexto] = useState(
    usuario?.saldoCaixaInicial != null
      ? String(usuario.saldoCaixaInicial).replace('.', ',')
      : '',
  )
  const capital = lerValor(capitalTexto)

  const plano = entitlementsFor(usuario?.plano)
  const [pessoas, setPessoas] = useState(1)
  const [convites, setConvites] = useState<Convite[]>([])
  const limite = plano.plano === 'TRIAL' ? null : plano.maxUsuarios
  const linhasPermitidas =
    limite == null ? pessoas - 1 : Math.max(0, Math.min(pessoas, limite) - 1)

  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)

  function mudarPessoas(n: number) {
    const total = Math.min(Math.max(n, 1), MAX_PESSOAS)
    setPessoas(total)
    setConvites((atual) => {
      const linhas = total - 1
      if (atual.length >= linhas) {
        // Convite já enviado não some da tela.
        return atual.filter((c, i) => i < linhas || c.status === 'enviado')
      }
      return [
        ...atual,
        ...Array.from({ length: linhas - atual.length }, novoConvite),
      ]
    })
  }

  function editarConvite(i: number, campo: Partial<Convite>) {
    setConvites((atual) =>
      atual.map((c, j) =>
        j === i ? { ...c, ...campo, status: 'rascunho', erro: undefined } : c,
      ),
    )
  }

  function avancar() {
    setErro(null)
    if (passo === 1 && !dia) {
      setErro('Escolha como o mês da empresa fecha')
      return
    }
    if (passo === 2 && !inicio) {
      setErro('Escolha a partir de quando registrar')
      return
    }
    setPasso((p) => p + 1)
  }

  async function salvarConfiguracao() {
    if (!dia || !inicio) return
    if (capital == null) {
      setErro('Informe o capital, mesmo que seja zero')
      return
    }
    setSalvando(true)
    setErro(null)
    try {
      const salvo = await salvarOnboarding({
        diaInicioPeriodo: dia,
        inicioTipo: inicio.tipo,
        ...(inicio.tipo === 'periodo' ? { inicioMes: inicio.mes } : {}),
        saldoCaixaInicial: capital,
      })
      atualizarUsuario({
        diaInicioPeriodo: salvo.diaInicioPeriodo,
        analiseInicio: salvo.analiseInicio,
        saldoCaixaInicial: salvo.saldoCaixaInicial,
      })
      setPasso(4)
    } catch (falha) {
      setErro(mensagemErro(falha, 'Não foi possível guardar. Tente de novo.'))
    } finally {
      setSalvando(false)
    }
  }

  async function enviarConvites() {
    setErro(null)
    const pendentes = convites
      .map((c, i) => ({ c, i }))
      .filter(({ c, i }) => i < linhasPermitidas && c.status !== 'enviado')
    const invalido = pendentes.find(
      ({ c }) =>
        c.nome.trim().length < 2 || !/^\S+@\S+\.\S+$/.test(c.email.trim()),
    )
    if (invalido) {
      setErro('Preencha nome e e-mail de cada pessoa')
      return
    }
    setSalvando(true)
    for (const { c, i } of pendentes) {
      setConvites((atual) =>
        atual.map((x, j) => (j === i ? { ...x, status: 'enviando' } : x)),
      )
      try {
        await convidarUsuarioEquipe({
          nomeCompleto: c.nome.trim(),
          email: c.email.trim().toLowerCase(),
          cargo: c.cargo,
        })
        setConvites((atual) =>
          atual.map((x, j) => (j === i ? { ...x, status: 'enviado' } : x)),
        )
      } catch (falha) {
        setConvites((atual) =>
          atual.map((x, j) =>
            j === i
              ? {
                  ...x,
                  status: 'erro',
                  erro: mensagemErro(falha, 'Não foi possível enviar'),
                }
              : x,
          ),
        )
      }
    }
    setSalvando(false)
  }

  async function concluir() {
    setSalvando(true)
    setErro(null)
    try {
      await concluirOnboarding()
      if (usuario?.id) markWelcomeSeen(usuario.id)
      marcarOnboardingConcluido()
      atualizarUsuario({ onboardingPendente: false })
      navigate(ROTA_APOS_ONBOARDING, { replace: true })
      void recarregarUsuario()
    } catch (falha) {
      setErro(mensagemErro(falha, 'Não foi possível concluir. Tente de novo.'))
      setSalvando(false)
    }
  }

  const enviados = convites.filter((c) => c.status === 'enviado').length
  const faltamEnviar = convites
    .slice(0, linhasPermitidas)
    .some((c) => c.status !== 'enviado')
  const periodoAtual = opcoes.find((o) => o.tipo === 'periodo')?.mes

  return (
    <div className="welcome-page onb-page">
      <main className="welcome-shell onb-shell">
        <header className="onb-top">
          <BrandLogo variant="full" size="nav" />
          <button type="button" className="onb-sair" onClick={logout}>
            <LogOut size={15} /> Sair
          </button>
        </header>

        {passo > 0 && passo <= PASSOS && (
          <div
            className="onb-progresso"
            aria-label={`Passo ${passo} de ${PASSOS}`}
          >
            <span className="onb-progresso-texto">
              Passo {passo} de {PASSOS}
            </span>
            <span className="onb-progresso-trilha">
              {Array.from({ length: PASSOS }, (_, i) => (
                <span key={i} className={i < passo ? 'feito' : ''} />
              ))}
            </span>
          </div>
        )}

        <div className="onb-passo" key={passo}>
          {passo === 0 && (
            <>
              <p className="welcome-kicker">Primeiro acesso</p>
              <h1>
                Vamos configurar seu controle financeiro
                {primeiroNome ? `, ${primeiroNome}` : ''}.
              </h1>
              <p className="welcome-lead">
                Quatro perguntas rápidas e o Glazia fica do jeito da {empresa}:
                o mês fecha no dia certo, o caixa começa com o valor real e a
                equipe já recebe o convite.
              </p>
              <ol className="onb-roteiro">
                <Roteiro
                  icon={<CalendarRange size={18} />}
                  titulo="Fechamento do mês"
                />
                <Roteiro
                  icon={<Sparkles size={18} />}
                  titulo="Início dos registros"
                />
                <Roteiro icon={<Wallet size={18} />} titulo="Capital inicial" />
                <Roteiro icon={<Users size={18} />} titulo="Equipe" />
              </ol>
              <p className="welcome-micro onb-micro-esq">Leva uns 2 minutos.</p>
            </>
          )}

          {passo === 1 && (
            <>
              <p className="welcome-kicker">Fechamento</p>
              <h1>Como fecha o mês da {empresa}?</h1>
              <p className="welcome-lead">
                É o período que a análise, o caixa e as metas vão usar.
              </p>
              <div className="onb-campo">
                <CorteMesField
                  name="onb-corte"
                  escolha={corte}
                  outro={outroDia}
                  onEscolha={(e) => {
                    setCorte(e)
                    setInicioChave(null)
                  }}
                  onOutro={(v) => {
                    setOutroDia(v)
                    setInicioChave(null)
                  }}
                />
              </div>
              {dia && periodoAtual && (
                <p className="onb-exemplo">
                  Exemplo:{' '}
                  {dia === 1
                    ? `${nomeMes(periodoAtual)} vai do dia 1 ao último dia do mês`
                    : rotuloPeriodo(periodoAtual, dia).replace(
                        ' · ',
                        ' vai de ',
                      )}
                  .
                </p>
              )}
            </>
          )}

          {passo === 2 && dia && (
            <>
              <p className="welcome-kicker">Início dos registros</p>
              <h1>A partir de quando você quer registrar seus dados?</h1>
              <p className="welcome-lead">
                Tudo antes dessa data fica de fora da análise e do caixa.
              </p>
              <div className="onb-opcoes" role="radiogroup">
                {opcoes.map((o) => (
                  <OpcaoInicioCard
                    key={o.chave}
                    opcao={o}
                    dia={dia}
                    hoje={hoje}
                    ativa={inicioChave === o.chave}
                    onEscolher={() => setInicioChave(o.chave)}
                  />
                ))}
              </div>
            </>
          )}

          {passo === 3 && inicio && (
            <>
              <p className="welcome-kicker">Capital inicial</p>
              <h1>
                Com quanto de capital a {empresa} começou em{' '}
                {dataPorExtenso(inicio.data)}?
              </h1>
              <p className="welcome-lead">
                Some o que havia no banco e no caixa nesse dia, antes das vendas
                e dos pagamentos dele. O caixa do Glazia parte daqui.
              </p>
              <div className="onb-campo onb-valor">
                <label htmlFor="onb-capital">
                  Capital em {formatDiaCurto(inicio.data)}
                </label>
                <div className="onb-valor-input">
                  <span aria-hidden="true">R$</span>
                  <input
                    id="onb-capital"
                    inputMode="decimal"
                    autoFocus
                    placeholder="0,00"
                    value={capitalTexto}
                    disabled={salvando}
                    onChange={(e) => {
                      setCapitalTexto(e.target.value)
                      setErro(null)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void salvarConfiguracao()
                    }}
                  />
                </div>
                {capital != null && (
                  <p className="onb-ajuda">
                    {formatCurrency(capital)}
                    {capital < 0 ? ' · conta no negativo' : ''}
                  </p>
                )}
              </div>
            </>
          )}

          {passo === 4 && (
            <>
              <p className="welcome-kicker">Equipe</p>
              <h1>
                Quantas pessoas vão usar o Glazia pela {empresa}, contando com
                você?
              </h1>
              <div className="onb-stepper" aria-label="Quantidade de pessoas">
                <button
                  type="button"
                  aria-label="Menos uma pessoa"
                  disabled={pessoas <= 1 || salvando}
                  onClick={() => mudarPessoas(pessoas - 1)}
                >
                  <Minus size={18} />
                </button>
                <output aria-live="polite">{pessoas}</output>
                <button
                  type="button"
                  aria-label="Mais uma pessoa"
                  disabled={pessoas >= MAX_PESSOAS || salvando}
                  onClick={() => mudarPessoas(pessoas + 1)}
                >
                  <Plus size={18} />
                </button>
              </div>

              <AvisoPlano
                plano={plano.plano}
                label={plano.label}
                limite={limite}
                pessoas={pessoas}
              />

              {linhasPermitidas > 0 && (
                <div className="onb-convites">
                  <p className="onb-convites-titulo">
                    <Mail size={16} /> Cada pessoa recebe um e-mail para criar a
                    própria senha.
                  </p>
                  {convites.slice(0, linhasPermitidas).map((c, i) => (
                    <fieldset
                      key={i}
                      className={`onb-convite onb-convite-${c.status}`}
                      disabled={
                        c.status === 'enviado' || c.status === 'enviando'
                      }
                    >
                      <legend>Pessoa {i + 2}</legend>
                      <input
                        aria-label={`Nome da pessoa ${i + 2}`}
                        placeholder="Nome"
                        value={c.nome}
                        onChange={(e) =>
                          editarConvite(i, { nome: e.target.value })
                        }
                      />
                      <input
                        aria-label={`E-mail da pessoa ${i + 2}`}
                        placeholder="email@empresa.com"
                        type="email"
                        inputMode="email"
                        value={c.email}
                        onChange={(e) =>
                          editarConvite(i, { email: e.target.value })
                        }
                      />
                      <select
                        aria-label={`Cargo da pessoa ${i + 2}`}
                        value={c.cargo}
                        onChange={(e) =>
                          editarConvite(i, {
                            cargo: e.target.value as CargoConvite,
                          })
                        }
                      >
                        {CARGOS.map((cg) => (
                          <option key={cg.value} value={cg.value}>
                            {cg.label} — {cg.hint}
                          </option>
                        ))}
                      </select>
                      {c.status === 'enviado' && (
                        <span className="onb-convite-ok">
                          <Check size={15} /> Convite enviado para {c.email}
                        </span>
                      )}
                      {c.status === 'enviando' && (
                        <span className="onb-convite-ok">
                          <GlaziaSpinner size={15} /> Enviando…
                        </span>
                      )}
                      {c.status === 'erro' && (
                        <span className="onb-convite-erro">{c.erro}</span>
                      )}
                    </fieldset>
                  ))}
                  <p className="onb-ajuda">
                    O que cada cargo vê pode ser ajustado depois em Equipe.
                  </p>
                </div>
              )}
            </>
          )}

          {passo === 5 && (
            <>
              <GlaziaMark size={56} motion="assemble" className="onb-mark" />
              <p className="welcome-kicker">Tudo pronto</p>
              <h1>O Glazia já está no jeito da {empresa}.</h1>
              <dl className="onb-resumo">
                <div>
                  <dt>Fechamento</dt>
                  <dd>
                    {usuario?.diaInicioPeriodo && usuario.diaInicioPeriodo > 1
                      ? `Do dia ${usuario.diaInicioPeriodo} ao dia ${usuario.diaInicioPeriodo - 1}`
                      : 'Do dia 1 ao último dia do mês'}
                  </dd>
                </div>
                {usuario?.analiseInicio && (
                  <div>
                    <dt>Início dos registros</dt>
                    <dd>{dataPorExtenso(usuario.analiseInicio)}</dd>
                  </div>
                )}
                {usuario?.saldoCaixaInicial != null && (
                  <div>
                    <dt>Capital inicial</dt>
                    <dd>{formatCurrency(usuario.saldoCaixaInicial)}</dd>
                  </div>
                )}
                <div>
                  <dt>Equipe</dt>
                  <dd>
                    {enviados
                      ? `${enviados} convite${enviados > 1 ? 's' : ''} enviado${enviados > 1 ? 's' : ''}`
                      : 'Só você, por enquanto'}
                  </dd>
                </div>
              </dl>
              <p className="welcome-lead">
                Agora o passo que mais pesa no resultado: os custos fixos.
                Aluguel, salários, contador… cadastre uma vez e o Glazia lança
                todo mês.
              </p>
            </>
          )}
        </div>

        {erro && (
          <p className="onb-erro" role="alert">
            {erro}
          </p>
        )}

        <div className="onb-acoes">
          {passo > 0 && passo < 4 && (
            <button
              type="button"
              className="btn btn-ghost onb-voltar"
              disabled={salvando}
              onClick={() => {
                setErro(null)
                setPasso((p) => p - 1)
              }}
            >
              <ArrowLeft size={17} /> Voltar
            </button>
          )}

          {passo < 3 && (
            <button
              type="button"
              className="btn btn-accent welcome-cta"
              onClick={avancar}
            >
              {passo === 0 ? 'Começar' : 'Continuar'} <ArrowRight size={18} />
            </button>
          )}

          {passo === 3 && (
            <button
              type="button"
              className="btn btn-accent welcome-cta"
              disabled={salvando}
              onClick={() => void salvarConfiguracao()}
            >
              {salvando ? (
                <>
                  <GlaziaSpinner size={17} /> Guardando…
                </>
              ) : (
                <>
                  Continuar <ArrowRight size={18} />
                </>
              )}
            </button>
          )}

          {passo === 4 && (
            <>
              {linhasPermitidas > 0 && faltamEnviar && (
                <button
                  type="button"
                  className="btn btn-ghost onb-voltar"
                  disabled={salvando}
                  onClick={() => {
                    setErro(null)
                    setPasso(5)
                  }}
                >
                  Convidar depois
                </button>
              )}
              {linhasPermitidas > 0 && faltamEnviar ? (
                <button
                  type="button"
                  className="btn btn-accent welcome-cta"
                  disabled={salvando}
                  onClick={() => void enviarConvites()}
                >
                  {salvando ? (
                    <>
                      <GlaziaSpinner size={17} /> Enviando…
                    </>
                  ) : (
                    <>
                      Enviar convites <Mail size={17} />
                    </>
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-accent welcome-cta"
                  disabled={salvando}
                  onClick={() => setPasso(5)}
                >
                  Continuar <ArrowRight size={18} />
                </button>
              )}
            </>
          )}

          {passo === 5 && (
            <button
              type="button"
              className="btn btn-accent welcome-cta"
              disabled={salvando}
              onClick={() => void concluir()}
            >
              {salvando ? (
                <>
                  <GlaziaSpinner size={17} /> Abrindo…
                </>
              ) : (
                <>
                  Cadastrar custos fixos <ArrowRight size={18} />
                </>
              )}
            </button>
          )}
        </div>
      </main>
    </div>
  )
}

function Roteiro({ icon, titulo }: { icon: ReactNode; titulo: string }) {
  return (
    <li>
      <span className="welcome-step-icon" aria-hidden="true">
        {icon}
      </span>
      <span>{titulo}</span>
    </li>
  )
}

function OpcaoInicioCard({
  opcao,
  dia,
  hoje,
  ativa,
  onEscolher,
}: {
  opcao: OpcaoInicio
  dia: number
  hoje: string
  ativa: boolean
  onEscolher: () => void
}) {
  const periodo = periodoDoMes(opcao.mes, dia)
  const atual = periodo.mesInicio <= hoje && hoje < periodo.mesFim
  let titulo: string
  let detalhe: string
  if (opcao.tipo === 'hoje') {
    titulo = `A partir de hoje (${formatDiaCurto(hoje)})`
    detalhe = `${nomeMes(opcao.mes)} aparece parcial na análise, só de hoje em diante.`
  } else if (atual) {
    titulo = `Desde o início deste mês (${formatDiaCurto(opcao.data)})`
    detalhe =
      dia > 1
        ? `${nomeMes(opcao.mes)} inteiro, de ${formatDiaCurto(periodo.mesInicio)} a ${formatDiaCurto(periodo.fim)}. Lance o que já aconteceu desde ${formatDiaCurto(opcao.data)}.`
        : `${nomeMes(opcao.mes)} inteiro. Lance o que já aconteceu desde ${formatDiaCurto(opcao.data)}.`
  } else {
    titulo = `Desde ${nomeMes(opcao.mes)} (${formatDiaCurto(opcao.data)})`
    detalhe = `Você lança as vendas e os custos desde ${formatDiaCurto(opcao.data)}. Os custos fixos desses meses podem entrar já como pagos.`
  }
  return (
    <label className={`corte-mes-opcao onb-opcao${ativa ? ' ativa' : ''}`}>
      <input
        type="radio"
        name="onb-inicio"
        checked={ativa}
        onChange={onEscolher}
      />
      <span>
        <strong>{titulo}</strong>
        <span>{detalhe}</span>
      </span>
    </label>
  )
}

function AvisoPlano({
  plano,
  label,
  limite,
  pessoas,
}: {
  plano: string
  label: string
  limite: number | null
  pessoas: number
}) {
  const alvo = planoParaPessoas(pessoas)
  if (plano === 'TRIAL') {
    return (
      <div className="onb-aviso">
        <strong>No teste grátis você convida quantas pessoas quiser.</strong>
        <span>
          Depois do teste: Basic é só você · Standard até 2 pessoas · Pro sem
          limite.
          {pessoas > 1 && ` Com ${pessoas} pessoas, o plano será o ${alvo}.`}
        </span>
      </div>
    )
  }
  if (limite != null && pessoas > limite) {
    return (
      <div className="onb-aviso onb-aviso-forte">
        <strong>
          O plano {label} permite até {limite} pessoa{limite > 1 ? 's' : ''}.
        </strong>
        <span>
          Para {pessoas} pessoas, só no plano {alvo}.{' '}
          <a href={WHATSAPP_UPGRADE_URL} target="_blank" rel="noreferrer">
            Falar com a gente
          </a>
        </span>
      </div>
    )
  }
  return (
    <div className="onb-aviso">
      <span>
        Plano {label}:{' '}
        {limite == null
          ? 'pessoas ilimitadas'
          : `até ${limite} pessoa${limite > 1 ? 's' : ''}`}
        .
      </span>
    </div>
  )
}
