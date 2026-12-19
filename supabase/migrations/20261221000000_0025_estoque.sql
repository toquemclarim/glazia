-- =============================================================================
-- Estoque de material por item, ao custo de compra.
--
-- 1. dim_empresa.metodo_estoque: como a saída do estoque é calculada.
--    MEDIO = preço médio; PEPS = primeiro que entra, primeiro que sai.
--    NULL = o Diretor ainda não escolheu (o sistema usa o preço médio).
--    Trocar o método só vale para as saídas seguintes.
--
-- 2. fato_custos_operacionais.natureza: o que o custo faz na análise e no caixa.
--    NULL            = custo comum: entra na análise do mês e sai do caixa.
--    COMPRA_ESTOQUE  = compra para o estoque: sai do caixa, NÃO entra na análise.
--    CONSUMO_ESTOQUE = material do estoque usado numa venda: entra na análise
--                      (custo da venda), NÃO sai do caixa (já saiu na compra).
--    PERDA_ESTOQUE   = falta apurada na contagem: entra na análise, não sai do caixa.
--
-- 3. estoque_lote: cada compra (ou estoque inicial) que entra no estoque, com a
--    quantidade e o valor pagos e o saldo que ainda resta.
--
-- 4. estoque_movimento: cada saída (uso em venda ou perda na contagem), com o
--    detalhe por lote para devolver ao estoque se a venda for editada ou excluída.
--
-- Idempotente.
-- =============================================================================

-- 1. Método --------------------------------------------------------------------
ALTER TABLE analytics.dim_empresa
  ADD COLUMN IF NOT EXISTS metodo_estoque text;

ALTER TABLE analytics.dim_empresa
  DROP CONSTRAINT IF EXISTS dim_empresa_metodo_estoque_chk;
ALTER TABLE analytics.dim_empresa
  ADD CONSTRAINT dim_empresa_metodo_estoque_chk
  CHECK (metodo_estoque IS NULL OR metodo_estoque IN ('MEDIO', 'PEPS'));

COMMENT ON COLUMN analytics.dim_empresa.metodo_estoque IS
  'Saída do estoque: MEDIO (preço médio) ou PEPS. NULL = ainda não escolhido (usa MEDIO).';

-- 2. Natureza do custo -----------------------------------------------------------
ALTER TABLE analytics.fato_custos_operacionais
  ADD COLUMN IF NOT EXISTS natureza text;

ALTER TABLE analytics.fato_custos_operacionais
  DROP CONSTRAINT IF EXISTS fato_custos_natureza_chk;
ALTER TABLE analytics.fato_custos_operacionais
  ADD CONSTRAINT fato_custos_natureza_chk
  CHECK (
    natureza IS NULL
    OR natureza IN ('COMPRA_ESTOQUE', 'CONSUMO_ESTOQUE', 'PERDA_ESTOQUE')
  );

COMMENT ON COLUMN analytics.fato_custos_operacionais.natureza IS
  'NULL = custo comum (análise + caixa). COMPRA_ESTOQUE = só caixa. CONSUMO_ESTOQUE e PERDA_ESTOQUE = só análise.';

-- 3. Lotes -----------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS analytics.estoque_lote (
  id_lote             text PRIMARY KEY,
  id_empresa          text NOT NULL REFERENCES analytics.dim_empresa(id_empresa) ON UPDATE CASCADE,
  id_custo_catalogo   integer NOT NULL,
  origem              text NOT NULL,
  id_custo            text REFERENCES analytics.fato_custos_operacionais(id_custo)
                        ON UPDATE CASCADE ON DELETE RESTRICT,
  data_entrada        date NOT NULL,
  quantidade_entrada  numeric(14,4) NOT NULL,
  valor_entrada       numeric(14,2) NOT NULL,
  quantidade_saldo    numeric(14,4) NOT NULL,
  valor_saldo         numeric(14,2) NOT NULL,
  id_usuario_criacao  text,
  criado_em           timestamptz NOT NULL DEFAULT now(),
  alterado_em         timestamptz,
  CONSTRAINT estoque_lote_origem_chk CHECK (origem IN ('COMPRA', 'ESTOQUE_INICIAL')),
  CONSTRAINT estoque_lote_entrada_chk CHECK (quantidade_entrada > 0 AND valor_entrada >= 0),
  CONSTRAINT estoque_lote_saldo_chk CHECK (
    quantidade_saldo >= 0
    AND valor_saldo >= 0
    AND quantidade_saldo <= quantidade_entrada
    AND valor_saldo <= valor_entrada
  ),
  CONSTRAINT estoque_lote_compra_chk CHECK (origem <> 'COMPRA' OR id_custo IS NOT NULL)
);

