# Templates de e-mail do Supabase Auth

E-mails do login (convite, redefinição de senha, troca de e-mail) com a
identidade do Glazia. Ficam no painel do Supabase, não no código: para mudar,
edite o HTML aqui e cole de novo.

## Onde colar

No Supabase: **Authentication → Emails → Templates**. Para cada um, cole o
assunto e troque todo o corpo pelo HTML do arquivo.

| Template no Supabase | Assunto | Arquivo |
|---|---|---|
| Invite user | `Seu convite para o Glazia chegou` | `convite.html` |
| Reset password | `Redefina sua senha do Glazia` | `redefinir-senha.html` |
| Change email address | `Confirme seu novo e-mail no Glazia` | `troca-email.html` |
| Confirm signup | `Confirme seu e-mail no Glazia` | `confirmar-cadastro.html` |

"Confirm signup" é para quem cria a conta pelo autocadastro trial (o
Diretor). Ele passa a ser enviado quando a sessão B estiver no ar (ver
[docs/SUPABASE-AUTH.md](../../docs/SUPABASE-AUTH.md)); até lá o autocadastro
cria o acesso já confirmado. Convidados não recebem: aceitar o convite já
confirma o e-mail. "Magic link" não é usado.

## Validade do link

Os textos dizem que o link vale por **1 hora**, que é o padrão do Supabase
(Email OTP Expiration = `3600` segundos). Se o convite vencer, o Diretor
usa **Reenviar convite** em Equipe. Se um dia mudar esse valor, mude também o
texto de `convite.html`, `redefinir-senha.html` e `confirmar-cadastro.html`.

## Variáveis

- `{{ .ConfirmationURL }}`: o link do botão. Não remova.
- `{{ .Email }}` e `{{ .NewEmail }}`: e-mail atual e novo.
- `{{ .Data.nome }}`, `{{ .Data.empresa }}`, `{{ .Data.cargo }}`,
  `{{ .Data.convidadoPor }}`: enviados pela API no convite
  (`server/src/auth/supabase-auth.service.ts`). Se faltarem (convite feito
  pelo painel do Supabase, por exemplo), o texto se ajusta e o quadro de
  empresa e cargo some.

## Imagens

O logo vem de `https://www.glazia.com.br/logo-full-on-dark.png` (pasta
`public/` do front). Se o arquivo mudar de nome ou o domínio mudar, atualize
o `src` no topo dos três arquivos.
