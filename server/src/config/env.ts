import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  CORS_ORIGIN: z.string().min(1).default('http://localhost:5173'),
  /** Conexão Postgres (Supabase). Nunca versionar o valor real. */
  DATABASE_URL: z.string().min(1),
  DB_SCHEMA: z.string().min(1).default('analytics'),
  /** Schema só de opções do CRUD (não grava fatos aqui). */
  DB_CATALOG_SCHEMA: z.string().min(1).default('dt_catalogo'),
  DB_POOL_MAX: z.coerce.number().int().positive().default(10),
  /**
   * Validação do certificado TLS do Postgres.
   * Supabase pooler costuma exigir false em dev; em produção prefira true
   * se a cadeia de certificados estiver correta no ambiente.
   * Uma DATABASE_URL com sslmode=disable desliga o TLS (Postgres local).
   */
  DATABASE_SSL_REJECT_UNAUTHORIZED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  /**
   * URL do projeto Supabase (https://<ref>.supabase.co). O login é feito
   * pelo Supabase Auth; a API valida o token pelo JWKS deste projeto.
   */
  SUPABASE_URL: z.url().transform((v) => v.replace(/\/+$/, '')),
  /**
   * Chave service_role (ou secret key sb_secret_...). Só no servidor:
   * convidar, criar e bloquear usuários no Supabase Auth.
   */
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20),
  /**
   * Para onde os links de convite levam (página do front que define a
   * senha). Precisa estar em Authentication → URL Configuration →
   * Redirect URLs. Vazio = Site URL do projeto.
   */
  AUTH_REDIRECT_URL: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.url().optional(),
  ),
});

export type Environment = z.infer<typeof envSchema>;

export function validateEnvironment(
  config: Record<string, unknown>,
): Environment {
  const result = envSchema.safeParse(config);

  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Configuração de ambiente inválida: ${details}`);
  }

  return result.data;
}
