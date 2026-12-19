/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string
  /** https://<ref>.supabase.co */
  readonly VITE_SUPABASE_URL?: string
  /** Chave pública (publishable sb_publishable_… ou anon). Nunca a service_role. */
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string
  /** Nome antigo da chave pública, aceito no lugar da de cima. */
  readonly VITE_SUPABASE_ANON_KEY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
