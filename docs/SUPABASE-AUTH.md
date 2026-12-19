# Login pelo Supabase Auth + permissões por módulo

Fase 2. Backend (sessão A) e front (sessão B) prontos, ainda não publicados.
As migrations 0023 e 0024 já foram aplicadas no banco em 2026-12-19, então o
login do que está no ar hoje não funciona até o merge na `main`.

> O Render faz deploy automático a cada push na `main`. Não dê push do backend
> sozinho: mantenha num branch até o front da sessão B estar pronto.

## Como funciona

- **Supabase Auth cuida só da identidade**: login, senha, convite, recuperação
  de senha, sessão e refresh.
- **A API decide o resto**. Ela valida o `access_token` pelo JWKS do projeto
  (`/auth/v1/.well-known/jwks.json`, ES256), acha o usuário em
  `analytics.ctl_usuario` pelo `auth_user_id` e lê cargo, empresa e "ativo"
  **do banco**, nunca do token. Desativar alguém vale na próxima requisição.
- **Permissões**: grade cargo × módulo. O padrão está em
  `server/src/auth/permissoes.ts` e reproduz as regras antigas de cargo. O
  Diretor muda células, que ficam em `analytics.cfg_permissao`.
- O banco continua fechado para a Data API (RLS deny-all). O front nunca lê
  tabelas direto.

### Módulos e níveis

| Módulo | `ver` | `editar` | Padrão |
|---|---|---|---|
| `vendas` | lista e detalhe | lançar, editar, excluir | ADM/VENDAS editar · SÓCIO ver |
| `custos` | custos operacionais e de estoque | lançar, editar, excluir | ADM/VENDAS editar |
| `clientes` | lista e detalhe | cadastrar, editar, (des)ativar | ADM/VENDAS editar |
| `custos_fixos` | cadastro de despesas fixas e histórico | criar, editar, remover | só Diretor |
| `caixa` | fluxo de caixa, contas a pagar/receber/vencer, próximos vencimentos | marcar pago/recebido, saldo inicial | SÓCIO ver |
| `analise` | resultado, rentabilidade, metas, painel de sócios, calendário de vendas | (não tem) | SÓCIO ver |
| `equipe` | lista da equipe | convidar, reenviar convite, (des)ativar | só Diretor |
| `exportar` | PDF/Excel (só no front) | (não tem) | todos, se o plano permitir |

Travas fixas:

- **Diretor tem tudo, sempre.** Não entra na matriz.
- **Só o Diretor vê e muda a matriz**, mesmo que outro cargo tenha `equipe:editar`.
- Quem não é Diretor não ativa nem desativa um Diretor.
- **Plano**: BASIC tira `exportar` de todo mundo, inclusive do Diretor. O
  limite de usuários do plano continua valendo no convite e na reativação.
- **PLATFORM** fica fora da matriz e só acessa `/platform/*`.
- Toda rota declara quem acessa (`@Permissao`, `@SomenteDiretor`,
  `@SomentePlatform`, `@Autenticado`, `@Public`). Rota sem declaração é negada,
  e um teste (`acesso.spec.ts`) falha se alguém esquecer.

Para ver qual regra cada rota exige, procure `@Permissao(` nos controllers.

## Pré-requisitos (painel do Supabase)

1. **SMTP próprio** (Resend, SES...) em Authentication → Emails → SMTP
   Settings. O SMTP padrão só manda para e-mails da equipe do projeto e tem
   limite muito baixo: os convites não chegariam.
2. **Site URL** e **Redirect URLs** em Authentication → URL Configuration.
   Os e-mails levam a três páginas do front: `/definir-senha` (convite e
   esqueci a senha), `/conta-confirmada` (confirmação do autocadastro) e
   `/conta` (troca de e-mail). O mais simples é liberar tudo do domínio:
   `https://<app>.vercel.app/**` e `http://localhost:5173/**`.
3. **Desligar o cadastro público**: Authentication → Sign In / Providers →
   "Allow new users to sign up" **desligado**. Quem cria usuários é a API
   (convite e autocadastro trial). Com o cadastro aberto, qualquer pessoa com a
   chave pública criaria contas no Auth (sem acesso ao Glazia, mas poluindo).
4. **Confirmar e-mail ligado**: Authentication → Sign In / Providers → Email →
   "Confirm email" **ligado**. Conta sem confirmação não consegue entrar.
5. **Validade dos links**: fica no padrão do Supabase, 1 hora, como dizem os
   e-mails. Convite vencido: Diretor usa "Reenviar convite" em Equipe.
6. **Templates em português** com a identidade do Glazia: ver
   [supabase/templates/README.md](../supabase/templates/README.md).

## Variáveis

