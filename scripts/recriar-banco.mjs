/**
 * Recria o banco do Glazia do zero num projeto Supabase VAZIO.
 * Aplica todas as migrations de supabase/migrations em ordem e confere o resultado.
 *
 * Uso (na raiz do repo):
 *   node scripts/recriar-banco.mjs
 *
 * Lê DATABASE_URL do ambiente ou de server/.env.
 * Recusa rodar se o schema analytics já existir, para nunca sobrescrever dados.
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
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

loadEnv(join(root, 'server', '.env'));
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL ausente. Crie server/.env ou exporte a variável.');
  process.exit(1);
}

const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url) || /sslmode=disable/.test(url);
const client = new Client({
  connectionString: url,
  ssl: local ? false : { rejectUnauthorized: false },
});

const migDir = join(root, 'supabase', 'migrations');
const arquivos = readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();

await client.connect();
try {
  const [{ existe }] = (
    await client.query(`SELECT to_regnamespace('analytics') IS NOT NULL AS existe`)
  ).rows;
  if (existe) {
    console.error(
      'O schema analytics já existe neste banco. Nada foi alterado.\n' +
        'Este script só roda em banco vazio. Para aplicar uma migration nova use:\n' +
        '  node scripts/apply-sql-file.mjs supabase/migrations/<arquivo>.sql',
    );
    process.exitCode = 1;
  } else {
    console.log(`Aplicando ${arquivos.length} migrations...`);
    for (const arquivo of arquivos) {
      const sql = readFileSync(join(migDir, arquivo), 'utf8');
      const t0 = Date.now();
      try {
        await client.query(sql);
        console.log(`  ok   ${arquivo} (${Date.now() - t0} ms)`);
      } catch (err) {
        console.error(`  FALHA ${arquivo}: ${err.message}`);
        if (err.detail) console.error(`        ${err.detail}`);
        console.error(
          '\nAs migrations anteriores ficaram aplicadas. Para recomeçar do zero, rode no SQL Editor:\n' +
            '  DROP SCHEMA IF EXISTS analytics, dt_catalogo CASCADE;\n' +
            'e execute este script de novo.',
        );
        process.exitCode = 1;
        break;
      }
    }

    if (!process.exitCode) {
      const { rows: [c] } = await client.query(`
        SELECT
          (SELECT count(*)::int FROM information_schema.tables WHERE table_schema = 'analytics') AS analytics,
          (SELECT count(*)::int FROM information_schema.tables WHERE table_schema = 'dt_catalogo') AS dt_catalogo,
          (SELECT count(*)::int FROM dt_catalogo.ctl_produtos) AS produtos,
          (SELECT count(*)::int FROM dt_catalogo.ctl_custos) AS custos,
          (SELECT count(*)::int FROM analytics.dim_plano_contas) AS plano_contas,
          (SELECT count(*)::int FROM pg_class k JOIN pg_namespace n ON n.oid = k.relnamespace
            WHERE n.nspname IN ('analytics', 'dt_catalogo') AND k.relkind = 'r'
              AND NOT k.relrowsecurity) AS tabelas_sem_rls
      `);
      console.log('\nConferência:');
      console.log(`  tabelas/views analytics ...... ${c.analytics} (esperado 21)`);
      console.log(`  tabelas/views dt_catalogo .... ${c.dt_catalogo} (esperado 16)`);
      console.log(`  produtos no catálogo ......... ${c.produtos} (esperado 5461)`);
      console.log(`  insumos no catálogo .......... ${c.custos} (esperado 5868)`);
      console.log(`  contas padrão ................ ${c.plano_contas} (esperado 13)`);
      console.log(`  tabelas sem RLS .............. ${c.tabelas_sem_rls} (esperado 0)`);
      const ok =
        c.analytics === 21 && c.dt_catalogo === 16 && c.produtos === 5461 &&
        c.custos === 5868 && c.plano_contas === 13 && c.tabelas_sem_rls === 0;
      console.log(ok ? '\nBanco recriado.' : '\nATENÇÃO: algum número diferiu do esperado.');
      if (!ok) process.exitCode = 1;
    }
  }
} finally {
  await client.end();
}
