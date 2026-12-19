-- =============================================================================
-- Endurecimento pós-reconstrução do banco.
-- 1. RLS deny-all em TODAS as tabelas. A 0005 só cobriu as tabelas que já
--    existiam; as dimensões de dt_catalogo criadas na 0011 ficaram sem RLS.
-- 2. Views com security_invoker: quem consulta a view respeita as mesmas
--    permissões das tabelas.
-- 3. Plano de contas padrão nasce global (id_empresa NULL). Antes a primeira
--    empresa a lançar virava "dona" das contas usadas por todas as outras.
-- 4. Produtos do catálogo na dim_produto passam a ser globais pelo mesmo motivo.
-- Idempotente: pode rodar de novo sem efeito colateral.
-- =============================================================================

-- 1. RLS em todas as tabelas dos dois schemas -----------------------------------
DO $$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT schemaname, tablename
    FROM pg_tables
    WHERE schemaname IN ('analytics', 'dt_catalogo')
  LOOP
    EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', t.schemaname, t.tablename);
    EXECUTE format('ALTER TABLE %I.%I FORCE ROW LEVEL SECURITY', t.schemaname, t.tablename);
  END LOOP;
END $$;

REVOKE ALL ON ALL TABLES IN SCHEMA analytics FROM anon, authenticated;
REVOKE ALL ON ALL TABLES IN SCHEMA dt_catalogo FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA analytics FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA dt_catalogo FROM anon, authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA analytics FROM anon, authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA dt_catalogo FROM anon, authenticated;
REVOKE USAGE ON SCHEMA analytics FROM anon, authenticated;
REVOKE USAGE ON SCHEMA dt_catalogo FROM anon, authenticated;

-- Tabelas criadas no futuro também nascem fechadas.
ALTER DEFAULT PRIVILEGES IN SCHEMA analytics REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA dt_catalogo REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA analytics REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA dt_catalogo REVOKE ALL ON SEQUENCES FROM anon, authenticated;

-- 2. Views ----------------------------------------------------------------------
DO $$
DECLARE
  v record;
BEGIN
  FOR v IN
    SELECT schemaname, viewname
    FROM pg_views
    WHERE schemaname IN ('analytics', 'dt_catalogo')
  LOOP
    EXECUTE format('ALTER VIEW %I.%I SET (security_invoker = true)', v.schemaname, v.viewname);
  END LOOP;
END $$;

-- 3. Plano de contas padrão (espelha server/src/despesas-fixas/categorias.ts) ----
INSERT INTO analytics.dim_plano_contas (id_conta, id_empresa, tipo_conta, categoria, subcategoria) VALUES
  ('pc_receita_vendas',  NULL, 'RECEITA',      'Vendas',         'Recebimento de vendas'),
  ('pc_df_estrutura',    NULL, 'DESPESA FIXA', 'Estrutura',      'Aluguel, condomínio e IPTU'),
  ('pc_df_folha',        NULL, 'DESPESA FIXA', 'Pessoal',        'Salários, encargos e pró-labore'),
  ('pc_df_veiculo',      NULL, 'DESPESA FIXA', 'Frota',          'Financiamento, IPVA e custos fixos de veículo'),
  ('pc_df_seguranca',    NULL, 'DESPESA FIXA', 'Segurança',      'Alarme, monitoramento e vigilância'),
  ('pc_df_alimentacao',  NULL, 'DESPESA FIXA', 'Pessoal',        'Refeições e vale-alimentação'),
  ('pc_df_estoque',      NULL, 'DESPESA FIXA', 'Operação',       'Manutenção mínima de estoque'),
  ('pc_df_utilidades',   NULL, 'DESPESA FIXA', 'Infraestrutura', 'Energia, água, internet e gás'),
  ('pc_df_software',     NULL, 'DESPESA FIXA', 'Tecnologia',     'Assinaturas e sistemas recorrentes'),
  ('pc_df_seguros',      NULL, 'DESPESA FIXA', 'Proteção',       'Patrimonial, frota e responsabilidade'),
  ('pc_df_financeiro',   NULL, 'DESPESA FIXA', 'Financeiro',     'Empréstimos e taxas bancárias fixas'),
  ('pc_df_marketing',    NULL, 'DESPESA FIXA', 'Comercial',      'Anúncios e ações recorrentes'),
  ('pc_df_outros',       NULL, 'DESPESA FIXA', 'Outros',         'Demais despesas recorrentes')
ON CONFLICT (id_conta) DO UPDATE SET id_empresa = NULL;

-- 4. Produtos do catálogo são compartilhados ------------------------------------
UPDATE analytics.dim_produto
SET id_empresa = NULL
WHERE (id_produto LIKE 'ctl\_%' OR id_produto LIKE 'custo\_cat\_%')
  AND id_empresa IS NOT NULL;
