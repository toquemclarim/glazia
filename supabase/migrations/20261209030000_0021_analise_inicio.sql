-- Corte de leitura por empresa. Nulo = a análise vê o histórico inteiro.
-- saldo_caixa_inicial nulo = a diretora ainda não informou o ponto de partida.

ALTER TABLE analytics.dim_empresa
  ADD COLUMN IF NOT EXISTS analise_inicio date,
  ADD COLUMN IF NOT EXISTS saldo_caixa_inicial numeric(14,2);

COMMENT ON COLUMN analytics.dim_empresa.analise_inicio IS
  'Primeiro dia visível na análise. Venda ou vencimento anterior fica no banco e some das telas.';

COMMENT ON COLUMN analytics.dim_empresa.saldo_caixa_inicial IS
  'Dinheiro em caixa na abertura de analise_inicio. Não é venda nem recebimento.';

-- Só a BOBO Esquadrias. Outro ambiente, sem essa empresa, não grava o corte.
DO $$
DECLARE
  n int;
BEGIN
  SELECT count(*) INTO n
  FROM analytics.dim_empresa
  WHERE id_empresa = 'empresa-bobo-esquadrias-e-vidracaria'
    AND nome_fantasia ILIKE 'BOBO%';

  IF n = 1 THEN
    UPDATE analytics.dim_empresa
    SET analise_inicio = DATE '2026-11-11',
        alterado_em = now()
    WHERE id_empresa = 'empresa-bobo-esquadrias-e-vidracaria'
      AND analise_inicio IS NULL;
  ELSIF n > 1 THEN
    RAISE EXCEPTION 'Corte da análise: mais de uma empresa BOBO (%).', n;
  END IF;
END $$;
