/**
 * Cria o usuário PLATFORM (console Ops, dono do SaaS) num banco recém-criado.
 * Em produção a API nunca cria esse usuário sozinha.
 *
 * Uso (PowerShell, na raiz do repo):
 *   $env:OPS_SENHA = 'uma-senha-forte'
 *   node scripts/criar-operador-platform.mjs --email voce@dominio.com --nome "Seu Nome"
 *   Remove-Item Env:OPS_SENHA
 *
 * A senha vem só da variável OPS_SENHA (não fica no histórico do comando)
 * e é gravada como hash scrypt, no mesmo formato de server/src/auth/password.util.ts.
 */
import { randomBytes, scryptSync, randomUUID } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(root, 'server', 'package.json'));
const { Client } = require('pg');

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

/** Igual a hashPassword() da API: scrypt$saltHex$keyHex */
function hashPassword(plain) {
  const salt = randomBytes(16).toString('hex');
  const key = scryptSync(plain, salt, 64).toString('hex');
  return `scrypt$${salt}$${key}`;
}

loadEnv(join(root, 'server', '.env'));
const url = process.env.DATABASE_URL;
const email = arg('email')?.trim().toLowerCase();
const nome = arg('nome')?.trim() || 'Operações Glazia';
const senha = process.env.OPS_SENHA;

if (!url) {
  console.error('DATABASE_URL ausente. Crie server/.env ou exporte a variável.');
  process.exit(1);
}
if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
  console.error('Informe --email com um e-mail válido.');
  process.exit(1);
}
if (!senha || senha.length < 10) {
  console.error('Defina a variável OPS_SENHA com pelo menos 10 caracteres.');
  process.exit(1);
}

const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url) || /sslmode=disable/.test(url);
const client = new Client({
  connectionString: url,
  ssl: local ? false : { rejectUnauthorized: false },
});

await client.connect();
try {
  await client.query('BEGIN');
  const { rows: conflito } = await client.query(
    'SELECT id_user, cargo FROM analytics.ctl_usuario WHERE lower(email) = $1',
    [email],
  );
  if (conflito.length) {
    throw new Error(`Já existe usuário com este e-mail (${conflito[0].cargo}).`);
  }

  await client.query(`
    INSERT INTO analytics.dim_empresa
      (id_empresa, nome_fantasia, plano_assinatura, data_onboarding, status_assinatura)
    VALUES ('glazia-platform', 'Glazia Platform', 'PRO', CURRENT_DATE, 'ativa')
    ON CONFLICT (id_empresa) DO NOTHING
  `);

  const idUser = `user-platform-${randomUUID().slice(0, 8)}`;
  await client.query(
    `INSERT INTO analytics.ctl_usuario
       (id_user, id_empresa, email, senha_hash, nome_completo, cargo, ativo, deve_trocar_senha)
     VALUES ($1, 'glazia-platform', $2, $3, $4, 'PLATFORM', TRUE, FALSE)`,
    [idUser, email, hashPassword(senha), nome],
  );
  await client.query(
    `INSERT INTO analytics.dim_usuario
       (id_user, id_empresa, cargo, nome_completo, email, ativo)
     VALUES ($1, 'glazia-platform', 'PLATFORM', $2, $3, TRUE)`,
    [idUser, nome, email],
  );
  await client.query('COMMIT');
  console.log(`Operador PLATFORM criado: ${email} (${idUser}).`);
  console.log('Entre pela rota /ops do Glazia com esse e-mail e a senha de OPS_SENHA.');
} catch (err) {
  await client.query('ROLLBACK').catch(() => undefined);
  console.error(`Nada foi gravado: ${err.message}`);
  process.exitCode = 1;
} finally {
  await client.end();
}
