import { AnimatePresence, motion } from 'framer-motion'
import {
  Ban,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  alterarStatusPlatformEmpresa,
  atualizarPlatformEmpresa,
  criarPlatformEmpresa,
  listarPlatformEmpresas,
  obterPlatformResumo,
} from '../../services/api'
import type {
  EmpresaPlatform,
  PlanoAssinatura,
  PlatformResumo,
  StatusAssinatura,
} from '../../types'
import { EmptyState } from '../../components/ui/EmptyState'
import { GlaziaSpinner } from '../../components/ui/GlaziaSpinner'
import { KpiCard } from '../../components/ui/KpiCard'
import { PageHeader } from '../../components/ui/PageHeader'
import { StatusBadge, type StatusTone } from '../../components/ui/StatusBadge'

const PLANOS: PlanoAssinatura[] = ['BASIC', 'STANDARD', 'PRO']

const PLANO_LABEL: Record<PlanoAssinatura, string> = {
  TRIAL: 'Trial — 14 dias',
  BASIC: 'Basic — 1 usuário',
  STANDARD: 'Standard — 2 usuários + chat + export',
  PRO: 'Pro — usuários ilimitados + chat + export',
}

function labelPlano(plano: string) {
  if (plano in PLANO_LABEL) {
    return PLANO_LABEL[plano as PlanoAssinatura]
  }
  return plano
}

