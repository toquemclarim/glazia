import { ArrowRight } from 'lucide-react'
import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { AuthShell } from '../../components/AuthShell'
import { GlaziaSpinner } from '../../components/ui/GlaziaSpinner'
import { useApp } from '../../context/AppContext'

const DESTAQUES_OPS = [
  'Provisionar empresas, planos e acessos',
  'Assinaturas: trial, ativa, suspensa',
  'Suporte aos clientes, empresa por empresa',
] as const

export function OpsLogin() {
  const { login, logout, loading, usuario, bootstrapping } = useApp()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState('')

  if (!bootstrapping && usuario?.cargo === 'PLATFORM') {
    return <Navigate to="/ops" replace />
  }

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setErro('')
    if (!email.trim() || !senha) {
      setErro('Informe e-mail e senha.')
      return
    }
    const res = await login(email.trim(), senha)
    if (!res.ok) {
      setErro(res.mensagem)
      return
    }
    if (res.usuario.cargo !== 'PLATFORM') {
      logout()
      setErro('Este acesso não é do painel Ops. Use o login do cliente.')
      return
    }
    navigate('/ops', { replace: true })
  }

  return (
    <AuthShell
      badge={<span className="env-badge">Platform</span>}
      title="Console interno da plataforma Glazia"
      highlights={DESTAQUES_OPS}
    >
      <div className="login-subhead">
        <h1>Ops Console</h1>
        <p>
          Console interno para provisionar empresas, planos e acesso dos
          clientes Glazia.
        </p>
      </div>

      <form className="login-form" onSubmit={(e) => void onSubmit(e)}>
        <div className="field">
          <label htmlFor="ops-email">E-mail Ops</label>
          <input
            id="ops-email"
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="ops@glazia.com.br"
            required
          />
        </div>
        <div className="field">
          <label htmlFor="ops-senha">Senha</label>
          <input
            id="ops-senha"
            type="password"
            autoComplete="current-password"
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
            required
          />
        </div>
        {erro && (
          <p role="alert" className="field-error">
            {erro}
          </p>
        )}
        <button
          type="submit"
          className="btn btn-primary btn-lg btn-block"
          disabled={loading}
          aria-busy={loading || undefined}
        >
          {loading ? (
            <>
              <GlaziaSpinner size={16} /> Entrando…
            </>
          ) : (
            <>
              Entrar no Ops <ArrowRight size={18} />
            </>
          )}
        </button>
      </form>

      <p className="login-hint">
        <Link to="/login">← Voltar ao app do cliente</Link>
      </p>
    </AuthShell>
  )
}
