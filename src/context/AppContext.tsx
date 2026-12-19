import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { obterUsuario, signupApi, type SignupPayload } from '../services/api'
import { limparAdiamentoSaldoInicial } from '../components/SaldoInicialPopup'
import { entitlementsFor, type PlanEntitlements } from '../lib/plan'
import { linkDeRecuperacao, supabase, traduzirErroAuth } from '../lib/supabase'
import { mensagemErro } from '../utils/erro'
import type { ModuloPermissao, NivelPermissao, Usuario } from '../types'

export type ResultadoLogin =
  | { ok: true; usuario: Usuario }
  | { ok: false; motivo: 'email_nao_confirmado' | 'erro'; mensagem: string }

interface AppState {
  usuario: Usuario | null
  loading: boolean
  error: string | null
  bootstrapping: boolean
  login: (email: string, senha: string) => Promise<ResultadoLogin>
  /** Cria a conta trial. Não entra: o Diretor confirma o e-mail antes. */
  signup: (payload: SignupPayload) => Promise<{ email: string } | null>
  /** Dono do SaaS — console /ops */
  isPlatform: boolean
  logout: () => void
  atualizarUsuario: (partial: Partial<Usuario>) => void
  /** Busca o /auth/me de novo (depois de mudar dados da empresa). */
  recarregarUsuario: () => Promise<Usuario | null>
  navigateWithLoading: (navigate: () => void) => void
  /** Veio pelo link "redefinir senha": mostrar a tela de nova senha. */
  recuperandoSenha: boolean
  encerrarRecuperacao: () => void
  /** Nível do usuário num módulo (Diretor tem tudo). */
  permissao: (modulo: ModuloPermissao) => NivelPermissao
  /** Análise financeira (resultado, rentabilidade, metas, painel). */
  podeAnalisar: boolean
  /** Lança vendas ou custos. */
  podeOperar: boolean
  /** Vê ou edita clientes. */
  podeClientes: boolean
  /** Vê ou edita os custos fixos. */
  podeGestaoFinanceira: boolean
  /** Vê ou gerencia a equipe. */
  podeGestaoEquipe: boolean
  /** Vê o estoque de material (módulo custos). */
  podeEstoque: boolean
  /** Lança estoque inicial e contagem (custos:editar). */
  podeEditarEstoque: boolean
  /** Fluxo de caixa e contas a pagar/receber. */
  podeVerCaixa: boolean
  /** Marca pago/recebido e informa o saldo inicial. */
  podeEditarCaixa: boolean
  /** Limites do plano da empresa. */
  plano: PlanEntitlements
  podeChat: boolean
  /** Digitação livre no chat — só Pro. */
  podeChatLivre: boolean
  podeExportar: boolean
  /** Empresa em trial / inativa (para banner e modal). */
  emTrial: boolean
  trialDiasRestantes: number | null
  empresaBloqueada: boolean
}

const AppContext = createContext<AppState | null>(null)

/** Token do login antigo (antes do Supabase Auth). */
const TOKEN_ANTIGO = 'glazia-jwt-token'

