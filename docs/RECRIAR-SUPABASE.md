# Recriar o banco do Glazia num projeto Supabase novo

O Glazia não usa Supabase Auth, Storage nem a Data API. A API NestJS conecta
direto no Postgres com `DATABASE_URL` e usa dois schemas:

- `analytics`: empresas, usuários, clientes, vendas, custos, custos fixos, fluxo de caixa
- `dt_catalogo`: catálogo compartilhado (linhas, produtos, cores, insumos)

Todo o schema e o catálogo estão em `supabase/migrations`. Aplicadas em ordem
num banco vazio, elas recriam o banco inteiro. Só os dados das empresas não
voltam: usuários, clientes, vendas e custos.

## 1. Criar o projeto

1. Crie um projeto novo no Supabase e guarde a senha do banco.
2. Em **Connect → Session pooler**, copie a URI (porta 5432, usuário
   `postgres.<ref>`). Use o pooler: o Render Free não tem IPv6.
3. Não adicione `analytics` nem `dt_catalogo` em **Settings → Data API →
   Exposed schemas**. O acesso é só pela API.

> A API precisa conectar com o usuário `postgres`. As tabelas têm
> `FORCE ROW LEVEL SECURITY` sem policies, e no Supabase só o `postgres`
> tem `BYPASSRLS`. Com outro papel, toda consulta volta vazia.

## 2. Configurar `server/.env`

Copie `server/.env.example` para `server/.env` e preencha `DATABASE_URL` com a
URI do passo 1, `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` (Project Settings →
API). Esse arquivo é ignorado pelo Git.

## 3. Recriar o schema e o catálogo

```powershell
node scripts/recriar-banco.mjs
```

O script aplica as migrations e confere o resultado: 21 tabelas e views em
`analytics`, 16 em `dt_catalogo`, 5461 produtos, 5868 insumos, 13 contas
padrão e nenhuma tabela sem RLS. Ele não roda se `analytics` já existir.

## 4. Criar o usuário de Ops (PLATFORM)

Em produção a API não cria usuários sozinha. O script cria o acesso no
Supabase Auth com a senha de `OPS_SENHA` e grava o usuário no banco. Se o
PLATFORM já existir no banco sem acesso no Supabase Auth, ele só vincula.

```powershell
$env:OPS_SENHA = 'uma-senha-forte'
node scripts/criar-operador-platform.mjs --email voce@dominio.com --nome "Seu Nome"
Remove-Item Env:OPS_SENHA
```

## 5. Apontar a API para o banco novo

1. No Render, serviço `glazia-api`, troque `DATABASE_URL` e faça o redeploy.
2. Confira `GET /api/v1/health/db`. A resposta tem que ser `"database": "connected"`.

## 6. Recadastrar o cliente

1. Entre em `/ops` com o usuário do passo 4.
2. Crie a empresa com o nome e o e-mail do diretor. Ele recebe um convite por
   e-mail e define a própria senha pelo link.
3. Se a empresa fecha o mês em outro dia, o diretor ajusta em **Conta →
   início do período**. A BOBO fecha no dia 11.

## 7. Custos fixos com início no passado

Ao cadastrar um custo fixo, a API só gera as parcelas de hoje em diante e as
do período atual e do próximo. Se o cliente recadastrar custos fixos com data
de início anterior, gere as parcelas que faltam:

```powershell
node scripts/apply-sql-file.mjs supabase/migrations/20261209020000_0020_parcelas_custo_fixo_periodo.sql
```

Pode rodar de novo sem duplicar nada: período que já tem parcela é ignorado.
As parcelas criadas entram como `VENCIDO`, e o diretor marca como pagas.

## Migration nova

Para aplicar uma migration nova num banco que já existe:

```powershell
node scripts/apply-sql-file.mjs supabase/migrations/<arquivo>.sql
```

Nunca mude o banco direto pelo painel sem criar a migration correspondente.
Foi isso que permitiu recriar este banco.
