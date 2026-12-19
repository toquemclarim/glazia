-- =============================================================================
-- Login pelo Supabase Auth + permissões por módulo configuráveis pelo Diretor.
--
-- 1. ctl_usuario.auth_user_id liga o usuário do Glazia ao auth.users.id.
--    A senha passa a viver só no Supabase Auth: senha_hash sai da tabela.
--    (Sem FK para auth.users de propósito: o schema auth é do Supabase e a
--    API trata usuário sem vínculo como sem acesso.)
-- 2. analytics.cfg_permissao guarda o que o Diretor mudou na grade
--    cargo × módulo. Célula sem linha = padrão do código
--    (server/src/auth/permissoes.ts). DIRETOR e PLATFORM não entram.
-- 3. RLS deny-all na tabela nova, igual a todas as outras (0022).
-- Idempotente.
-- =============================================================================

-- 1. Vínculo com o Supabase Auth ---------------------------------------------------
ALTER TABLE analytics.ctl_usuario
  ADD COLUMN IF NOT EXISTS auth_user_id uuid;

CREATE UNIQUE INDEX IF NOT EXISTS ctl_usuario_auth_user_uk
  ON analytics.ctl_usuario (auth_user_id)
  WHERE auth_user_id IS NOT NULL;

COMMENT ON COLUMN analytics.ctl_usuario.auth_user_id IS
  'auth.users.id do Supabase Auth. NULL = usuário ainda sem acesso.';

ALTER TABLE analytics.ctl_usuario
  DROP COLUMN IF EXISTS senha_hash;

COMMENT ON TABLE analytics.ctl_usuario IS
  'Usuários do Glazia (empresa, cargo, ativo). A identidade e a senha ficam no Supabase Auth.';

COMMENT ON COLUMN analytics.ctl_usuario.deve_trocar_senha IS
  'TRUE enquanto o convidado não definiu a senha pelo link do convite.';

-- 2. Permissões por cargo ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS analytics.cfg_permissao (
  id_empresa   text NOT NULL
    REFERENCES analytics.dim_empresa (id_empresa)
    ON UPDATE CASCADE ON DELETE CASCADE,
  cargo        text NOT NULL,
  modulo       text NOT NULL,
  nivel        text NOT NULL,
  alterado_em  timestamptz NOT NULL DEFAULT now(),
  alterado_por text,
  PRIMARY KEY (id_empresa, cargo, modulo),
  CONSTRAINT cfg_permissao_cargo_chk
    CHECK (cargo IN ('ADM', 'SOCIO', 'VENDAS')),
  CONSTRAINT cfg_permissao_modulo_chk
    CHECK (modulo IN ('vendas', 'custos', 'clientes', 'custos_fixos',
                      'caixa', 'analise', 'equipe', 'exportar')),
  CONSTRAINT cfg_permissao_nivel_chk
    CHECK (nivel IN ('nenhum', 'ver', 'editar')),
  -- Análise e exportar são só leitura.
  CONSTRAINT cfg_permissao_leitura_chk
    CHECK (modulo NOT IN ('analise', 'exportar') OR nivel <> 'editar')
);

COMMENT ON TABLE analytics.cfg_permissao IS
  'Ajustes do Diretor na grade cargo × módulo. Sem linha = padrão do código.';

-- 3. Fechada para a Data API -------------------------------------------------------
ALTER TABLE analytics.cfg_permissao ENABLE ROW LEVEL SECURITY;
ALTER TABLE analytics.cfg_permissao FORCE ROW LEVEL SECURITY;
REVOKE ALL ON analytics.cfg_permissao FROM anon, authenticated;
