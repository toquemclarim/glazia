-- Empresas que fechavam do dia 10 ao dia 9 passam a fechar do dia 11 ao dia 10.
UPDATE analytics.dim_empresa
SET dia_inicio_periodo = 11,
    alterado_em = now()
WHERE dia_inicio_periodo = 10;
