-- =============================================================================
-- 1. Assistente de primeiro acesso do Diretor.
--    dim_empresa.onboarding_concluido_em NULL = o Diretor ainda não passou pelo
--    assistente (fechamento, início da análise, capital inicial, equipe).
--    Empresas que já existem ficam marcadas como concluídas.
-- 2. Custos variáveis no caixa.
--    Cada linha de fato_custos_operacionais passa a ter uma saída paga em
--    fato_fluxo_caixa (id_custo_operacional), na data do custo. Antes o custo
--    entrava na DRE mas não descontava o caixa.
--    A FK com ON DELETE CASCADE apaga a saída junto com o custo.
--    A saída não leva id_venda: as consultas de recebimento da venda leem o
--    fluxo por id_venda e não podem somar saídas.
-- Idempotente.
-- =============================================================================

-- 1. Onboarding -------------------------------------------------------------------
-- A marcação das empresas existentes só roda quando a coluna nasce: reaplicar a
-- migration não pode dar como concluído o assistente de uma empresa nova.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'analytics'
      AND table_name = 'dim_empresa'
      AND column_name = 'onboarding_concluido_em'
  ) THEN
    ALTER TABLE analytics.dim_empresa ADD COLUMN onboarding_concluido_em timestamptz;
    UPDATE analytics.dim_empresa SET onboarding_concluido_em = now();
  END IF;
END $$;

COMMENT ON COLUMN analytics.dim_empresa.onboarding_concluido_em IS
  'Quando o Diretor concluiu o assistente de primeiro acesso. NULL = pendente.';

-- 2. Custos variáveis no caixa ----------------------------------------------------
INSERT INTO analytics.dim_plano_contas (id_conta, id_empresa, tipo_conta, categoria, subcategoria)
VALUES ('pc_custo_variavel', NULL, 'CUSTO VARIAVEL', 'Custos variáveis', 'Material, compras e serviços')
ON CONFLICT (id_conta) DO NOTHING;

ALTER TABLE analytics.fato_fluxo_caixa
  ADD COLUMN IF NOT EXISTS id_custo_operacional text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'fato_fluxo_custo_operacional_fk'
  ) THEN
    ALTER TABLE analytics.fato_fluxo_caixa
      ADD CONSTRAINT fato_fluxo_custo_operacional_fk
      FOREIGN KEY (id_custo_operacional)
      REFERENCES analytics.fato_custos_operacionais (id_custo)
      ON UPDATE CASCADE ON DELETE CASCADE;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS fato_fluxo_custo_operacional_uk
  ON analytics.fato_fluxo_caixa (id_custo_operacional)
  WHERE id_custo_operacional IS NOT NULL
    AND UPPER(status_financeiro) <> 'CANCELADO';

COMMENT ON COLUMN analytics.fato_fluxo_caixa.id_custo_operacional IS
  'Saída de caixa do custo variável (fato_custos_operacionais). Paga na data do custo.';

INSERT INTO analytics.fato_fluxo_caixa (
  id_transacao,
  id_empresa,
  tipo_movimentacao,
  id_plano_contas,
  data_vencimento,
  data_pagamento,
  valor_previsto,
  valor_realizado,
  status_financeiro,
  id_usuario_criacao,
  criado_em,
  origem,
  data_competencia,
  id_custo_operacional,
  descricao
)
SELECT
  'flx_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 18),
  c.id_empresa,
  'SAIDA',
  'pc_custo_variavel',
  d.dia,
  d.dia,
  c.valor_total_custo,
  c.valor_total_custo,
  'PAGO',
  'migration-0024',
  now(),
  'CUSTO_VARIAVEL',
  d.dia,
  c.id_custo,
  'Custo variável'
FROM analytics.fato_custos_operacionais c
CROSS JOIN LATERAL (
  SELECT COALESCE(c.data_emissao_nf, c.data_ocorrencia, c.criado_em::date) AS dia
) d
WHERE NOT EXISTS (
  SELECT 1
  FROM analytics.fato_fluxo_caixa f
  WHERE f.id_custo_operacional = c.id_custo
    AND UPPER(f.status_financeiro) <> 'CANCELADO'
);
