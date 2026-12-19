import {
  Check,
  Lock,
  MailCheck,
  Plus,
  RotateCw,
  UserCog,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from 'react'
import { PermissoesGrade } from '../components/PermissoesGrade'
import { PlanUpsellModal } from '../components/PlanUpsellModal'
import { useApp } from '../context/AppContext'
import {
  alterarAtivoUsuarioEquipe,
  convidarUsuarioEquipe,
  listarEquipe,
  reenviarConviteEquipe,
} from '../services/api'
import type { Cargo, CargoConvidavel, UsuarioEquipe } from '../types'
import { mensagemErro } from '../utils/erro'
import { EmptyState } from '../components/ui/EmptyState'
import { GlaziaSpinner } from '../components/ui/GlaziaSpinner'
import { KpiCard } from '../components/ui/KpiCard'
import { PageHeader } from '../components/ui/PageHeader'
import { StatusBadge } from '../components/ui/StatusBadge'

const CARGOS_CONVITE: Array<{
  value: CargoConvidavel
  label: string
  hint: string
}> = [
  { value: 'ADM', label: 'ADM', hint: 'Lançamentos e clientes' },
  { value: 'VENDAS', label: 'Vendas', hint: 'Operação comercial do dia a dia' },
  { value: 'SOCIO', label: 'Sócio', hint: 'Análise financeira' },
]

const LABEL_CARGO: Record<Cargo, string> = {
  ADM: 'ADM',
  VENDAS: 'Vendas',
  SOCIO: 'Sócio',
  DIRETOR: 'Diretor',
  PLATFORM: 'Platform',
}

export function Equipe() {
  const { usuario, plano, permissao } = useApp()
  const podeEditar = permissao('equipe') === 'editar'
  const [itens, setItens] = useState<UsuarioEquipe[]>([])
  const [loading, setLoading] = useState(true)
  const [upsell, setUpsell] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [acaoId, setAcaoId] = useState<string | null>(null)

  const [modalCriar, setModalCriar] = useState(false)
  const [nome, setNome] = useState('')
  const [email, setEmail] = useState('')
  const [cargo, setCargo] = useState<CargoConvidavel>('ADM')
  const [salvando, setSalvando] = useState(false)
  const [erroForm, setErroForm] = useState<string | null>(null)
  const [confirmDesativar, setConfirmDesativar] =
    useState<UsuarioEquipe | null>(null)
  const [conviteEnviado, setConviteEnviado] = useState<{
    nome: string
    email: string
  } | null>(null)

  const ativos = useMemo(() => itens.filter((u) => u.ativo).length, [itens])
  const podeNovoUsuario =
    plano.maxUsuarios == null || ativos < plano.maxUsuarios
  const limiteLabel =
    plano.maxUsuarios == null ? 'Ilimitados' : `${ativos}/${plano.maxUsuarios}`

  const carregar = useCallback(async () => {
    setErro(null)
    setLoading(true)
    try {
      setItens(await listarEquipe())
    } catch (cause) {
      setErro(mensagemErro(cause, 'Não foi possível carregar a equipe'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void carregar()
  }, [carregar])

  const abrirCriar = () => {
    if (!podeNovoUsuario) {
      setUpsell(true)
      return
    }
    setModalCriar(true)
    setErroForm(null)
    setNome('')
    setEmail('')
    setCargo('ADM')
  }

  const fecharCriar = () => {
    if (salvando) return
    setModalCriar(false)
    setErroForm(null)
  }

  const criar = async (e: FormEvent) => {
    e.preventDefault()
    setErroForm(null)
    setSalvando(true)
    try {
      const res = await convidarUsuarioEquipe({
        email: email.trim(),
        nomeCompleto: nome.trim(),
        cargo,
      })
      setModalCriar(false)
      setConviteEnviado({
        nome: res.usuario.nomeCompleto,
        email: res.conviteEnviadoPara,
      })
      await carregar()
    } catch (cause) {
      setErroForm(mensagemErro(cause, 'Não foi possível enviar o convite'))
    } finally {
      setSalvando(false)
    }
  }

  const reenviar = async (item: UsuarioEquipe) => {
    setAcaoId(item.idUser)
    setErro(null)
    setAviso(null)
    try {
      const res = await reenviarConviteEquipe(item.idUser)
      setAviso(`Enviamos um novo convite para ${res.conviteEnviadoPara}.`)
    } catch (cause) {
      setErro(mensagemErro(cause, 'Não foi possível reenviar o convite'))
    } finally {
      setAcaoId(null)
    }
  }

  const confirmarDesativarUsuario = async () => {
    if (!confirmDesativar) return
    setAcaoId(confirmDesativar.idUser)
    setErro(null)
    setAviso(null)
    try {
      const updated = await alterarAtivoUsuarioEquipe(
        confirmDesativar.idUser,
        false,
      )
      setItens((prev) =>
        prev.map((u) => (u.idUser === updated.idUser ? updated : u)),
      )
      setConfirmDesativar(null)
    } catch (cause) {
      setErro(mensagemErro(cause, 'Não foi possível desativar o usuário'))
    } finally {
      setAcaoId(null)
    }
  }

  const ativarUsuario = async (item: UsuarioEquipe) => {
    if (!podeNovoUsuario) {
      setUpsell(true)
      return
    }
    setAcaoId(item.idUser)
    setErro(null)
    setAviso(null)
    try {
      const updated = await alterarAtivoUsuarioEquipe(item.idUser, true)
      setItens((prev) =>
        prev.map((u) => (u.idUser === updated.idUser ? updated : u)),
      )
    } catch (cause) {
      setErro(mensagemErro(cause, 'Não foi possível ativar o usuário'))
    } finally {
      setAcaoId(null)
    }
  }

  return (
    <div className="equipe-page">
      <PageHeader
        eyebrow="Acesso da empresa"
        title="Equipe"
        description={`Convide ADM, Vendas ou Sócio por e-mail: cada pessoa cria a própria senha pelo link do convite. Plano ${plano.label}: ${limiteLabel} usuários ativos.`}
        actions={
          podeEditar && (
            <button
              type="button"
              className="btn btn-primary"
              data-tour="equipe-novo"
              onClick={abrirCriar}
            >
              {podeNovoUsuario ? <Plus size={16} /> : <Lock size={16} />}
              Convidar pessoa
            </button>
          )
        }
      />

      <div className="kpi-row cols-3 fade-up">
        <KpiCard label="Total" value={String(itens.length)} />
        <KpiCard label="Ativos" value={String(ativos)} tone="pos" />
        <KpiCard label="Inativos" value={String(itens.length - ativos)} />
      </div>

      {erro && <p className="lanc-error fade-up">{erro}</p>}
      {aviso && (
        <p className="notice fade-up" data-tone="pos" role="status">
          <Check size={16} /> {aviso}
        </p>
      )}

      <section className="glass fade-up equipe-lista">
        {loading ? (
          <p className="loading-inline">
            <GlaziaSpinner size={18} /> Carregando equipe…
          </p>
        ) : itens.length === 0 ? (
          <EmptyState title="Nenhum usuário nesta empresa." />
        ) : (
          <ul className="equipe-cards">
            {itens.map((item) => {
              const isSelf = item.idUser === usuario?.idUser
              const busy = acaoId === item.idUser
              const pendente = item.ativo && item.convitePendente
              const protegido = item.cargo === 'DIRETOR'
              return (
                <li
                  key={item.idUser}
                  className={`equipe-card${item.ativo ? '' : ' inativo'}`}
                >
                  <div className="equipe-card-main">
                    <div className="equipe-avatar">
                      {item.nomeCompleto.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <div className="equipe-card-nome">
                        <strong>{item.nomeCompleto}</strong>
                        {isSelf && <span className="equipe-voce">você</span>}
                      </div>
                      <p className="equipe-card-email">{item.email}</p>
                    </div>
                  </div>

                  <div className="equipe-card-meta">
                    <span className="equipe-cargo-pill">
                      {LABEL_CARGO[item.cargo]}
                    </span>
                    <StatusBadge
                      tone={pendente ? 'warn' : item.ativo ? 'pos' : 'neutral'}
                    >
                      {pendente
                        ? 'Convite pendente'
                        : item.ativo
                          ? 'Ativo'
                          : 'Inativo'}
                    </StatusBadge>
                  </div>

                  {podeEditar && !isSelf && !protegido && (
                    <div className="equipe-card-acoes">
                      {pendente && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={busy}
                          title="O link do convite vale 1 hora"
                          onClick={() => void reenviar(item)}
                        >
                          {busy ? (
                            <GlaziaSpinner size={16} />
                          ) : (
                            <>
                              <RotateCw size={16} /> Reenviar convite
                            </>
                          )}
                        </button>
                      )}
                      {item.ativo ? (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={busy}
                          title="Desativar acesso"
                          onClick={() => setConfirmDesativar(item)}
                        >
                          <UserMinus size={16} /> Desativar
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={busy}
                          onClick={() => void ativarUsuario(item)}
                        >
                          {busy ? (
                            <GlaziaSpinner size={16} />
                          ) : (
                            <>
                              <UserPlus size={16} /> Ativar
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {usuario?.podeConfigurarPermissoes && <PermissoesGrade />}

      {modalCriar && (
        <div
          className="df-drawer-backdrop"
          role="presentation"
          onClick={fecharCriar}
        >
          <form
            className="equipe-modal glass"
            role="dialog"
            aria-modal="true"
            aria-labelledby="equipe-criar-title"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => void criar(e)}
          >
            <div className="equipe-modal-head">
              <div className="equipe-modal-title">
                <span className="equipe-modal-icon" aria-hidden="true">
                  <UserCog size={18} />
                </span>
                <div>
                  <h3 id="equipe-criar-title">Convidar pessoa</h3>
                  <p>Ela recebe um e-mail e cria a própria senha</p>
                </div>
              </div>
              <button
                type="button"
                className="btn-icon sm quiet"
                onClick={fecharCriar}
                aria-label="Fechar"
                disabled={salvando}
              >
                <X size={18} />
              </button>
            </div>

            <div className="field">
              <label htmlFor="eq-nome">Nome completo</label>
              <input
                id="eq-nome"
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                required
                minLength={2}
                autoComplete="name"
              />
            </div>

            <div className="field">
              <label htmlFor="eq-email">E-mail</label>
              <input
                id="eq-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="off"
              />
            </div>

            <fieldset className="equipe-cargos">
              <legend>Cargo</legend>
              <div className="equipe-cargos-grid">
                {CARGOS_CONVITE.map((c) => (
                  <label
                    key={c.value}
                    className={`equipe-cargo-option${cargo === c.value ? ' ativo' : ''}`}
                  >
                    <input
                      type="radio"
                      name="cargo"
                      value={c.value}
                      checked={cargo === c.value}
                      onChange={() => setCargo(c.value)}
                    />
                    <strong>{c.label}</strong>
                    <span>{c.hint}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            {erroForm && <p className="lanc-error">{erroForm}</p>}

            <div className="df-form-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={fecharCriar}
                disabled={salvando}
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="btn btn-accent"
                disabled={salvando}
              >
                {salvando ? (
                  <>
                    <GlaziaSpinner size={16} /> Enviando…
                  </>
                ) : (
                  <>
                    <UserPlus size={16} /> Enviar convite
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      )}

      {confirmDesativar && (
        <div className="df-drawer-backdrop" role="presentation">
          <div
            className="df-confirm glass"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="equipe-desativar-title"
          >
            <h3 id="equipe-desativar-title">Desativar acesso</h3>
            <p>
              Tem certeza que deseja desativar{' '}
              <strong>{confirmDesativar.nomeCompleto}</strong> (
              {confirmDesativar.email})? O acesso é bloqueado na hora.
            </p>
            <div className="df-form-actions">
              <button
                type="button"
                className="btn btn-ghost"
                disabled={Boolean(acaoId)}
                onClick={() => setConfirmDesativar(null)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={Boolean(acaoId)}
                aria-busy={Boolean(acaoId) || undefined}
                onClick={() => void confirmarDesativarUsuario()}
              >
                {acaoId ? (
                  <>
                    <GlaziaSpinner size={16} /> Desativando…
                  </>
                ) : (
                  'Sim, desativar'
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {conviteEnviado && (
        <div className="df-drawer-backdrop" role="presentation">
          <div
            className="df-confirm glass"
            role="dialog"
            aria-modal="true"
            aria-labelledby="equipe-convite-title"
          >
            <span className="df-confirm-icon" aria-hidden="true">
              <MailCheck size={20} />
            </span>
            <h3 id="equipe-convite-title">Convite enviado</h3>
            <p>
              Enviamos o convite de <strong>{conviteEnviado.nome}</strong> para{' '}
              <strong>{conviteEnviado.email}</strong>. Pelo link, a pessoa cria
              a própria senha e já entra no Glazia.
            </p>
            <p className="df-confirm-note">
              O link vale 1 hora. Se vencer, use “Reenviar convite” na lista.
            </p>
            <div className="df-form-actions">
              <button
                type="button"
                className="btn btn-accent"
                onClick={() => setConviteEnviado(null)}
              >
                Entendi
              </button>
            </div>
          </div>
        </div>
      )}

      <PlanUpsellModal
        open={upsell}
        feature="usuarios"
        planoAtual={usuario?.plano}
        onClose={() => setUpsell(false)}
      />
    </div>
  )
}