COMMENT ON TABLE analytics.estoque_lote IS
  'Cada entrada no estoque (compra ou estoque inicial) com o saldo que ainda resta. Grain = 1 entrada.';
COMMENT ON COLUMN analytics.estoque_lote.id_custo_catalogo IS
  'Item do catálogo de custos (dt_catalogo.ctl_custos.id_custo).';
COMMENT ON COLUMN analytics.estoque_lote.id_custo IS
  'Compra que originou o lote. NULL no estoque inicial (material que já era da empresa).';

CREATE INDEX IF NOT EXISTS estoque_lote_item_idx
  ON analytics.estoque_lote (id_empresa, id_custo_catalogo, data_entrada, criado_em);
CREATE UNIQUE INDEX IF NOT EXISTS estoque_lote_custo_uk
  ON analytics.estoque_lote (id_custo)
  WHERE id_custo IS NOT NULL;

-- 4. Movimentos de saída ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS analytics.estoque_movimento (
  id_movimento        text PRIMARY KEY,
  id_empresa          text NOT NULL REFERENCES analytics.dim_empresa(id_empresa) ON UPDATE CASCADE,
  id_custo_catalogo   integer NOT NULL,
  tipo                text NOT NULL,
  metodo              text NOT NULL,
  data_movimento      date NOT NULL,
  quantidade          numeric(14,4) NOT NULL,
  valor               numeric(14,2) NOT NULL,
  id_venda            text REFERENCES analytics.fato_venda(id_venda) ON UPDATE CASCADE,
  id_venda_item       text,
  -- RESTRICT: apagar o custo sem devolver o material ao estoque é um erro.
  id_custo            text NOT NULL REFERENCES analytics.fato_custos_operacionais(id_custo)
                        ON UPDATE CASCADE ON DELETE RESTRICT,
  detalhe             jsonb NOT NULL,
  id_usuario_criacao  text,
  criado_em           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT estoque_mov_tipo_chk CHECK (tipo IN ('CONSUMO_VENDA', 'PERDA_CONTAGEM')),
  CONSTRAINT estoque_mov_metodo_chk CHECK (metodo IN ('MEDIO', 'PEPS')),
  CONSTRAINT estoque_mov_valores_chk CHECK (quantidade > 0 AND valor >= 0)
);

COMMENT ON TABLE analytics.estoque_movimento IS
  'Saídas do estoque. detalhe = [{idLote, quantidade, valor}] para devolver ao estoque.';

CREATE INDEX IF NOT EXISTS estoque_mov_item_idx
  ON analytics.estoque_movimento (id_empresa, id_custo_catalogo, data_movimento DESC);
CREATE INDEX IF NOT EXISTS estoque_mov_venda_idx
  ON analytics.estoque_movimento (id_venda)
  WHERE id_venda IS NOT NULL;

-- 5. Mesmo fechamento das demais tabelas (0022) -------------------------------------
ALTER TABLE analytics.estoque_lote ENABLE ROW LEVEL SECURITY;
ALTER TABLE analytics.estoque_lote FORCE ROW LEVEL SECURITY;
ALTER TABLE analytics.estoque_movimento ENABLE ROW LEVEL SECURITY;
ALTER TABLE analytics.estoque_movimento FORCE ROW LEVEL SECURITY;
REVOKE ALL ON analytics.estoque_lote FROM anon, authenticated;
REVOKE ALL ON analytics.estoque_movimento FROM anon, authenticated;
