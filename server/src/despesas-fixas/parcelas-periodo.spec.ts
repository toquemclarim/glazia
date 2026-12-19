import {
  datasParaRegerar,
  parcelaEmDuvida,
  periodoDoVencimento,
  planoRetroativo,
} from './despesas-fixas.service';

const parcela = (data_vencimento: string, status_financeiro: string) => ({
  id_transacao: `flx_${data_vencimento}`,
  data_vencimento,
  status_financeiro,
  valor_previsto: 4306,
});

describe('período de um vencimento', () => {
  it('fechamento no dia 11: do dia 11 até o dia 10 do mês seguinte', () => {
    expect(periodoDoVencimento('2026-12-10', 11)).toBe('2026-11');
    expect(periodoDoVencimento('2026-12-11', 11)).toBe('2026-12');
    expect(periodoDoVencimento('2027-01-05', 11)).toBe('2026-12');
  });

  it('dia 1 é o mês civil', () => {
    expect(periodoDoVencimento('2026-12-31', 1)).toBe('2026-12');
    expect(periodoDoVencimento('2027-01-01', 1)).toBe('2027-01');
  });
});

describe('regeração das parcelas ao editar o custo fixo', () => {
  const hoje = '2026-12-19';

  it('mudar o dia 15 para o 25 depois do dia 15 não cobra dezembro de novo', () => {
    const ocupadas = ['2026-11-15', '2026-12-15'];
    const dia25 = ['2026-11-25', '2026-12-25', '2027-01-25'];
    expect(datasParaRegerar(dia25, ocupadas, hoje, 1)).toEqual(['2027-01-25']);
  });

  it('fechamento no dia 11: o dia 5 de janeiro é do período de dezembro', () => {
    const ocupadas = ['2026-11-15', '2026-12-15'];
    const dia5 = ['2026-11-05', '2026-12-05', '2027-01-05', '2027-02-05'];
    expect(datasParaRegerar(dia5, ocupadas, hoje, 11)).toEqual(['2027-02-05']);
  });

  it('parcela futura paga antes da hora continua sendo a do período', () => {
    const ocupadas = ['2026-12-25'];
    const dia25 = ['2026-12-25', '2027-01-25'];
    expect(datasParaRegerar(dia25, ocupadas, hoje, 1)).toEqual(['2027-01-25']);
  });

  it('sem parcelas, gera só de hoje em diante', () => {
    const dia25 = ['2026-11-25', '2026-12-25', '2027-01-25'];
    expect(datasParaRegerar(dia25, [], hoje, 1)).toEqual([
      '2026-12-25',
      '2027-01-25',
    ]);
  });
});

describe('retroativo por período', () => {
  const hoje = '2026-12-19';

  it('período sem parcela: cria paga na data', () => {
    expect(planoRetroativo(['2026-11-20'], [], hoje, 1)).toEqual([
      { data: '2026-11-20', quitar: null },
    ]);
  });

  it('período já pago com outro dia: não cria outra parcela', () => {
    const existentes = [parcela('2026-11-13', 'PAGO')];
    expect(planoRetroativo(['2026-11-20'], existentes, hoje, 1)).toEqual([]);
  });

  it('período com parcela vencida em aberto: quita essa parcela', () => {
    const vencida = parcela('2026-11-13', 'VENCIDO');
    expect(planoRetroativo(['2026-11-20'], [vencida], hoje, 1)).toEqual([
      { data: '2026-11-13', quitar: vencida },
    ]);
  });

  it('período com parcela que ainda vai vencer: não paga no futuro', () => {
    // Fechamento no dia 11: 15/12 e 05/01 são do mesmo período (dezembro).
    const futura = parcela('2027-01-05', 'PREVISTO');
    expect(planoRetroativo(['2026-12-15'], [futura], hoje, 11)).toEqual([]);
  });
});

describe('pergunta ao mudar o dia de vencimento', () => {
  const hoje = '2026-12-19';

  it('parcela do período vencida e em aberto: pergunta', () => {
    const vencida = parcela('2026-12-15', 'VENCIDO');
    expect(parcelaEmDuvida([vencida], '2026-12-25', hoje)).toBe(vencida);
    // Fechamento no dia 11: o dia 5 novo cai em 05/01, ainda no período.
    expect(parcelaEmDuvida([vencida], '2027-01-05', hoje)).toBe(vencida);
  });

  it('parcela já paga: não pergunta', () => {
    expect(
      parcelaEmDuvida([parcela('2026-12-15', 'PAGO')], '2026-12-25', hoje),
    ).toBeNull();
  });

  it('parcela que ainda vai vencer: segue o cadastro sem perguntar', () => {
    expect(
      parcelaEmDuvida([parcela('2026-12-22', 'PREVISTO')], '2026-12-25', hoje),
    ).toBeNull();
  });

  it('mesma data ou período sem uma parcela só: não pergunta', () => {
    const vencida = parcela('2026-12-15', 'VENCIDO');
    expect(parcelaEmDuvida([vencida], '2026-12-15', hoje)).toBeNull();
    expect(parcelaEmDuvida([], '2026-12-25', hoje)).toBeNull();
    expect(
      parcelaEmDuvida(
        [vencida, parcela('2026-12-20', 'PAGO')],
        '2026-12-25',
        hoje,
      ),
    ).toBeNull();
  });
});