function formatRelativo(iso: string | null) {
  if (!iso) return 'Nunca'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/** Nome curto do plano, para a tabela (o completo fica no title). */
function planoCurto(plano: string) {
  return labelPlano(plano).split(' — ')[0]
}

const STATUS_TOM: Record<StatusAssinatura, StatusTone> = {
  ativa: 'pos',
  trial: 'accent',
  inativa: 'neutral',
  suspensa: 'neg',
  cancelada: 'neutral',
}

const STATUS_LABEL: Record<'todas' | StatusAssinatura, string> = {
  todas: 'Todas',
  ativa: 'Ativa',
  trial: 'Trial',
  inativa: 'Inativa',
  suspensa: 'Suspensa',
  cancelada: 'Cancelada',
}

function StatusPill({ status }: { status: StatusAssinatura }) {
  return (
    <StatusBadge tone={STATUS_TOM[status] ?? 'neutral'}>
      {STATUS_LABEL[status] ?? status}
    </StatusBadge>
  )
}

export function OpsEmpresas() {
  const [empresas, setEmpresas] = useState<EmpresaPlatform[]>([])
  const [resumo, setResumo] = useState<PlatformResumo | null>(null)
  const [loading, setLoading] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [filtro, setFiltro] = useState<'todas' | StatusAssinatura>('todas')

  const [modalCriar, setModalCriar] = useState(false)
  const [editando, setEditando] = useState<EmpresaPlatform | null>(null)
  const [confirmStatus, setConfirmStatus] = useState<{
    empresa: EmpresaPlatform
    status: StatusAssinatura
  } | null>(null)
  const [credencial, setCredencial] = useState<{
    empresa: string
    email: string
    nome: string
    custosIniciais: number
  } | null>(null)
  const [busy, setBusy] = useState(false)

  const [nome, setNome] = useState('')
  const [cnpj, setCnpj] = useState('')
  const [plano, setPlano] = useState<PlanoAssinatura>('STANDARD')
  const [statusNovo, setStatusNovo] = useState<'ativa' | 'trial'>('trial')
  const [contatoNome, setContatoNome] = useState('')
  const [contatoEmail, setContatoEmail] = useState('')
  const [contatoTelefone, setContatoTelefone] = useState('')
  const [observacao, setObservacao] = useState('')
  const [diretorNome, setDiretorNome] = useState('')
  const [diretorEmail, setDiretorEmail] = useState('')
  const [comCustosIniciais, setComCustosIniciais] = useState(true)
  const [erroForm, setErroForm] = useState<string | null>(null)

  const carregar = useCallback(async () => {
    setLoading(true)
    setErro(null)
    try {
      const [lista, r] = await Promise.all([
        listarPlatformEmpresas(),
        obterPlatformResumo(),
      ])
      setEmpresas(lista)
      setResumo(r)
    } catch (cause) {
      setErro(
        cause instanceof Error
          ? cause.message
          : 'Não foi possível carregar o Ops',
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void carregar()
  }, [carregar])

  const filtradas = useMemo(() => {
    const termo = q.trim().toLowerCase()
    return empresas.filter((e) => {
      if (filtro !== 'todas' && e.status !== filtro) return false
      if (!termo) return true
      return (
        e.nomeFantasia.toLowerCase().includes(termo) ||
        (e.contatoEmail ?? '').toLowerCase().includes(termo) ||
        (e.contatoNome ?? '').toLowerCase().includes(termo) ||
        e.idEmpresa.toLowerCase().includes(termo)
      )
    })
  }, [empresas, filtro, q])

  const abrirCriar = () => {
    setModalCriar(true)
    setErroForm(null)
    setNome('')
    setCnpj('')
    setPlano('STANDARD')
    setStatusNovo('trial')
    setContatoNome('')
    setContatoEmail('')
    setContatoTelefone('')
    setObservacao('')
    setDiretorNome('')
    setDiretorEmail('')
    setComCustosIniciais(true)
  }

  const abrirEditar = (e: EmpresaPlatform) => {
    setEditando(e)
    setErroForm(null)
    setNome(e.nomeFantasia)
    setCnpj(e.cnpj ?? '')
    setPlano((e.plano as PlanoAssinatura) || 'STANDARD')
    setContatoNome(e.contatoNome ?? '')
    setContatoEmail(e.contatoEmail ?? '')
    setContatoTelefone(e.contatoTelefone ?? '')
    setObservacao(e.observacao ?? '')
  }

  const criar = async (ev: FormEvent) => {
    ev.preventDefault()
    setErroForm(null)
    setBusy(true)
    try {
      const res = await criarPlatformEmpresa({
        nomeFantasia: nome.trim(),
        cnpj: cnpj || undefined,
        plano,
        status: statusNovo,
        contatoNome: contatoNome || undefined,
        contatoEmail: contatoEmail || undefined,
        contatoTelefone: contatoTelefone || undefined,
        observacao: observacao || undefined,
        diretorNome: diretorNome.trim(),
        diretorEmail: diretorEmail.trim(),
        comCustosIniciais,
      })
      setModalCriar(false)
      setCredencial({
        empresa: res.empresa.nomeFantasia,
        email: res.conviteEnviadoPara,
        nome: res.diretor.nomeCompleto,
        custosIniciais: res.custosIniciais ?? 0,
      })
      await carregar()
    } catch (cause) {
      setErroForm(
        cause instanceof Error ? cause.message : 'Falha ao criar empresa',
      )
    } finally {
      setBusy(false)
    }
  }

  const salvarEdicao = async (ev: FormEvent) => {
    ev.preventDefault()
    if (!editando) return
    setErroForm(null)
    setBusy(true)
    try {
      await atualizarPlatformEmpresa(editando.idEmpresa, {
        nomeFantasia: nome.trim(),
        cnpj,
        plano,
        contatoNome,
        contatoEmail: contatoEmail || null,
        contatoTelefone: contatoTelefone || null,
        observacao: observacao || null,
      })
      setEditando(null)
      await carregar()
    } catch (cause) {
      setErroForm(
        cause instanceof Error ? cause.message : 'Falha ao atualizar',
      )
    } finally {
      setBusy(false)
    }
  }

  const aplicarStatus = async () => {
    if (!confirmStatus) return
    setBusy(true)
    setErro(null)
    try {
      await alterarStatusPlatformEmpresa(
        confirmStatus.empresa.idEmpresa,
        confirmStatus.status,
      )
      setConfirmStatus(null)
      await carregar()
    } catch (cause) {
      setErro(
        cause instanceof Error ? cause.message : 'Falha ao alterar status',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="ops-page">
      <PageHeader
        eyebrow="Carteira de clientes"
        title="Empresas Glazia"
        description="Provisionamento, planos e suspensão — sem SQL no dia a dia."
        actions={
          <>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void carregar()}
              disabled={loading}
            >
              <RefreshCw size={16} className={loading ? 'spin' : undefined} />
              Atualizar
            </button>
            <button type="button" className="btn btn-primary" onClick={abrirCriar}>
              <Plus size={16} />
              Nova empresa
            </button>
          </>
        }
      />

      <section className="kpi-row cols-5" aria-label="Resumo da carteira">
        {(
          [
            { label: 'Clientes', value: resumo?.totalEmpresas, hint: 'total' },
            { label: 'Ativas', value: resumo?.ativas, hint: 'pagando', tone: 'pos' },
            { label: 'Trial', value: resumo?.trial, hint: 'onboarding', tone: 'accent' },
            { label: 'Suspensas', value: resumo?.suspensas, hint: 'bloqueio', tone: 'neg' },
            { label: 'Usuários', value: resumo?.usuariosAtivos, hint: 'ativos' },
          ] as const
        ).map((m) => (
          <KpiCard
            key={m.label}
            label={m.label}
            value={m.value ?? '—'}
            tone={'tone' in m ? m.tone : undefined}
            meta={m.hint}
          />
        ))}
      </section>

      <div className="toolbar boxed ops-toolbar">
        <div className="segmented ops-filtros" role="tablist" aria-label="Status">
          {(['todas', 'ativa', 'trial', 'inativa', 'suspensa', 'cancelada'] as const).map(
            (f) => (
              <button
                key={f}
                type="button"
                role="tab"
                aria-selected={filtro === f}
                className={filtro === f ? 'active' : undefined}
                onClick={() => setFiltro(f)}
              >
                {STATUS_LABEL[f]}
              </button>
            ),
          )}
        </div>
        <label htmlFor="ops-busca" className="sr-only">
          Buscar
        </label>
        <div className="field-affix ops-search">
          <Search size={16} className="affix" />
          <input
            id="ops-busca"
            className="input"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar empresa, contato ou e-mail"
          />
        </div>
      </div>

      {erro && (
        <div className="notice" data-tone="neg" role="alert">
          {erro}
        </div>
      )}

      {loading ? (
        <div className="glass loading-inline">
          <GlaziaSpinner size={18} /> Carregando carteira…
        </div>
      ) : filtradas.length === 0 ? (
        <div className="glass">
          <EmptyState
            title="Nenhuma empresa neste filtro."
            action={
              <button type="button" className="btn btn-primary" onClick={abrirCriar}>
                <Plus size={16} /> Nova empresa
              </button>
            }
          />
        </div>
      ) : (
        <div className="table-wrap glass">
          <table className="data">
            <thead>
              <tr>
                <th>Empresa</th>
                <th>Status</th>
                <th>Plano</th>
                <th className="num">Usuários</th>
                <th>Último login</th>
                <th className="actions">Ações</th>
              </tr>
            </thead>
            <tbody>
              {filtradas.map((e) => (
                <tr
                  key={e.idEmpresa}
                  className={
                    e.status === 'suspensa' || e.status === 'cancelada'
                      ? 'muted-row'
                      : undefined
                  }
                >
                  <td>
                    <button
                      type="button"
                      className="ops-empresa-link"
                      onClick={() => abrirEditar(e)}
                    >
                      <span className="ops-empresa-mark" aria-hidden="true">
                        {e.nomeFantasia.charAt(0).toUpperCase()}
                      </span>
                      <span>
                        <span className="strong">{e.nomeFantasia}</span>
                        <span className="cell-sub">
                          {e.contatoNome || 'Sem contato'} ·{' '}
                          {e.contatoEmail || 'sem e-mail'}
                        </span>
                      </span>
                    </button>
                  </td>
                  <td>
                    <StatusPill status={e.status} />
                  </td>
                  <td title={labelPlano(e.plano)}>{planoCurto(e.plano)}</td>
                  <td className="num">
                    {e.usuariosAtivos}
                    <span className="cell-muted">/{e.usuariosTotal}</span>
                  </td>
                  <td className="cell-muted">{formatRelativo(e.ultimoLogin)}</td>
                  <td className="actions">
                    <div className="btn-group">
                      {e.status === 'suspensa' ||
                      e.status === 'cancelada' ||
                      e.status === 'inativa' ? (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() =>
                            setConfirmStatus({ empresa: e, status: 'ativa' })
                          }
                        >
                          <PlayCircle size={15} /> Reativar
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() =>
                            setConfirmStatus({ empresa: e, status: 'suspensa' })
                          }
                        >
                          <PauseCircle size={15} /> Suspender
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn-icon sm quiet"
                        title="Editar"
                        aria-label={`Editar ${e.nomeFantasia}`}
                        onClick={() => abrirEditar(e)}
                      >
                        <Pencil size={15} />
                      </button>
                      {e.status !== 'cancelada' && (
                        <button
                          type="button"
                          className="btn-icon sm quiet danger"
                          title="Cancelar contrato"
                          aria-label={`Cancelar contrato de ${e.nomeFantasia}`}
                          onClick={() =>
                            setConfirmStatus({ empresa: e, status: 'cancelada' })
                          }
                        >
                          <Ban size={15} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <AnimatePresence>
        {modalCriar && (
          <div className="ops-backdrop" role="presentation">
            <motion.form
              className="ops-modal"
              initial={{ opacity: 0, y: 24, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12 }}
              onSubmit={(e) => void criar(e)}
            >
              <div className="ops-modal-head">
                <div>
                  <p className="ops-kicker">Onboarding</p>
                  <h2>Nova empresa</h2>
                </div>
                <button
                  type="button"
                  className="btn-icon sm quiet"
                  onClick={() => setModalCriar(false)}
                  aria-label="Fechar"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="ops-modal-grid">
                <div className="field">
                  <label htmlFor="op-nome">Nome fantasia</label>
                  <input
                    id="op-nome"
                    value={nome}
                    onChange={(e) => setNome(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="op-cnpj">CNPJ (opcional)</label>
                  <input
                    id="op-cnpj"
                    value={cnpj}
                    onChange={(e) => setCnpj(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="op-plano">Plano</label>
                  <select
                    id="op-plano"
                    value={plano}
                    onChange={(e) => setPlano(e.target.value as PlanoAssinatura)}
                  >
                    {PLANOS.map((p) => (
                      <option key={p} value={p}>
                        {PLANO_LABEL[p]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="op-status">Status inicial</label>
                  <select
                    id="op-status"
                    value={statusNovo}
                    onChange={(e) =>
                      setStatusNovo(e.target.value as 'ativa' | 'trial')
                    }
                  >
                    <option value="trial">Trial</option>
                    <option value="ativa">Ativa</option>
                  </select>
                </div>
              </div>

              <p className="ops-section-label">Contato comercial</p>
              <div className="ops-modal-grid">
                <div className="field">
                  <label htmlFor="op-cnome">Nome</label>
                  <input
                    id="op-cnome"
                    value={contatoNome}
                    onChange={(e) => setContatoNome(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="op-cemail">E-mail</label>
                  <input
                    id="op-cemail"
                    type="email"
                    value={contatoEmail}
                    onChange={(e) => setContatoEmail(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="op-ctel">Telefone</label>
                  <input
                    id="op-ctel"
                    value={contatoTelefone}
                    onChange={(e) => setContatoTelefone(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="op-obs">Observação</label>
                  <input
                    id="op-obs"
                    value={observacao}
                    onChange={(e) => setObservacao(e.target.value)}
                  />
                </div>
              </div>

              <p className="ops-section-label">Diretor inicial</p>
              <div className="ops-modal-grid">
                <div className="field">
                  <label htmlFor="op-dnome">Nome do diretor</label>
                  <input
                    id="op-dnome"
                    value={diretorNome}
                    onChange={(e) => setDiretorNome(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="op-demail">E-mail de login</label>
                  <input
                    id="op-demail"
                    type="email"
                    value={diretorEmail}
                    onChange={(e) => setDiretorEmail(e.target.value)}
                    required
                  />
                </div>
                <p className="ops-span-2 ops-nota">
                  O Diretor recebe um convite neste e-mail, cria a própria senha
                  e, no primeiro acesso, passa pelo assistente de configuração.
                </p>
              </div>

              <label className="ops-check">
                <input
                  type="checkbox"
                  checked={comCustosIniciais}
                  onChange={(e) => setComCustosIniciais(e.target.checked)}
                />
                <span>
                  Incluir custos fixos iniciais da vidraçaria (aluguel, energia,
                  internet, software, seguro) — o Diretor ajusta os valores.
                </span>
              </label>

              {erroForm && (
                <div className="notice" data-tone="neg" role="alert">
                  {erroForm}
                </div>
              )}

              <div className="ops-modal-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setModalCriar(false)}
                  disabled={busy}
                >
                  Cancelar
                </button>
                <button type="submit" className="btn btn-primary" disabled={busy}>
                  {busy ? (
                    <>
                      <GlaziaSpinner size={16} /> Criando…
                    </>
                  ) : (
                    <>
                      <Sparkles size={16} /> Criar e gerar acesso
                    </>
                  )}
                </button>
              </div>
            </motion.form>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {editando && (
          <div className="ops-backdrop" role="presentation">
            <motion.form
              className="ops-modal"
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 12 }}
              onSubmit={(e) => void salvarEdicao(e)}
            >
              <div className="ops-modal-head">
                <div>
                  <p className="ops-kicker">{editando.idEmpresa}</p>
                  <h2>Editar empresa</h2>
                </div>
                <button
                  type="button"
                  className="btn-icon sm quiet"
                  onClick={() => setEditando(null)}
                >
                  <X size={18} />
                </button>
              </div>
              <div className="ops-modal-grid">
                <div className="field">
                  <label>Nome fantasia</label>
                  <input
                    value={nome}
                    onChange={(e) => setNome(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label>CNPJ</label>
                  <input value={cnpj} onChange={(e) => setCnpj(e.target.value)} />
                </div>
                <div className="field">
                  <label>Plano da empresa</label>
                  <select
                    value={plano}
                    onChange={(e) => setPlano(e.target.value as PlanoAssinatura)}
                  >
                    {PLANOS.map((p) => (
                      <option key={p} value={p}>
                        {PLANO_LABEL[p]}
                      </option>
                    ))}
                  </select>
                  <p className="ops-field-hint">
                    Alterar o plano libera ou restringe chat, exportação e
                    quantidade de usuários imediatamente.
                  </p>
                </div>
                <div className="field">
                  <label>Status</label>
                  <input value={editando.status} disabled />
                </div>
                <div className="field">
                  <label>Contato</label>
                  <input
                    value={contatoNome}
                    onChange={(e) => setContatoNome(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>E-mail</label>
                  <input
                    type="email"
                    value={contatoEmail}
                    onChange={(e) => setContatoEmail(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Telefone</label>
                  <input
                    value={contatoTelefone}
                    onChange={(e) => setContatoTelefone(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Observação</label>
                  <input
                    value={observacao}
                    onChange={(e) => setObservacao(e.target.value)}
                  />
                </div>
              </div>
              {erroForm && (
                <div className="notice" data-tone="neg" role="alert">
                  {erroForm}
                </div>
              )}
              <div className="ops-modal-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setEditando(null)}
                >
                  Fechar
                </button>
                <button type="submit" className="btn btn-primary" disabled={busy}>
                  {busy ? 'Salvando…' : 'Salvar alterações'}
                </button>
              </div>
            </motion.form>
          </div>
        )}
      </AnimatePresence>

      {confirmStatus && (
        <div className="ops-backdrop">
          <div className="ops-modal ops-modal-sm">
            <h2>
              {confirmStatus.status === 'suspensa'
                ? 'Suspender empresa'
                : confirmStatus.status === 'cancelada'
                  ? 'Cancelar empresa'
                  : 'Reativar empresa'}
            </h2>
            <p>
              <strong>{confirmStatus.empresa.nomeFantasia}</strong> passará para{' '}
              <StatusPill status={confirmStatus.status} />. Usuários da empresa
              {confirmStatus.status === 'ativa'
                ? ' voltam a entrar normalmente.'
                : ' perdem o acesso imediatamente.'}
            </p>
            <div className="ops-modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setConfirmStatus(null)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className={
                  confirmStatus.status === 'ativa' ? 'btn btn-primary' : 'btn btn-danger'
                }
                disabled={busy}
                onClick={() => void aplicarStatus()}
              >
                {busy ? 'Aplicando…' : 'Confirmar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {credencial && (
        <div className="ops-backdrop">
          <div className="ops-modal ops-modal-sm">
            <p className="ops-kicker">Convite enviado</p>
            <h2>Empresa criada</h2>
            <p>
              O Diretor recebeu o convite por e-mail e cria a própria senha pelo
              link (vale 1 hora; se vencer, ele pode usar “Esqueci minha
              senha” no login).
              {credencial.custosIniciais > 0
                ? ` Foram criados ${credencial.custosIniciais} custos fixos ilustrativos.`
                : ''}
            </p>
            <dl className="ops-cred-grid">
              <div>
                <dt>Empresa</dt>
                <dd>{credencial.empresa}</dd>
              </div>
              <div>
                <dt>Diretor</dt>
                <dd>{credencial.nome}</dd>
              </div>
              <div>
                <dt>E-mail</dt>
                <dd>{credencial.email}</dd>
              </div>
            </dl>
            <div className="ops-modal-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setCredencial(null)}
              >
                Entendi
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
