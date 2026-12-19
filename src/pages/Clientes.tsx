import { Pencil, Plus, Search, UserCheck, UserX } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { ClienteFormModal } from '../components/ClienteFormModal'
import {
  desativarCliente,
  listarClientes,
  reativarCliente,
} from '../services/api'
import type { Cliente } from '../types'
import { EmptyState } from '../components/ui/EmptyState'
import { GlaziaSpinner } from '../components/ui/GlaziaSpinner'
import { PageHeader } from '../components/ui/PageHeader'
import { StatusBadge } from '../components/ui/StatusBadge'
import { useToast } from '../components/ui/toast-context'

type StatusFiltro = 'ativos' | 'inativos' | 'todos'

function docLabel(c: Cliente) {
  if (c.tipoPessoa === 'PF') return c.cpf ? `CPF ${c.cpf}` : 'PF'
  return c.cnpj ? `CNPJ ${c.cnpj}` : 'PJ'
}

const FILTROS: Array<{ id: StatusFiltro; label: string }> = [
  { id: 'ativos', label: 'Ativos' },
  { id: 'inativos', label: 'Inativos' },
  { id: 'todos', label: 'Todos' },
]

export function Clientes() {
  const [itens, setItens] = useState<Cliente[]>([])
  const [q, setQ] = useState('')
  const [status, setStatus] = useState<StatusFiltro>('ativos')
  const [loading, setLoading] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const toast = useToast()
  const [modalOpen, setModalOpen] = useState(false)
  const [editando, setEditando] = useState<Cliente | null>(null)
  const [confirmExcluir, setConfirmExcluir] = useState<Cliente | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const carregar = useCallback(
    async (busca?: string, filtro?: StatusFiltro) => {
      const statusAtual = filtro ?? status
      setLoading(true)
      setErro(null)
      try {
        const res = await listarClientes(busca, { status: statusAtual })
        setItens(res.itens)
      } catch (cause) {
        setErro(
          cause instanceof Error
            ? cause.message
            : 'Não foi possível carregar os clientes',
        )
      } finally {
        setLoading(false)
      }
    },
    [status],
  )

  useEffect(() => {
    void carregar(q, status)
  }, [carregar, status]) // eslint-disable-line react-hooks/exhaustive-deps -- q só na busca manual

  const buscar = () => {
    void carregar(q, status)
  }

  const reativar = async (c: Cliente) => {
    setBusyId(c.id)
    setErro(null)
    try {
      const res = await reativarCliente(c.id)
      toast.success(res.mensagem)
      await carregar(q, status)
    } catch (cause) {
      setErro(
        cause instanceof Error
          ? cause.message
          : 'Não foi possível reativar o cliente',
      )
    } finally {
      setBusyId(null)
    }
  }

  const confirmarDesativar = async () => {
    if (!confirmExcluir) return
    setBusyId(confirmExcluir.id)
    setErro(null)
    try {
      const res = await desativarCliente(confirmExcluir.id)
      toast.success(res.mensagem)
      setConfirmExcluir(null)
      await carregar(q, status)
    } catch (cause) {
      setErro(
        cause instanceof Error
          ? cause.message
          : 'Não foi possível desativar o cliente',
      )
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="clientes-page">
      <PageHeader
        eyebrow="Base comercial"
        title="Clientes"
        description="Cadastro PF/PJ da empresa. Só o nome é obrigatório; complete os demais dados quando precisar."
        actions={
          <button
            type="button"
            className="btn btn-primary"
            data-tour="clientes-novo"
            onClick={() => {
              setEditando(null)
              setModalOpen(true)
            }}
          >
            <Plus size={16} /> Novo cliente
          </button>
        }
      />

      {erro && (
        <div className="notice clientes-aviso" data-tone="neg" role="alert">
          {erro}
        </div>
      )}

      <div className="toolbar boxed clientes-toolbar fade-up">
        <div className="segmented clientes-filtros" role="tablist" aria-label="Status">
          {FILTROS.map((f) => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={status === f.id}
              className={status === f.id ? 'active' : undefined}
              onClick={() => setStatus(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="toolbar-group clientes-busca">
          <label htmlFor="cli-busca" className="sr-only">
            Buscar
          </label>
          <div className="field-affix clientes-search">
            <Search size={16} className="affix" />
            <input
              className="input"
              id="cli-busca"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') buscar()
              }}
              placeholder="Nome, matrícula, CPF/CNPJ ou e-mail"
            />
          </div>
          <button type="button" className="btn btn-secondary" onClick={buscar}>
            Buscar
          </button>
        </div>
      </div>

      {loading ? (
        <div className="glass loading-inline">
          <GlaziaSpinner size={18} /> Carregando…
        </div>
      ) : itens.length === 0 ? (
        <div className="glass fade-up">
          <EmptyState
            title={
              status === 'inativos'
                ? 'Nenhum cliente inativo.'
                : status === 'ativos'
                  ? 'Nenhum cliente ativo cadastrado.'
                  : 'Nenhum cliente cadastrado ainda.'
            }
          />
        </div>
      ) : (
        <div className="table-wrap glass fade-up">
          <table className="data">
            <thead>
              <tr>
                <th>Matrícula</th>
                <th>Nome</th>
                <th>Tipo</th>
                <th>Contato</th>
                <th>Cidade</th>
                <th>Status</th>
                <th className="actions">Ações</th>
              </tr>
            </thead>
            <tbody>
              {itens.map((c) => (
                <tr key={c.id} className={c.ativo === false ? 'muted-row' : ''}>
                  <td className="mono cell-muted">{c.matricula}</td>
                  <td>
                    <span className="strong">{c.nome}</span>
                    {c.nomeFantasia && (
                      <span className="cell-sub">{c.nomeFantasia}</span>
                    )}
                  </td>
                  <td className="cell-muted">{docLabel(c)}</td>
                  <td>{c.celular || c.telefone || c.email || '—'}</td>
                  <td>{[c.cidade, c.uf].filter(Boolean).join('/') || '—'}</td>
                  <td>
                    <StatusBadge tone={c.ativo === false ? 'neutral' : 'pos'}>
                      {c.ativo === false ? 'Inativo' : 'Ativo'}
                    </StatusBadge>
                  </td>
                  <td className="actions">
                    <div className="btn-group">
                      <button
                        type="button"
                        className="btn-icon sm quiet"
                        title="Editar"
                        aria-label="Editar"
                        onClick={() => {
                          setEditando(c)
                          setModalOpen(true)
                        }}
                      >
                        <Pencil size={16} />
                      </button>
                      <button
                        type="button"
                        className="btn-icon sm quiet"
                        title={c.ativo === false ? 'Reativar' : 'Desativar'}
                        aria-label={
                          c.ativo === false ? 'Reativar' : 'Desativar'
                        }
                        disabled={busyId === c.id}
                        onClick={() => {
                          if (c.ativo === false) {
                            void reativar(c)
                          } else {
                            setConfirmExcluir(c)
                          }
                        }}
                      >
                        {busyId === c.id ? (
                          <GlaziaSpinner size={16} />
                        ) : c.ativo === false ? (
                          <UserCheck size={16} />
                        ) : (
                          <UserX size={16} />
                        )}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ClienteFormModal
        open={modalOpen}
        cliente={editando}
        onClose={() => {
          setModalOpen(false)
          setEditando(null)
        }}
        onSaved={() => {
          toast.success(editando ? 'Cliente atualizado' : 'Cliente cadastrado')
          void carregar(q, status)
        }}
      />

      {confirmExcluir && (
        <div className="df-drawer-backdrop" role="presentation">
          <div
            className="df-confirm glass"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="cli-excluir-title"
          >
            <h3 id="cli-excluir-title">Desativar cliente</h3>
            <p>
              Tem certeza que deseja desativar{' '}
              <strong>{confirmExcluir.nome}</strong> (matrícula{' '}
              {confirmExcluir.matricula})? O cliente sai da lista de vendas, mas
              o histórico permanece.
            </p>
            <div className="df-form-actions">
              <button
                type="button"
                className="btn btn-ghost"
                disabled={Boolean(busyId)}
                onClick={() => setConfirmExcluir(null)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={Boolean(busyId)}
                aria-busy={Boolean(busyId) || undefined}
                onClick={() => void confirmarDesativar()}
              >
                {busyId ? (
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
    </div>
  )
}
