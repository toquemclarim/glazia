import {
  aplicarSaldoCorrido,
  classificarCategoria,
  diasDeAtraso,
  limitarJanela,
  montarEvento,
  montarSerie,
  resumirJanela,
  saldoAntesDe,
  totaisPorCategoria,
  type LinhaFluxoBruta,
} from './linha-tempo-caixa';

function linha(p: Partial<LinhaFluxoBruta>): LinhaFluxoBruta {
  return {
    id_transacao: 'flx_1',
    tipo_movimentacao: 'SAIDA',
    data_pagamento: '2026-12-12',
    data_vencimento: '2026-12-12',
    data_competencia: null,
    valor: 0,
    descricao: null,
    metodo_pagamento: null,
    criado_em: '2026-12-12T15:00:00.000Z',
    registrado_em: null,
    lancado_por: null,
    plano_categoria: null,
    plano_subcategoria: null,
    id_venda: null,
    data_venda: null,
    venda_observacao: null,
    cliente: null,
    id_custo_operacional: null,
    custo_observacao: null,
    custo_tipo: null,
    custo_linha: null,
    custo_quantidade: null,
    custo_valor_unitario: null,
    custo_natureza: null,
    custo_data_nf: null,
    custo_id_venda: null,
    custo_cliente: null,
    custo_data_venda: null,
    id_despesa_fixa: null,
    despesa_descricao: null,
    despesa_observacao: null,
    pagamento_observacao: null,
    pagamento_competencia: null,
    ...p,
  };
}

