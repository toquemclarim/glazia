import {
  Eye,
  EyeOff,
  KeyRound,
  Shield,
  TriangleAlert,
} from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AuthShell } from '../components/AuthShell'
import { useApp } from '../context/AppContext'
import { erroDoLink, supabase, traduzirErroAuth } from '../lib/supabase'
import { marcarSenhaDefinida } from '../services/api'
import { mensagemErro } from '../utils/erro'
import { queueWelcomeScreen } from '../utils/welcome'
import { GlaziaSpinner } from '../components/ui/GlaziaSpinner'

const SENHA_MIN = 8

/**
 * Destino dos links de convite e de "esqueci minha senha". O supabase-js já
 * abriu a sessão com o link; aqui a pessoa escolhe a senha.
 */
export function DefinirSenha() {
  const {
    usuario,
    bootstrapping,
    recuperandoSenha,
    encerrarRecuperacao,
    atualizarUsuario,
    logout,
  } = useApp()
  const navigate = useNavigate()
  const [senha, setSenha] = useState('')
  const [confirmar, setConfirmar] = useState('')
  const [mostrar, setMostrar] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  if (bootstrapping) return null
  if (!usuario) return <LinkInvalido />

  const convite = Boolean(usuario.deveTrocarSenha)
  const primeiroNome = usuario.nome?.split(' ')[0] ?? ''

  async function salvar(e: FormEvent) {
    e.preventDefault()
    setErro(null)
    if (senha.length < SENHA_MIN) {
      setErro(`A senha precisa ter pelo menos ${SENHA_MIN} caracteres.`)
      return
    }
    if (senha !== confirmar) {
      setErro('As duas senhas não são iguais.')
      return
    }
    setSalvando(true)
    const { error } = await supabase.auth.updateUser({ password: senha })
    if (error) {
      setSalvando(false)
      setErro(traduzirErroAuth(error, 'Não foi possível salvar a senha.'))
      return
    }
    try {
      let atual = usuario!
      if (convite) {
        atual = await marcarSenhaDefinida()
        atualizarUsuario(atual)
      }
      encerrarRecuperacao()
      if (atual.cargo === 'PLATFORM') {
        navigate('/ops', { replace: true })
      } else if (atual.onboardingPendente) {
        navigate('/configurar', { replace: true })
      } else if (convite) {
        queueWelcomeScreen()
        navigate('/boas-vindas', { replace: true })
      } else {
        navigate('/home', { replace: true })
      }
    } catch (cause) {
      setSalvando(false)
      setErro(
        mensagemErro(
          cause,
          'A senha foi salva, mas não deu para continuar. Recarregue a página.',
        ),
      )
    }
  }

  return (
    <AuthShell>

        <div className="login-subhead">
          <span className="confirme-email-icon" aria-hidden="true">
            <KeyRound size={22} />
          </span>
          <h2>
            {convite
              ? `Boas-vindas${primeiroNome ? `, ${primeiroNome}` : ''}!`
              : 'Crie uma nova senha'}
          </h2>
          <p>
            {convite
              ? `Crie sua senha para entrar no Glazia${usuario.empresaNome ? ` da ${usuario.empresaNome}` : ''}. Você vai usar o e-mail ${usuario.email} para entrar.`
              : recuperandoSenha
                ? `Escolha a nova senha de ${usuario.email}.`
                : `Escolha uma nova senha para ${usuario.email}.`}
          </p>
        </div>

        <form className="login-form" onSubmit={(e) => void salvar(e)}>
          <div className="field">
            <label htmlFor="ds-senha">Nova senha</label>
            <div className="conta-password-wrap">
              <input
                id="ds-senha"
                type={mostrar ? 'text' : 'password'}
                autoComplete="new-password"
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
                minLength={SENHA_MIN}
                required
                autoFocus
              />
              <button
                type="button"
                className="conta-password-toggle"
                onClick={() => setMostrar((v) => !v)}
                aria-label={mostrar ? 'Ocultar senha' : 'Mostrar senha'}
              >
                {mostrar ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>
          <div className="field">
            <label htmlFor="ds-confirmar">Repita a senha</label>
            <input
              id="ds-confirmar"
              type={mostrar ? 'text' : 'password'}
              autoComplete="new-password"
              value={confirmar}
              onChange={(e) => setConfirmar(e.target.value)}
              minLength={SENHA_MIN}
              required
            />
          </div>

          <div className="conta-hint">
            <Shield size={14} /> Pelo menos {SENHA_MIN} caracteres, misturando
            letras e números.
          </div>

          {erro && (
            <p role="alert" className="field-error">
              {erro}
            </p>
          )}

          <button
            type="submit"
            className="btn btn-primary btn-lg btn-block"
            disabled={salvando}
            aria-busy={salvando || undefined}
          >
            {salvando ? (
              <>
                <GlaziaSpinner size={16} /> Salvando…
              </>
            ) : convite ? (
              'Criar senha e entrar'
            ) : (
              'Salvar nova senha'
            )}
          </button>
        </form>

        <button
          type="button"
          className="btn btn-ghost btn-block auth-secondary"
          onClick={() => {
            logout()
            navigate('/login', { replace: true })
          }}
        >
          Sair
        </button>
    </AuthShell>
  )
}

/** Sem sessão: o link venceu, já foi usado ou a página foi aberta direto. */
function LinkInvalido() {
  const erro = erroDoLink()
  const vencido =
    erro?.codigo === 'otp_expired' || /expired/i.test(erro?.descricao ?? '')
  return (
    <AuthShell>
        <div className="confirme-email" role="alert">
          <span className="confirme-email-icon aviso" aria-hidden="true">
            <TriangleAlert size={22} />
          </span>
          <h2>{vencido ? 'Este link venceu' : 'Link inválido'}</h2>
          <p>
            {vencido
              ? 'Os links dos e-mails do Glazia valem 1 hora e só podem ser usados uma vez.'
              : 'Este link já foi usado ou está incompleto.'}
          </p>
          <p className="confirme-email-dica">
            <strong>Convite para a equipe:</strong> peça ao Diretor da sua
            empresa para reenviar o convite em Equipe.
            <br />
            <strong>Esqueceu a senha:</strong> peça um novo link abaixo.
          </p>
          <Link to="/login?esqueci=1" className="btn btn-accent">
            Pedir novo link de senha
          </Link>
          <Link to="/login" className="btn btn-ghost">
            Ir para o login
          </Link>
        </div>
    </AuthShell>
  )
}
