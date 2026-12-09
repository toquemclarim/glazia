import {
  dataVencimentoNoPeriodo,
  dataVisivel,
  mesAtualComercial,
  periodoDoMes,
  periodoVisivel,
} from './periodo';

describe('periodo comercial', () => {
  it('dia 1 cobre o mês civil', () => {
    expect(periodoDoMes('2026-03', 1)).toMatchObject({
      mesInicio: '2026-03-01',
      mesFim: '2026-04-01',
      fim: '2026-03-31',
    });
  });

  it('dia 10 vai até o dia 9 do mês seguinte', () => {
    expect(periodoDoMes('2026-03', 10)).toMatchObject({
      mesInicio: '2026-03-10',
      mesFim: '2026-04-10',
      fim: '2026-04-09',
    });
  });

  it('dia 11 vai até o dia 10 do mês seguinte', () => {
    expect(periodoDoMes('2026-03', 11)).toMatchObject({
      mesInicio: '2026-03-11',
      mesFim: '2026-04-11',
      fim: '2026-04-10',
    });
  });

  it('dia 15 em dezembro atravessa o ano', () => {
    expect(periodoDoMes('2026-12', 15)).toMatchObject({
      mesInicio: '2026-12-15',
      mesFim: '2027-01-15',
      fim: '2027-01-14',
    });
  });

  it('antes do dia de corte o mês atual ainda é o anterior', () => {
    const agora = new Date(Date.UTC(2026, 10, 2));
    expect(mesAtualComercial(10, agora)).toBe('2026-10');
    expect(mesAtualComercial(1, agora)).toBe('2026-11');
  });

  it('no dia de corte o mês atual é o do calendário', () => {
    const agora = new Date(Date.UTC(2026, 10, 10));
    expect(mesAtualComercial(10, agora)).toBe('2026-11');
  });

  it('corte no dia 11: antes do corte o período aberto ainda é o anterior', () => {
    const dia9 = new Date(Date.UTC(2026, 11, 9, 12));
    expect(mesAtualComercial(11, dia9)).toBe('2026-11');
  });

  it('corte no dia 11: no dia do corte abre o período do calendário', () => {
    const dia11 = new Date(Date.UTC(2026, 11, 11, 12));
    expect(mesAtualComercial(11, dia11)).toBe('2026-12');
  });

  it('corte no dia 11 coloca o vencimento dentro da janela do período', () => {
    expect(dataVencimentoNoPeriodo('2026-11', 11, 15)).toBe('2026-11-15');
    expect(dataVencimentoNoPeriodo('2026-11', 11, 11)).toBe('2026-11-11');
    expect(dataVencimentoNoPeriodo('2026-11', 11, 5)).toBe('2026-12-05');
    expect(dataVencimentoNoPeriodo('2026-12', 11, 5)).toBe('2027-01-05');
    const novembro = periodoDoMes('2026-11', 11);
    for (const dia of [15, 11, 5]) {
      const venc = dataVencimentoNoPeriodo('2026-11', 11, dia);
      expect(venc >= novembro.mesInicio && venc < novembro.mesFim).toBe(true);
    }
  });

  it('sem corte, toda data e todo período ficam visíveis', () => {
    expect(dataVisivel('2026-08-01', null)).toBe(true);
    expect(dataVisivel(null, null)).toBe(true);
    expect(periodoVisivel(periodoDoMes('2026-08', 11), null)).toBe(true);
  });

  it('corte em 11/11 esconde 10/11 e o outubro comercial', () => {
    const corte = '2026-11-11';
    expect(dataVisivel('2026-11-10', corte)).toBe(false);
    expect(dataVisivel('2026-11-11', corte)).toBe(true);
    expect(periodoVisivel(periodoDoMes('2026-10', 11), corte)).toBe(false);
    expect(periodoVisivel(periodoDoMes('2026-11', 11), corte)).toBe(true);
    expect(periodoVisivel(periodoDoMes('2026-12', 11), corte)).toBe(true);
  });
});