API (`server/.env` e Render):

| Variável | Valor |
|---|---|
| `SUPABASE_URL` | `https://<ref>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | service_role ou secret key. Só no servidor. |
| `AUTH_REDIRECT_URL` | página do front que recebe o convite |

Saíram: `JWT_SECRET`, `JWT_EXPIRES_IN`, `AUTH_DEMO_USERS` (pode apagar do
Render).

Front (Vercel e `.env.local`):

| Variável | Valor |
|---|---|
| `VITE_SUPABASE_URL` | `https://<ref>.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | chave **publishable** (`sb_publishable_…`) ou anon. Nunca a service_role. |

## Ordem para ir ao ar

1. Pré-requisitos acima e as variáveis do front na Vercel.
2. ~~Aplicar as migrations~~ (feito em 2026-12-19):
   `node scripts/apply-sql-file.mjs supabase/migrations/20261219000000_0023_supabase_auth_permissoes.sql`
   e, em seguida, a do assistente de primeiro acesso:
   `node scripts/apply-sql-file.mjs supabase/migrations/20261220000000_0024_onboarding_custos_no_caixa.sql`.
   A 0024:
   - marca as empresas que já existem como configuradas;
   - cria uma saída paga no caixa para cada custo variável já lançado. O
     caixa dos meses passados cai pelo valor desses custos, e isso é a correção.
3. Vincular o operador PLATFORM que já existe ao Supabase Auth (com as
   variáveis novas em `server/.env`):
   ```powershell
   $env:OPS_SENHA = 'uma-senha-forte'
   node scripts/criar-operador-platform.mjs --email <email-do-ops>
   Remove-Item Env:OPS_SENHA
   ```
4. Variáveis novas no Render.
5. Merge do backend e do front juntos na `main`.
6. Entrar em `/ops` e recriar a BOBO: o Diretor recebe o convite por e-mail.

A migration apaga `ctl_usuario.senha_hash`: depois dela o login antigo não
funciona mais, mesmo com o backend antigo. Rode o passo 2 perto do passo 5.

## Contrato para o front (sessão B)

### Sessão

- Cliente `@supabase/supabase-js` com a chave publishable/anon.
- Login: `supabase.auth.signInWithPassword({ email, password })` e depois
  `GET /auth/me`.
- Toda chamada à API: `Authorization: Bearer <session.access_token>`, lido de
  `supabase.auth.getSession()` na hora (o supabase-js renova sozinho).
- `401` da API → `supabase.auth.signOut()` e volta para o login.
- Logout: `supabase.auth.signOut()`.
- Console Ops (`/ops`) usa o mesmo login.

### Autocadastro trial com confirmação de e-mail (decidido em 2026-12-18)

**Decisão do usuário:** quem cria a conta pela primeira vez (o Diretor, pelo
autocadastro trial) precisa confirmar o e-mail antes de entrar. Convidados
(equipe e Diretores criados pelo Ops) não recebem e-mail extra: aceitar o
convite já confirma o e-mail.

**Feito na sessão B:** `POST /auth/signup` cria o usuário sem confirmar e
dispara o e-mail pelo `/resend` do tipo `signup`, antes de gravar a empresa
(se o e-mail falha, desfaz o usuário e responde 503). Resposta
`{ ok, email, confirmacaoPendente: true }`. O teste de 14 dias começa no
primeiro acesso do Diretor (empresa em teste em que ninguém entrou ainda),
não no cadastro. A limpeza de cadastros nunca confirmados ainda não existe.

O plano original, para referência:

1. API, `AuthService.signup`: criar o usuário com `email_confirm: false`
   e disparar o e-mail **Confirm signup** do Supabase (template
   `supabase/templates/confirmar-cadastro.html`), com `emailRedirectTo`
   apontando para uma página do front (ex.: `/conta-confirmada`).
   Resposta: `{ ok, email, confirmacaoPendente: true }`.
2. Front, depois do cadastro: tela "Confira seu e-mail", com o endereço usado
   e um botão "Reenviar e-mail" (`supabase.auth.resend({ type: 'signup', email })`).
3. Front, login: se o Supabase responder "Email not confirmed", mostrar a
   mesma tela com o botão de reenviar, em vez de "senha incorreta".
4. Link do e-mail: volta ao front já com sessão; seguir para `/auth/me` e a
   home normalmente.
5. Trial: começar os 14 dias na confirmação, não no cadastro. Sugestão: a
   empresa nasce com `status_assinatura = 'pendente'` e vira `trial` no
   primeiro `/auth/me` confirmado. Empresa pendente há mais de 7 dias pode
   ser limpa (empresa, ctl_usuario e usuário do Auth).