describe('linha do tempo do caixa', () => {
  it('série tem um ponto por dia, inclusive dias sem movimento', () => {
    const serie = montarSerie(60000, '2026-12-10', '2026-12-13', [
      { dia: '2026-12-10', entradas: 1000, saidas: 0, qtd: 1 },
      { dia: '2026-12-12', entradas: 0, saidas: 2200, qtd: 2 },
    ]);
    expect(serie.map((p) => p.data)).toEqual([
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
      '2026-12-13',
    ]);
    expect(serie.map((p) => p.saldo)).toEqual([61000, 61000, 58800, 58800]);
    expect(serie[1].qtd).toBe(0);
  });

  it('série atravessa a virada do mês e do ano', () => {
    const serie = montarSerie(0, '2026-12-30', '2027-01-02', []);
    expect(serie.map((p) => p.data)).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ]);
  });

  it('saldo corrido: cada fato tem o saldo antes e depois', () => {
    const r = aplicarSaldoCorrido(60000, [
      { delta: -200 },
      { delta: -1000 },
      { delta: 0.1 },
      { delta: 0.2 },
    ]);
    expect(r.map((e) => [e.saldoAntes, e.saldoDepois])).toEqual([
      [60000, 59800],
      [59800, 58800],
      [58800, 58800.1],
      [58800.1, 58800.3],
    ]);
  });

  it('janela abre com o saldo do fim do dia anterior', () => {
    const serie = montarSerie(10000, '2026-11-01', '2026-12-31', [
      { dia: '2026-11-15', entradas: 5000, saidas: 0, qtd: 1 },
      { dia: '2026-11-30', entradas: 0, saidas: 2000, qtd: 1 },
      { dia: '2026-12-05', entradas: 0, saidas: 200, qtd: 1 },
    ]);
    expect(saldoAntesDe(10000, serie, '2026-11-01')).toBe(10000);
    expect(saldoAntesDe(10000, serie, '2026-12-01')).toBe(13000);
    const dez = resumirJanela(10000, serie, '2026-12-01', '2026-12-31');
    expect(dez).toMatchObject({
      saldoAbertura: 13000,
      saldoFechamento: 12800,
      entradas: 0,
      saidas: 200,
      variacao: -200,
    });
  });

  it('fim de um mês fechado = saldo inicial + entradas − saídas desde o início (Posição de caixa)', () => {
    const totais = [
      { dia: '2026-10-03', entradas: 8000, saidas: 1500, qtd: 3 },
      { dia: '2026-10-20', entradas: 0, saidas: 2500.55, qtd: 1 },
      { dia: '2026-11-02', entradas: 1200, saidas: 300, qtd: 2 },
    ];
    const serie = montarSerie(50000, '2026-10-01', '2026-11-30', totais);
    const out = resumirJanela(50000, serie, '2026-10-01', '2026-10-31');
    expect(out.saldoFechamento).toBe(
      Math.round((50000 + 8000 - 1500 - 2500.55) * 100) / 100,
    );
  });

  it('classifica a origem de cada linha do fluxo', () => {
    expect(
      classificarCategoria(
        linha({ tipo_movimentacao: 'ENTRADA', id_venda: 'vnd_1' }),
      ),
    ).toBe('RECEBIMENTO_VENDA');
    expect(classificarCategoria(linha({ tipo_movimentacao: 'receita' }))).toBe(
      'OUTRA_ENTRADA',
    );
    expect(classificarCategoria(linha({ id_custo_operacional: 'cst_1' }))).toBe(
      'CUSTO_VARIAVEL',
    );
    expect(
      classificarCategoria(
        linha({
          id_custo_operacional: 'cst_1',
          custo_natureza: 'COMPRA_ESTOQUE',
        }),
      ),
    ).toBe('COMPRA_ESTOQUE');
    expect(classificarCategoria(linha({ id_despesa_fixa: 'df_1' }))).toBe(
      'DESPESA_FIXA',
    );
    expect(classificarCategoria(linha({}))).toBe('OUTRA_SAIDA');
  });

  it('custo lançado mostra descrição, observação e quem lançou', () => {
    const e = montarEvento(
      linha({
        valor: 200,
        id_custo_operacional: 'cst_1',
        custo_observacao: 'Almoço | obs:Equipe da obra Silva | cat_custo:12',
        custo_tipo: 'Alimentação',
        lancado_por: 'Ana Souza',
      }),
    );
    expect(e).toMatchObject({
      direcao: 'SAIDA',
      valor: 200,
      delta: -200,
      categoria: 'CUSTO_VARIAVEL',
      titulo: 'Almoço',
      observacao: 'Equipe da obra Silva',
      lancadoPor: 'Ana Souza',
      origem: { tipo: 'CUSTO', id: 'cst_1' },
    });
    expect(e.detalhes).toContainEqual({
      rotulo: 'Tipo de custo',
      valor: 'Alimentação',
    });
  });

  it('recebimento de venda mostra o cliente, sem códigos internos', () => {
    const e = montarEvento(
      linha({
        tipo_movimentacao: 'ENTRADA',
        valor: 1500,
        id_venda: 'vnd_abc',
        descricao: 'Venda vnd_abc',
        cliente: 'Maria',
      }),
    );
    expect(e.titulo).toBe('Recebimento — Maria');
    expect(e.delta).toBe(1500);
    expect(e.cliente).toBe('Maria');
  });

  it('despesa fixa usa a observação do pagamento', () => {
    const e = montarEvento(
      linha({
        valor: 3500,
        id_despesa_fixa: 'df_1',
        despesa_descricao: 'Aluguel',
        despesa_observacao: 'Contrato 2026',
        pagamento_observacao: 'Pago com atraso',
        pagamento_competencia: '2026-12-01',
      }),
    );
    expect(e).toMatchObject({
      titulo: 'Aluguel',
      observacao: 'Pago com atraso',
      categoria: 'DESPESA_FIXA',
    });
    expect(e.detalhes).toContainEqual({
      rotulo: 'Competência',
      valor: '12/2026',
    });
  });

  it('despesa fixa paga depois do vencimento vira pagamento atrasado', () => {
    const e = montarEvento(
      linha({
        valor: 3500,
        id_despesa_fixa: 'df_1',
        despesa_descricao: 'Aluguel',
        data_vencimento: '2026-11-10',
        data_pagamento: '2026-12-03',
      }),
    );
    expect(e.titulo).toBe('Pagamento atrasado de Aluguel');
    expect(e.data).toBe('2026-12-03');
    expect(e.detalhes).toContainEqual({
      rotulo: 'Atraso',
      valor: 'Pago 23 dias depois do vencimento',
    });
  });

  it('despesa fixa paga no vencimento ou antes não é atrasada', () => {
    for (const data_pagamento of ['2026-11-10', '2026-11-05']) {
      const e = montarEvento(
        linha({
          id_despesa_fixa: 'df_1',
          despesa_descricao: 'Aluguel',
          data_vencimento: '2026-11-10',
          data_pagamento,
        }),
      );
      expect(e.titulo).toBe('Aluguel');
      expect(e.detalhes.some((d) => d.rotulo === 'Atraso')).toBe(false);
    }
  });

  it('conta dias de atraso', () => {
    expect(diasDeAtraso('2026-11-10', '2026-11-11')).toBe(1);
    expect(diasDeAtraso('2026-11-10', '2026-11-10')).toBe(0);
    expect(diasDeAtraso(null, '2026-11-10')).toBe(0);
  });

  it('soma por categoria na ordem fixa', () => {
    const r = totaisPorCategoria([
      { categoria: 'DESPESA_FIXA', delta: -100 },
      { categoria: 'RECEBIMENTO_VENDA', delta: 300 },
      { categoria: 'DESPESA_FIXA', delta: -50 },
    ]);
    expect(r).toEqual([
      expect.objectContaining({
        categoria: 'RECEBIMENTO_VENDA',
        total: 300,
        qtd: 1,
        direcao: 'ENTRADA',
      }),
      expect.objectContaining({
        categoria: 'DESPESA_FIXA',
        total: 150,
        qtd: 2,
        direcao: 'SAIDA',
      }),
    ]);
  });
});

describe('janela da linha do tempo', () => {
  const inicio = '2026-11-11';
  const hoje = '2026-12-19';

  it('recorta no início da análise e em hoje', () => {
    expect(
      limitarJanela({ de: '2026-10-01', ate: '2027-01-31' }, inicio, hoje),
    ).toEqual({ de: inicio, ate: hoje });
  });

  it('janela inteira antes do início vira o primeiro dia', () => {
    expect(
      limitarJanela({ de: '2026-10-01', ate: '2026-10-31' }, inicio, hoje),
    ).toEqual({ de: inicio, ate: inicio });
  });

  it('janela invertida é desvirada', () => {
    expect(
      limitarJanela({ de: '2026-12-10', ate: '2026-12-01' }, inicio, hoje),
    ).toEqual({ de: '2026-12-01', ate: '2026-12-10' });
  });
});
