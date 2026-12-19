import { TriangleAlert } from 'lucide-react'
import { Link, Navigate } from 'react-router-dom'
import { AuthShell } from '../components/AuthShell'
import { useApp } from '../context/AppContext'
import { erroDoLink } from '../lib/supabase'

/**
 * Destino do link "Confirmar meu e-mail" do autocadastro. Com o link válido o
 * supabase-js já abriu a sessão: segue para o assistente de primeiro acesso.
 */
export function ContaConfirmada() {
  const { usuario, bootstrapping } = useApp()
  if (bootstrapping) return null
  if (usuario) {
    return (
      <Navigate
        to={usuario.onboardingPendente ? '/configurar' : '/home'}
        replace
      />
    )
  }

  const erro = erroDoLink()
  const vencido =
    erro?.codigo === 'otp_expired' || /expired/i.test(erro?.descricao ?? '')
  return (
    <AuthShell>
        <div className="confirme-email" role="alert">
          <span className="confirme-email-icon aviso" aria-hidden="true">
            <TriangleAlert size={22} />
          </span>
          <h2>
            {vencido
              ? 'O link de confirmação venceu'
              : 'Não foi possível confirmar'}
          </h2>
          <p>
            Entre com o e-mail e a senha que você cadastrou. Se o e-mail ainda
            não estiver confirmado, você pode pedir um novo link na mesma tela.
          </p>
          <Link to="/login" className="btn btn-accent">
            Ir para o login
          </Link>
        </div>
    </AuthShell>
  )
}
