-- Parcelas passadas que a DRE passa a ler, sem alterar as que já existem.
-- Só despesa ainda ativa. O valor gravado é o valor_mensal de hoje, uma vez.
-- Período já ocupado por qualquer parcela (inclusive cancelada) não é recriado.

INSERT INTO analytics.fato_fluxo_caixa (
  id_transacao,
  id_empresa,
  tipo_movimentacao,
  id_plano_contas,
  id_projeto,
  data_vencimento,
  data_pagamento,
  valor_previsto,
  valor_realizado,
  metodo_pagamento,
  status_financeiro,
  id_usuario_criacao,
  criado_em,
  id_usuario_alteracao,
  alterado_em,
  origem,
  data_competencia,
  id_despesa_fixa,
  id_venda,
  descricao
)
SELECT
  'flx_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 18),
  c.id_empresa,
  'SAIDA',
  c.id_plano_contas,
  NULL,
  c.vencimento,
  NULL,
  c.valor_mensal,
  NULL,
  NULL,
  'VENCIDO',
  'system-backfill-periodo',
  now(),
  NULL,
  NULL,
  'RECORRENCIA',
  c.vencimento,
  c.id_despesa_fixa,
  NULL,
  c.descricao
FROM (
  SELECT
    d.id_empresa,
    d.id_plano_contas,
    d.id_despesa_fixa,
    d.descricao,
    d.valor_mensal,
    d.data_inicio,
    d.data_fim,
    make_date(ano.y, mes.m, LEAST(GREATEST(d.dia_vencimento, 1), 28)) AS vencimento,
    LEAST(GREATEST(e.dia_inicio_periodo, 1), 28) AS dia_corte
  FROM analytics.cad_despesa_fixa d
  JOIN analytics.dim_empresa e ON e.id_empresa = d.id_empresa
  CROSS JOIN LATERAL generate_series(
    EXTRACT(YEAR FROM d.data_inicio)::int,
    EXTRACT(YEAR FROM CURRENT_DATE)::int
  ) AS ano(y)
  CROSS JOIN LATERAL generate_series(1, 12) AS mes(m)
  WHERE COALESCE(d.ativo, TRUE) = TRUE
    AND make_date(ano.y, mes.m, 1) >= date_trunc('month', d.data_inicio)::date
    AND make_date(ano.y, mes.m, 1) <= date_trunc('month', CURRENT_DATE)::date
) c
WHERE c.vencimento >= c.data_inicio
  AND (c.data_fim IS NULL OR c.vencimento <= c.data_fim)
  AND c.vencimento < CURRENT_DATE
  AND NOT EXISTS (
    SELECT 1
    FROM analytics.fato_fluxo_caixa f
    WHERE f.id_empresa = c.id_empresa
      AND f.id_despesa_fixa = c.id_despesa_fixa
      AND f.data_vencimento >= (
        CASE
          WHEN EXTRACT(DAY FROM c.vencimento)::int >= c.dia_corte
            THEN make_date(
              EXTRACT(YEAR FROM c.vencimento)::int,
              EXTRACT(MONTH FROM c.vencimento)::int,
              c.dia_corte
            )
          ELSE (
            make_date(
              EXTRACT(YEAR FROM c.vencimento)::int,
              EXTRACT(MONTH FROM c.vencimento)::int,
              c.dia_corte
            ) - INTERVAL '1 month'
          )::date
        END
      )
      AND f.data_vencimento < (
        CASE
          WHEN EXTRACT(DAY FROM c.vencimento)::int >= c.dia_corte
            THEN make_date(
              EXTRACT(YEAR FROM c.vencimento)::int,
              EXTRACT(MONTH FROM c.vencimento)::int,
              c.dia_corte
            )
          ELSE (
            make_date(
              EXTRACT(YEAR FROM c.vencimento)::int,
              EXTRACT(MONTH FROM c.vencimento)::int,
              c.dia_corte
            ) - INTERVAL '1 month'
          )::date
        END
      ) + INTERVAL '1 month'
  );
