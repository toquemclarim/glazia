import {
  Check,
  Mail,
  RotateCw,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { supabase, traduzirErroAuth, urlDoApp } from '../lib/supabase'
import { GlaziaSpinner } from './ui/GlaziaSpinner'

/** O Supabase recusa reenviar antes de 60 s. */
const ESPERA_REENVIO_S = 60

/**
 * "Confira seu e-mail": depois do cadastro e no login de quem ainda não
 * confirmou. Sem confirmar, o Supabase não deixa entrar.
 */
export function ConfirmeEmail({
  email,
  acabouDeCadastrar = false,
  onVoltar,
}: {
  email: string
  /** true logo após o cadastro: o e-mail acabou de sair. */
  acabouDeCadastrar?: boolean
  onVoltar: () => void
}) {
  const [espera, setEspera] = useState(acabouDeCadastrar ? ESPERA_REENVIO_S : 0)
  const [enviando, setEnviando] = useState(false)
  const [ok, setOk] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  useEffect(() => {
    if (espera <= 0) return
    const id = window.setTimeout(() => setEspera((s) => s - 1), 1000)
    return () => window.clearTimeout(id)
  }, [espera])

  async function reenviar() {
    setEnviando(true)
    setErro(null)
    setOk(false)
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email,
      options: { emailRedirectTo: urlDoApp('/conta-confirmada') },
    })
    setEnviando(false)
    if (error) {
      setErro(traduzirErroAuth(error, 'Não foi possível reenviar agora.'))
      return
    }
    setOk(true)
    setEspera(ESPERA_REENVIO_S)
  }

  return (
    <div className="confirme-email" role="status">
      <span className="confirme-email-icon" aria-hidden="true">
        <Mail size={22} />
      </span>
      <h2>Confira seu e-mail</h2>
      <p>
        {acabouDeCadastrar
          ? 'Sua conta foi criada. Enviamos um link de confirmação para'
          : 'Falta confirmar seu e-mail. O link de confirmação foi enviado para'}{' '}
        <strong>{email}</strong>.
      </p>
      <p className="confirme-email-dica">
        Abra a mensagem do Glazia e toque em “Confirmar meu e-mail”. O link vale
        1 hora. Não achou? Olhe também em Spam e Promoções.
      </p>

      {erro && <p className="lanc-error">{erro}</p>}
      {ok && (
        <p className="conta-ok">
          <Check size={16} /> Enviamos um novo link.
        </p>
      )}

      <button
        type="button"
        className="btn btn-ghost"
        disabled={enviando || espera > 0}
        onClick={() => void reenviar()}
      >
        {enviando ? (
          <GlaziaSpinner size={16} />
        ) : (
          <RotateCw size={16} />
        )}
        {espera > 0 ? `Reenviar em ${espera}s` : 'Reenviar e-mail'}
      </button>
      <button type="button" className="btn btn-accent" onClick={onVoltar}>
        Já confirmei, entrar
      </button>
    </div>
  )
}
