import {
  CalendarRange,
  Check,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Shield,
} from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { CorteMesField } from '../components/CorteMesField'
import { MetodoEstoqueCard } from '../components/MetodoEstoqueCard'
import { alterarPeriodoMes } from '../services/api'
import { useApp } from '../context/AppContext'
import { supabase, traduzirErroAuth } from '../lib/supabase'
import {
  diaDaEscolha,
  escolhaDoDia,
  normalizarDiaInicio,
  type CorteEscolha,
} from '../utils/periodo'
import { GlaziaSpinner } from '../components/ui/GlaziaSpinner'
import { PageHeader } from '../components/ui/PageHeader'

const SENHA_MIN = 8

function PasswordField({
  id,
  label,
  value,
  onChange,
  autoComplete,
  visible,
  onToggleVisible,
}: {
  id: string
  label: string
  value: string
  onChange: (v: string) => void
  autoComplete: string
  visible: boolean
  onToggleVisible: () => void
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="conta-password-wrap">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          required
        />
        <button
          type="button"
          className="conta-password-toggle"
          onClick={onToggleVisible}
          aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'}
          title={visible ? 'Ocultar' : 'Mostrar'}
        >
          {visible ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
    </div>
  )
}

export function Conta() {
  const { usuario, atualizarUsuario } = useApp()
  const inicial = escolhaDoDia(normalizarDiaInicio(usuario?.diaInicioPeriodo))
  const [corte, setCorte] = useState<CorteEscolha>(inicial.escolha)
  const [outroDia, setOutroDia] = useState(inicial.outro)
  const [salvandoCorte, setSalvandoCorte] = useState(false)
  const [okCorte, setOkCorte] = useState<string | null>(null)
  const [erroCorte, setErroCorte] = useState<string | null>(null)

  const [senhaAtual, setSenhaAtual] = useState('')
  const [senhaNova, setSenhaNova] = useState('')
  const [confirmarSenha, setConfirmarSenha] = useState('')
  const [showAtual, setShowAtual] = useState(false)
  const [showNova, setShowNova] = useState(false)
  const [showConfirma, setShowConfirma] = useState(false)
  const [salvandoSenha, setSalvandoSenha] = useState(false)
  const [okSenha, setOkSenha] = useState<string | null>(null)
  const [erroSenha, setErroSenha] = useState<string | null>(null)

  const [novoEmail, setNovoEmail] = useState(usuario?.email ?? '')
  const [senhaEmail, setSenhaEmail] = useState('')
  const [showSenhaEmail, setShowSenhaEmail] = useState(false)
  const [salvandoEmail, setSalvandoEmail] = useState(false)
  const [okEmail, setOkEmail] = useState<string | null>(null)
  const [erroEmail, setErroEmail] = useState<string | null>(null)

  useEffect(() => {
    if (usuario?.email) setNovoEmail(usuario.email)
  }, [usuario?.email])

  useEffect(() => {
    const proximo = escolhaDoDia(normalizarDiaInicio(usuario?.diaInicioPeriodo))
    setCorte(proximo.escolha)
    setOutroDia(proximo.outro)
  }, [usuario?.diaInicioPeriodo])

  const salvarCorte = async (e: FormEvent) => {
    e.preventDefault()
    setErroCorte(null)
    setOkCorte(null)
    const dia = diaDaEscolha(corte, outroDia)
    if (dia == null) {
      setErroCorte('Escolha um dia entre 1 e 28')
      return
    }
    setSalvandoCorte(true)
    try {
      const res = await alterarPeriodoMes(dia)
      atualizarUsuario({ diaInicioPeriodo: res.diaInicioPeriodo })
      setOkCorte('O mês da análise foi atualizado para toda a empresa')
    } catch (cause) {
      setErroCorte(
        cause instanceof Error
          ? cause.message
          : 'Não foi possível salvar o mês',
      )
    } finally {
      setSalvandoCorte(false)
    }
  }

  const salvarSenha = async (e: FormEvent) => {
    e.preventDefault()
    setErroSenha(null)
    setOkSenha(null)

    if (senhaNova !== confirmarSenha) {
      setErroSenha('A confirmação da senha não confere')
      return
    }
    if (senhaNova.length < SENHA_MIN) {
      setErroSenha(`A nova senha deve ter pelo menos ${SENHA_MIN} caracteres`)
      return
    }

    setSalvandoSenha(true)
    try {
      const falha = await confirmarSenhaAtual(senhaAtual)
      if (falha) {
        setErroSenha(falha)
        return
      }
      const { error } = await supabase.auth.updateUser({ password: senhaNova })
      if (error) {
        setErroSenha(traduzirErroAuth(error, 'Não foi possível alterar a senha'))
        return
      }
      setOkSenha('Senha alterada. Use a nova senha no próximo login.')
      setSenhaAtual('')
      setSenhaNova('')
      setConfirmarSenha('')
    } finally {
      setSalvandoSenha(false)
    }
  }

  /** Confere a senha atual entrando de novo. Devolve a mensagem de erro, se houver. */
  async function confirmarSenhaAtual(senha: string): Promise<string | null> {
    if (!usuario?.email || !senha) return 'Informe a senha atual'
    const { error } = await supabase.auth.signInWithPassword({
      email: usuario.email,
      password: senha,
    })
    if (!error) return null
    return error.code === 'invalid_credentials'
      ? 'Senha atual incorreta'
      : traduzirErroAuth(error, 'Não foi possível conferir a senha atual')
  }

  const salvarEmail = async (e: FormEvent) => {
    e.preventDefault()
    setErroEmail(null)
    setOkEmail(null)

    const email = novoEmail.trim().toLowerCase()
    if (!email.includes('@')) {
      setErroEmail('Informe um e-mail válido')
      return
    }
    if (email === usuario?.email?.toLowerCase()) {
      setErroEmail('Informe um e-mail diferente do atual')
      return
    }

    setSalvandoEmail(true)
    try {
      const falha = await confirmarSenhaAtual(senhaEmail)
      if (falha) {
        setErroEmail(falha)
        return
      }
      // O Supabase manda o link de confirmação; o e-mail só muda depois dele.
      // A API espelha o e-mail novo sozinha no próximo acesso.
      const { error } = await supabase.auth.updateUser(
        { email },
        { emailRedirectTo: `${window.location.origin}/conta` },
      )
      if (error) {
        setErroEmail(traduzirErroAuth(error, 'Não foi possível alterar o e-mail'))
        return
      }
      setOkEmail(
        `Enviamos um link de confirmação para ${email}. O e-mail de login só muda depois que você confirmar.`,
      )
      setSenhaEmail('')
    } finally {
      setSalvandoEmail(false)
    }
  }

  return (
    <div className="conta-page">
      <PageHeader
        eyebrow="Sua conta"
        title="Configurações"
        description="Altere a senha, o e-mail de login e como a empresa fecha o mês."
      />

      <section className="conta-profile glass fade-up">
        <div className="conta-avatar" aria-hidden="true">
          {(usuario?.nome?.charAt(0) ?? 'U').toUpperCase()}
        </div>
        <div>
          <strong>{usuario?.nomeCompleto || usuario?.nome}</strong>
          <p>
            {usuario?.cargo} · {usuario?.email}
          </p>
          <p className="conta-meta">
            {usuario?.empresaNome || `Empresa ${usuario?.empresaId ?? ''}`}
          </p>
        </div>
      </section>

      <form
        className="conta-card glass fade-up"
        onSubmit={(e) => void salvarCorte(e)}
      >
        <div className="conta-card-head">
          <span className="conta-card-icon">
            <CalendarRange size={18} />
          </span>
          <div>
            <h3>Como você gostaria de configurar o mês?</h3>
            <p>
              Vale para o DRE e o caixa de toda a empresa. Qualquer usuário
              pode ajustar.
            </p>
          </div>
        </div>

        <CorteMesField
          escolha={corte}
          outro={outroDia}
          onEscolha={setCorte}
          onOutro={setOutroDia}
          name="corte-mes-conta"
        />

        {erroCorte && <p className="lanc-error">{erroCorte}</p>}
        {okCorte && (
          <p className="conta-ok">
            <Check size={16} /> {okCorte}
          </p>
        )}

        <button type="submit" className="btn btn-accent" disabled={salvandoCorte}>
          {salvandoCorte ? (
            <>
              <GlaziaSpinner size={16} /> Salvando…
            </>
          ) : (
            'Salvar mês da análise'
          )}
        </button>
      </form>

      {usuario?.cargo === 'DIRETOR' && <MetodoEstoqueCard />}

      <div className="conta-grid">
        <form
          data-tour="conta-senha"
          className="conta-card glass fade-up fade-up-delay-1"
          onSubmit={(e) => void salvarSenha(e)}
        >
          <div className="conta-card-head">
            <span className="conta-card-icon">
              <Lock size={18} />
            </span>
            <div>
              <h3>Alterar senha</h3>
              <p>Use a senha atual e confirme a nova.</p>
            </div>
          </div>

          <PasswordField
            id="senha-atual"
            label="Senha atual"
            value={senhaAtual}
            onChange={setSenhaAtual}
            autoComplete="current-password"
            visible={showAtual}
            onToggleVisible={() => setShowAtual((v) => !v)}
          />
          <PasswordField
            id="senha-nova"
            label="Nova senha"
            value={senhaNova}
            onChange={setSenhaNova}
            autoComplete="new-password"
            visible={showNova}
            onToggleVisible={() => setShowNova((v) => !v)}
          />
          <PasswordField
            id="senha-confirma"
            label="Confirmar nova senha"
            value={confirmarSenha}
            onChange={setConfirmarSenha}
            autoComplete="new-password"
            visible={showConfirma}
            onToggleVisible={() => setShowConfirma((v) => !v)}
          />

          <div className="conta-hint">
            <Shield size={14} /> Mínimo de {SENHA_MIN} caracteres, misturando
            letras e números
          </div>

          {erroSenha && <p className="lanc-error">{erroSenha}</p>}
          {okSenha && (
            <p className="conta-ok">
              <Check size={16} /> {okSenha}
            </p>
          )}

          <button type="submit" className="btn btn-accent" disabled={salvandoSenha}>
            {salvandoSenha ? (
              <>
                <GlaziaSpinner size={16} /> Salvando…
              </>
            ) : (
              'Salvar nova senha'
            )}
          </button>
        </form>

        <form
          data-tour="conta-email"
          className="conta-card glass fade-up fade-up-delay-2"
          onSubmit={(e) => void salvarEmail(e)}
        >
          <div className="conta-card-head">
            <span className="conta-card-icon mail">
              <Mail size={18} />
            </span>
            <div>
              <h3>E-mail de login / recuperação</h3>
              <p>Atualiza o e-mail usado para entrar no Glazia.</p>
            </div>
          </div>

          <div className="field">
            <label htmlFor="email-atual">E-mail atual</label>
            <input id="email-atual" value={usuario?.email ?? ''} disabled />
          </div>

          <div className="field">
            <label htmlFor="novo-email">Novo e-mail</label>
            <input
              id="novo-email"
              type="email"
              autoComplete="email"
              value={novoEmail}
              onChange={(e) => setNovoEmail(e.target.value)}
              required
            />
          </div>

          <PasswordField
            id="senha-email"
            label="Confirme com sua senha atual"
            value={senhaEmail}
            onChange={setSenhaEmail}
            autoComplete="current-password"
            visible={showSenhaEmail}
            onToggleVisible={() => setShowSenhaEmail((v) => !v)}
          />

          {erroEmail && <p className="lanc-error">{erroEmail}</p>}
          {okEmail && (
            <p className="conta-ok">
              <Check size={16} /> {okEmail}
            </p>
          )}

          <button type="submit" className="btn btn-accent" disabled={salvandoEmail}>
            {salvandoEmail ? (
              <>
                <GlaziaSpinner size={16} /> Salvando…
              </>
            ) : (
              'Salvar e-mail'
            )}
          </button>
        </form>
      </div>
    </div>
  )
}
