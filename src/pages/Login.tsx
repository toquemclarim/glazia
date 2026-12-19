import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Check, Eye, EyeOff } from 'lucide-react'
import { AppVersion } from '../components/AppVersion'
import { AuthShell } from '../components/AuthShell'
import { ConfirmeEmail } from '../components/ConfirmeEmail'
import { useApp } from '../context/AppContext'
import { supabase, traduzirErroAuth, urlDoApp } from '../lib/supabase'
import { GlaziaSpinner } from '../components/ui/GlaziaSpinner'

type Tela = 'entrar' | 'confirmar' | 'esqueci'

export function Login() {
  const { login, loading } = useApp()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [tela, setTela] = useState<Tela>(
    params.get('esqueci') === '1' ? 'esqueci' : 'entrar',
  )
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [mostrarSenha, setMostrarSenha] = useState(false)
  const [erro, setErro] = useState('')

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setErro('')
    if (!email.trim()) {
      setErro('Informe o e-mail.')
      return
    }
    if (!senha) {
      setErro('Informe a senha.')
      return
    }
    const res = await login(email.trim(), senha)
    if (!res.ok) {
      if (res.motivo === 'email_nao_confirmado') setTela('confirmar')
      else setErro(res.mensagem)
      return
    }
    const user = res.usuario
    if (user.cargo === 'PLATFORM') {
      navigate('/ops')
      return
    }
    if (user.empresaBloqueada) {
      navigate('/home', { replace: true })
      return
    }
    navigate(user.deveTrocarSenha ? '/definir-senha' : '/home')
  }

  return (
    <AuthShell>
      {tela === 'confirmar' ? (
        <ConfirmeEmail
          email={email.trim()}
          onVoltar={() => {
            setTela('entrar')
            setErro('')
          }}
        />
      ) : tela === 'esqueci' ? (
        <EsqueciSenha
          emailInicial={email}
          onVoltar={() => {
            setTela('entrar')
            setErro('')
          }}
        />
      ) : (
        <>
          <div className="login-subhead">
            <h1>Entrar</h1>
            <p>Acesse o painel financeiro da sua empresa.</p>
          </div>
          <form className="login-form" onSubmit={(e) => void handleSubmit(e)}>
            <div className="field">
              <label htmlFor="email">E-mail</label>
              <input
                id="email"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="seu@email.com"
                required
              />
            </div>
            <div className="field">
              <div className="login-label-row">
                <label htmlFor="senha">Senha</label>
                <button
                  type="button"
                  className="login-link"
                  onClick={() => {
                    setErro('')
                    setTela('esqueci')
                  }}
                >
                  Esqueci minha senha
                </button>
              </div>
              <div className="conta-password-wrap">
                <input
                  id="senha"
                  type={mostrarSenha ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={senha}
                  onChange={(event) => setSenha(event.target.value)}
                  placeholder="••••••••"
                  required
                />
                <button
                  type="button"
                  className="conta-password-toggle"
                  onClick={() => setMostrarSenha((v) => !v)}
                  aria-label={
                    mostrarSenha ? 'Ocultar senha' : 'Mostrar senha'
                  }
                  title={mostrarSenha ? 'Ocultar' : 'Mostrar'}
                >
                  {mostrarSenha ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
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
                'Entrar'
              )}
            </button>
          </form>
          <p className="login-hint">
            Ainda não tem conta?{' '}
            <Link to="/criar-conta">Criar conta gratuitamente</Link>
          </p>
        </>
      )}
      <p className="login-version">
        <AppVersion />
      </p>
    </AuthShell>
  )
}

/** Manda o link de redefinição. A resposta é a mesma exista ou não a conta. */
function EsqueciSenha({
  emailInicial,
  onVoltar,
}: {
  emailInicial: string
  onVoltar: () => void
}) {
  const [email, setEmail] = useState(emailInicial)
  const [enviando, setEnviando] = useState(false)
  const [enviado, setEnviado] = useState(false)
  const [erro, setErro] = useState('')

  async function enviar(event: React.FormEvent) {
    event.preventDefault()
    setErro('')
    if (!email.trim().includes('@')) {
      setErro('Informe o e-mail da sua conta.')
      return
    }
    setEnviando(true)
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: urlDoApp('/definir-senha'),
    })
    setEnviando(false)
    if (error) {
      setErro(traduzirErroAuth(error, 'Não foi possível enviar agora.'))
      return
    }
    setEnviado(true)
  }

  if (enviado) {
    return (
      <div className="confirme-email" role="status">
        <span className="confirme-email-icon" aria-hidden="true">
          <Check size={22} />
        </span>
        <h2>Confira seu e-mail</h2>
        <p>
          Se houver uma conta com <strong>{email.trim()}</strong>, você vai
          receber um link para criar uma nova senha. O link vale 1 hora.
        </p>
        <p className="confirme-email-dica">
          Não chegou em alguns minutos? Olhe em Spam e Promoções.
        </p>
        <button type="button" className="btn btn-accent" onClick={onVoltar}>
          Voltar para o login
        </button>
      </div>
    )
  }

  return (
    <form className="login-form" onSubmit={(e) => void enviar(e)}>
      <div className="login-subhead">
        <h2>Esqueceu a senha?</h2>
        <p>Informe seu e-mail e enviamos um link para criar uma nova.</p>
      </div>
      <div className="field">
        <label htmlFor="email-recuperar">E-mail</label>
        <input
          id="email-recuperar"
          type="email"
          autoComplete="username"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="seu@email.com"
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
        disabled={enviando}
        aria-busy={enviando || undefined}
      >
        {enviando ? <GlaziaSpinner size={16} /> : null}
        Enviar link
      </button>
      <button type="button" className="btn btn-ghost" onClick={onVoltar}>
        <ArrowLeft size={16} /> Voltar para o login
      </button>
    </form>
  )
}
