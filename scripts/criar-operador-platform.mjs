/**
 * Cria (ou vincula) o operador PLATFORM do console Ops no Supabase Auth.
 * Em produção a API nunca cria esse usuário sozinha.
 *
 * - Se ainda não existe ninguém com o e-mail: cria a empresa glazia-platform,
 *   o acesso no Supabase Auth (com a senha de OPS_SENHA) e o ctl_usuario.
 * - Se já existe um PLATFORM com o e-mail mas sem acesso no Supabase Auth
 *   (criado antes da migração para o Supabase Auth): cria o acesso e vincula.
 *
 * Uso (PowerShell, na raiz do repo):
 *   $env:OPS_SENHA = 'uma-senha-forte'
 *   node scripts/criar-operador-platform.mjs --email voce@dominio.com --nome "Seu Nome"
 *   Remove-Item Env:OPS_SENHA
 *
 * Lê DATABASE_URL, SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY de server/.env.
 * A senha vem só da variável OPS_SENHA (não fica no histórico do comando).
 * Precisa da migration 0023 aplicada.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(root, 'server', 'package.json'));
const { Client } = require('pg');
const { createClient } = require('@supabase/supabase-js');

function loadEnv(path) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i < 0) continue;
    const key = t.slice(0, i).trim();
    let val = t.slice(i + 1).trim();
    if (/^(['"]).*\1$/.test(val)) val = val.slice(1, -1);
    if (!(key in process.env)) process.env[key] = val;
  }
}

function arg(nome) {
  const i = process.argv.indexOf(`--${nome}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

function falhar(msg) {
  console.error(msg);
  process.exit(1);
}

loadEnv(join(root, 'server', '.env'));
const url = process.env.DATABASE_URL;
const supabaseUrl = process.env.SUPABASE_URL?.replace(/\/+$/, '');
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const email = arg('email')?.trim().toLowerCase();
const nome = arg('nome')?.trim() || 'Operações Glazia';
const senha = process.env.OPS_SENHA;

if (!url) falhar('DATABASE_URL ausente. Crie server/.env ou exporte a variável.');
if (!supabaseUrl || !serviceKey) {
  falhar('SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY ausentes em server/.env.');
}
if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
  falhar('Informe --email com um e-mail válido.');
}
if (!senha || senha.length < 10) {
  falhar('Defina a variável OPS_SENHA com pelo menos 10 caracteres.');
}

const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url) || /sslmode=disable/.test(url);
const client = new Client({
  connectionString: url,
  ssl: local ? false : { rejectUnauthorized: false },
});
const admin = createClient(supabaseUrl, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
}).auth.admin;

await client.connect();
let authUserIdCriado = null;
try {
  const { rows: coluna } = await client.query(`
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'analytics' AND table_name = 'ctl_usuario'
      AND column_name = 'auth_user_id'
  `);
  if (!coluna.length) {
    throw new Error(
      'A migration 0023 ainda não foi aplicada. Rode antes:\n' +
        '  node scripts/apply-sql-file.mjs supabase/migrations/20261219000000_0023_supabase_auth_permissoes.sql',
    );
  }

  const { rows: existentes } = await client.query(
    'SELECT id_user, cargo, auth_user_id FROM analytics.ctl_usuario WHERE lower(email) = $1',
    [email],
  );
  const existente = existentes[0];
  if (existente && existente.cargo !== 'PLATFORM') {
    throw new Error(`Já existe usuário com este e-mail (${existente.cargo}).`);
  }
  if (existente?.auth_user_id) {
    console.log(`Nada a fazer: ${email} já tem acesso no Supabase Auth.`);
    console.log('Se esqueceu a senha, use "Esqueci a senha" na tela de login.');
    process.exit(0);
  }

  const { data, error } = await admin.createUser({
    email,
    password: senha,
    email_confirm: true,
    user_metadata: { nome },
  });
  if (error || !data.user) {
    throw new Error(
      `Supabase Auth recusou criar o acesso: ${error?.message ?? 'sem resposta'}.\n` +
        'Se o e-mail já existe em Authentication → Users, apague-o lá e rode de novo.',
    );
  }
  authUserIdCriado = data.user.id;

  await client.query('BEGIN');
  if (existente) {
    await client.query(
      `UPDATE analytics.ctl_usuario
       SET auth_user_id = $2, ativo = TRUE, deve_trocar_senha = FALSE, alterado_em = now()
       WHERE id_user = $1`,
      [existente.id_user, authUserIdCriado],
    );
    await client.query('COMMIT');
    console.log(`Operador PLATFORM ${email} (${existente.id_user}) vinculado ao Supabase Auth.`);
  } else {
    await client.query(`
      INSERT INTO analytics.dim_empresa
        (id_empresa, nome_fantasia, plano_assinatura, data_onboarding, status_assinatura)
      VALUES ('glazia-platform', 'Glazia Platform', 'PRO', CURRENT_DATE, 'ativa')
      ON CONFLICT (id_empresa) DO NOTHING
    `);
    const idUser = `user-platform-${randomUUID().slice(0, 8)}`;
    await client.query(
      `INSERT INTO analytics.ctl_usuario
         (id_user, id_empresa, email, auth_user_id, nome_completo, cargo, ativo, deve_trocar_senha)
       VALUES ($1, 'glazia-platform', $2, $3, $4, 'PLATFORM', TRUE, FALSE)`,
      [idUser, email, authUserIdCriado, nome],
    );
    await client.query(
      `INSERT INTO analytics.dim_usuario
         (id_user, id_empresa, cargo, nome_completo, email, ativo)
       VALUES ($1, 'glazia-platform', 'PLATFORM', $2, $3, TRUE)`,
      [idUser, nome, email],
    );
    await client.query('COMMIT');
    console.log(`Operador PLATFORM criado: ${email} (${idUser}).`);
  }
  console.log('Entre pela rota /ops do Glazia com esse e-mail e a senha de OPS_SENHA.');
} catch (err) {
  await client.query('ROLLBACK').catch(() => undefined);
  if (authUserIdCriado) {
    await admin.deleteUser(authUserIdCriado).catch(() => undefined);
  }
  console.error(`Nada foi gravado: ${err.message}`);
  process.exitCode = 1;
} finally {
  await client.end();
}
