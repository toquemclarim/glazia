import { createClient } from '@supabase/supabase-js'

/**
 * Supabase Auth cuida só da identidade: login, senha, convite, confirmação de
 * e-mail e renovação da sessão. Os dados passam sempre pela API do Glazia.
 * A chave aqui é a pública (publishable/anon), nunca a service_role.
 */
const url = import.meta.env.VITE_SUPABASE_URL?.replace(/\/+$/, '')
const chave =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
  import.meta.env.VITE_SUPABASE_ANON_KEY

if (!url || !chave) {
  console.error(
    'Configure VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY para o login funcionar.',
  )
}

/**
 * O que veio no endereço ao abrir o app (#access_token=… ou #error=…).
 * O supabase-js limpa o endereço depois de ler; as telas de senha e de
 * confirmação usam esta cópia para explicar um link vencido.
 */
export const hashInicial =
  typeof window !== 'undefined' ? window.location.hash : ''

export const supabase = createClient(
  url ?? 'http://supabase-nao-configurado.invalid',
  chave ?? 'chave-nao-configurada',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      // Convites e confirmações são disparados pela API: o link volta com a
      // sessão no #, sem o code verifier do PKCE.
      flowType: 'implicit',
      storageKey: 'glazia-auth',
    },
  },
)

/** Erro do link do e-mail (vencido, já usado…), lido do endereço inicial. */
export function erroDoLink(): { codigo: string; descricao: string } | null {
  const params = new URLSearchParams(hashInicial.replace(/^#/, ''))
  const codigo = params.get('error_code') ?? params.get('error')
  if (!codigo) return null
  return {
    codigo,
    descricao: params.get('error_description') ?? '',
  }
}

/** O link do e-mail era de recuperação de senha. */
export function linkDeRecuperacao() {
  return (
    new URLSearchParams(hashInicial.replace(/^#/, '')).get('type') ===
    'recovery'
  )
}

/** Mensagem do Supabase Auth em português, para as telas de login e senha. */
export function traduzirErroAuth(
  erro: { message?: string; code?: string; status?: number } | null,
  padrao = 'Não foi possível concluir agora. Tente de novo.',
): string {
  if (!erro) return padrao
  const codigo = erro.code ?? ''
  const msg = erro.message ?? ''
  if (
    codigo === 'invalid_credentials' ||
    /invalid login credentials/i.test(msg)
  ) {
    return 'E-mail ou senha incorretos.'
  }
  if (codigo === 'email_not_confirmed' || /email not confirmed/i.test(msg)) {
    return 'Confirme seu e-mail antes de entrar.'
  }
  if (
    codigo === 'same_password' ||
    /different from the old password/i.test(msg)
  ) {
    return 'A nova senha precisa ser diferente da atual.'
  }
  if (codigo === 'weak_password' || /password should be/i.test(msg)) {
    return 'Senha fraca. Use pelo menos 8 caracteres, misturando letras e números.'
  }
  if (codigo === 'email_exists' || /already (been )?registered/i.test(msg)) {
    return 'Este e-mail já está em uso.'
  }
  if (
    codigo === 'over_email_send_rate_limit' ||
    codigo === 'over_request_rate_limit' ||
    erro.status === 429 ||
    /for security purposes/i.test(msg)
  ) {
    return 'Muitas tentativas seguidas. Espere um minuto e tente de novo.'
  }
  if (codigo === 'user_banned') {
    return 'Este acesso está desativado. Fale com o Diretor da sua empresa.'
  }
  if (/failed to fetch|network/i.test(msg)) {
    return 'Sem conexão com o servidor de login. Verifique a internet.'
  }
  return padrao
}

/** Endereço completo de uma página do app (destino dos links dos e-mails). */
export function urlDoApp(caminho: '/conta-confirmada' | '/definir-senha') {
  return `${window.location.origin}${caminho}`
}

/** Há sessão salva no aparelho (ou chegando por link)? Leitura síncrona. */
export function temSessaoGuardada() {
  return (
    localStorage.getItem('glazia-auth') != null ||
    hashInicial.includes('access_token=')
  )
}