**Testar primeiro, no projeto real (ainda pendente):** criar uma conta em
`/criar-conta` com um e-mail seu, com o cadastro público **desligado**, e
ver se o e-mail de confirmação chega. Caminho preferido: `admin.createUser`
(sem confirmar) + endpoint `/auth/v1/resend` do tipo `signup`. Se o Supabase
recusar o reenvio com o cadastro desligado, alternativa:
`admin.generateLink({ type: 'signup' })` e enviar o link pelo Resend com o
mesmo HTML (aí a API precisa de `RESEND_API_KEY`). Não religar o cadastro
público só para isso.

### Convite e senha

- Convite: o e-mail leva a `AUTH_REDIRECT_URL` já com sessão (o supabase-js
  lê o link sozinho; evento `SIGNED_IN`, tipo `invite`). A página pede a senha,
  chama `supabase.auth.updateUser({ password })` e depois
  `POST /conta/senha-definida`.
- `deveTrocarSenha: true` no `/me` = convidado que ainda não definiu a senha.
  Mandar para essa página (substitui o `/primeiro-acesso` com senha temporária).
- Esqueci a senha: `supabase.auth.resetPasswordForEmail(email, { redirectTo })`.
  O link volta com o evento `PASSWORD_RECOVERY`; mesma página, `updateUser`.
- Trocar senha na Conta: `supabase.auth.updateUser({ password })`.
- Trocar e-mail: `supabase.auth.updateUser({ email })`. O Supabase manda a
  confirmação; quando o token novo chega, a API atualiza o e-mail sozinha.

### O que mudou na API

Saíram: `POST /auth/login`, `PATCH /conta/senha`, `PATCH /conta/email`.

Mudaram:

- `GET /auth/me` (e `/me`, `/conta/perfil`): sem `accessToken`. Novos campos
  `permissoes` (`{ vendas: 'editar', caixa: 'ver', ... }`, já com o plano
  aplicado) e `podeConfigurarPermissoes`.
- `POST /equipe/usuarios`: sem `senhaTemporaria`. Resposta
  `{ usuario, conviteEnviadoPara }`. Cada usuário da lista tem `convitePendente`.
- `POST /platform/empresas`: sem `diretorSenhaTemporaria`. Resposta com
  `conviteEnviadoPara` no lugar de `senhaTemporaria`.
- `403` por permissão vem com `code: 'SEM_PERMISSAO'`.

Novas:

- `POST /conta/senha-definida`
- `POST /equipe/usuarios/:idUser/reenviar-convite`
- `GET /equipe/permissoes` →
  `{ cargos, modulos: [{ id, nome, niveis }], matriz, padrao, planoPermiteExportar }`
- `PUT /equipe/permissoes` com `{ matriz: { ADM: { vendas: 'ver' }, ... } }`
  (pode mandar só o que mudou) → mesma resposta do GET
- `POST /equipe/permissoes/restaurar-padrao`

### Trocar `cargo === ...` por permissões

Em `src/context/AppContext.tsx`, sugestão de equivalência:

| Hoje | Com permissões |
|---|---|
| `podeOperar` (ADM/DIRETOR/VENDAS) | `vendas === 'editar'` ou `custos === 'editar'` |
| `podeAnalisar` (DIRETOR/SOCIO) | `analise === 'ver'` |
| `podeGestaoFinanceira` (DIRETOR) | `custos_fixos !== 'nenhum'` |
| `podeGestaoEquipe` (DIRETOR) | `equipe !== 'nenhum'` |
| `podeExportar` (plano) | `exportar === 'ver'` |
| `podePagar` em DespesasFixas | `caixa === 'editar'` |
| Saldo inicial (DIRETOR) | `caixa === 'editar'` |

Com a matriz, combinações novas passam a existir (ex.: Sócio com análise mas
sem caixa). As telas precisam esconder o que o usuário não acessa em vez de
mostrar o erro: por exemplo, a Análise sem os blocos de caixa quando
`caixa === 'nenhum'`.

Tela nova em Equipe (só para `podeConfigurarPermissoes`): grade cargo × módulo
montada a partir de `GET /equipe/permissoes`, com os níveis de cada módulo,
botão de salvar e "restaurar padrão". Mostrar `exportar` desabilitado quando
`planoPermiteExportar` for falso.

## Testes

- `cd server && npx jest`: regras padrão iguais às antigas, matriz, guard e
  "toda rota declara acesso".
- Ponta a ponta (fora do repo, como na recuperação): PGlite com todas as
  migrations, GoTrue falso servindo JWKS e a API admin, API compilada
  respondendo por HTTP. Cobre token inválido/vencido/de outro projeto,
  signup, convites, matriz, desativação na hora, plano, Ops e o script do
  operador.