export function AppProvider({ children }: { children: ReactNode }) {
  const [usuario, setUsuario] = useState<Usuario | null>(null)
  const [loading, setLoading] = useState(false)
  const [bootstrapping, setBootstrapping] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [recuperandoSenha, setRecuperandoSenha] = useState(linkDeRecuperacao)

  useEffect(() => {
    let active = true
    localStorage.removeItem(TOKEN_ANTIGO)

    async function restoreSession() {
      // Espera o supabase-js ler um link de convite/confirmação no endereço.
      const { data } = await supabase.auth.getSession()
      if (!data.session) {
        if (active) setBootstrapping(false)
        return
      }
      try {
        const user = await obterUsuario()
        if (active) setUsuario(user)
      } catch {
        await supabase.auth.signOut({ scope: 'local' })
        if (active) setUsuario(null)
      } finally {
        if (active) setBootstrapping(false)
      }
    }

    void restoreSession()

    // Não chamar o supabase de dentro deste callback (o supabase-js trava).
    const { data: assinatura } = supabase.auth.onAuthStateChange((evento) => {
      if (evento === 'SIGNED_OUT') setUsuario(null)
      if (evento === 'PASSWORD_RECOVERY') setRecuperandoSenha(true)
    })

    return () => {
      active = false
      assinatura.subscription.unsubscribe()
    }
  }, [])

  const login = useCallback(
    async (email: string, senha: string): Promise<ResultadoLogin> => {
      setLoading(true)
      setError(null)
      try {
        const { error: falhaAuth } = await supabase.auth.signInWithPassword({
          email,
          password: senha,
        })
        if (falhaAuth) {
          const mensagem = traduzirErroAuth(
            falhaAuth,
            'Não foi possível entrar.',
          )
          if (falhaAuth.code === 'email_not_confirmed') {
            return { ok: false, motivo: 'email_nao_confirmado', mensagem }
          }
          setError(mensagem)
          return { ok: false, motivo: 'erro', mensagem }
        }
        try {
          const user = await obterUsuario()
          setUsuario(user)
          return { ok: true, usuario: user }
        } catch (cause) {
          // Entrou no Supabase, mas não tem acesso ao Glazia (desativado etc.).
          await supabase.auth.signOut({ scope: 'local' })
          const mensagem = mensagemErro(cause, 'Não foi possível entrar.')
          setError(mensagem)
          return { ok: false, motivo: 'erro', mensagem }
        }
      } finally {
        setLoading(false)
      }
    },
    [],
  )

  const signup = useCallback(async (payload: SignupPayload) => {
    setLoading(true)
    setError(null)
    try {
      const result = await signupApi(payload)
      return { email: result.email }
    } catch (cause) {
      setError(mensagemErro(cause, 'Não foi possível criar a conta'))
      return null
    } finally {
      setLoading(false)
    }
  }, [])

  const logout = useCallback(() => {
    limparAdiamentoSaldoInicial()
    setUsuario(null)
    setError(null)
    setRecuperandoSenha(false)
    void supabase.auth.signOut()
  }, [])

  const atualizarUsuario = useCallback((partial: Partial<Usuario>) => {
    setUsuario((prev) => (prev ? { ...prev, ...partial } : prev))
  }, [])

  const recarregarUsuario = useCallback(async () => {
    try {
      const user = await obterUsuario()
      setUsuario(user)
      return user
    } catch {
      return null
    }
  }, [])

  const encerrarRecuperacao = useCallback(() => setRecuperandoSenha(false), [])

  const navigateWithLoading = useCallback((navigate: () => void) => {
    setLoading(true)
    setTimeout(() => {
      navigate()
      setTimeout(() => setLoading(false), 450)
    }, 550)
  }, [])

  const value = useMemo(() => {
    const plano =
      usuario?.cargo === 'PLATFORM'
        ? entitlementsFor('PRO')
        : entitlementsFor(usuario?.plano)
    const status = usuario?.statusAssinatura
    const mapa = usuario?.permissoes
    const permissao = (modulo: ModuloPermissao): NivelPermissao =>
      mapa?.[modulo] ?? 'nenhum'
    return {
      usuario,
      loading: loading || bootstrapping,
      error,
      bootstrapping,
      login,
      signup,
      logout,
      atualizarUsuario,
      recarregarUsuario,
      navigateWithLoading,
      recuperandoSenha,
      encerrarRecuperacao,
      permissao,
      podeAnalisar: permissao('analise') === 'ver',
      podeOperar:
        permissao('vendas') === 'editar' || permissao('custos') === 'editar',
      podeClientes: permissao('clientes') !== 'nenhum',
      podeGestaoFinanceira: permissao('custos_fixos') !== 'nenhum',
      podeGestaoEquipe: permissao('equipe') !== 'nenhum',
      podeEstoque: permissao('custos') !== 'nenhum',
      podeEditarEstoque: permissao('custos') === 'editar',
      podeVerCaixa: permissao('caixa') !== 'nenhum',
      podeEditarCaixa: permissao('caixa') === 'editar',
      isPlatform: usuario?.cargo === 'PLATFORM',
      plano,
      podeChat: plano.chat,
      podeChatLivre: plano.chatLivre,
      // A API já tira "exportar" quando o plano não permite.
      podeExportar: plano.export && permissao('exportar') === 'ver',
      emTrial: status === 'trial',
      trialDiasRestantes: usuario?.trialDiasRestantes ?? null,
      empresaBloqueada: Boolean(usuario?.empresaBloqueada),
    }
  }, [
    usuario,
    loading,
    bootstrapping,
    error,
    login,
    signup,
    logout,
    atualizarUsuario,
    recarregarUsuario,
    navigateWithLoading,
    recuperandoSenha,
    encerrarRecuperacao,
  ])

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp() {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used within AppProvider')
  return ctx
}
