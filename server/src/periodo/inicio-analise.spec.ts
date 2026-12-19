import { datasRetroativas } from '../despesas-fixas/despesas-fixas.service';
import {
  hojeBrasil,
  resolverInicioAnalise,
  validarDataPagamento,
} from './periodo';

describe('início da análise escolhido no assistente', () => {
  // 18/12 com fechamento no dia 11: período atual = dezembro (11/12 a 10/01).
  const hoje = '2026-12-18';

  it('hoje é o próprio dia', () => {
    expect(resolverInicioAnalise(11, { tipo: 'hoje' }, hoje)).toBe(hoje);
  });

  it('período atual e os 3 anteriores começam no dia do fechamento', () => {
    const r = (mes: string) =>
      resolverInicioAnalise(11, { tipo: 'periodo', mes }, hoje);
    expect(r('2026-12')).toBe('2026-12-11');
    expect(r('2026-11')).toBe('2026-11-11');
    expect(r('2026-10')).toBe('2026-10-11');
    expect(r('2026-09')).toBe('2026-09-11');
  });

  it('recusa período fora da janela, futuro ou mal formado', () => {
    const r = (mes: string) =>
      resolverInicioAnalise(11, { tipo: 'periodo', mes }, hoje);
    expect(r('2026-08')).toBeNull();
    expect(r('2027-01')).toBeNull();
    expect(r('2026-1')).toBeNull();
  });

  it('antes do dia do fechamento, o período atual é o do mês anterior', () => {
    // 05/12 com fechamento no dia 11: ainda é novembro (11/11 a 10/12).
    const r = (mes: string) =>
      resolverInicioAnalise(11, { tipo: 'periodo', mes }, '2026-12-05');
    expect(r('2026-12')).toBeNull();
    expect(r('2026-11')).toBe('2026-11-11');
    expect(r('2026-08')).toBe('2026-08-11');
  });

  it('mês civil (dia 1) atravessa a virada do ano', () => {
    const r = (mes: string) =>
      resolverInicioAnalise(1, { tipo: 'periodo', mes }, '2027-01-03');
    expect(r('2027-01')).toBe('2027-01-01');
    expect(r('2026-10')).toBe('2026-10-01');
    expect(r('2026-09')).toBeNull();
  });

  it('hoje no fuso de Brasília, não em UTC', () => {
    // 01:30 UTC de 19/12 ainda é 22:30 de 18/12 em Brasília.
    expect(hojeBrasil(new Date('2026-12-19T01:30:00Z'))).toBe('2026-12-18');
  });
});

describe('data de pagamento informada', () => {
  const hoje = '2026-12-18';

  it('vazia vira hoje', () => {
    expect(validarDataPagamento(undefined, hoje, null)).toBe(hoje);
    expect(validarDataPagamento('  ', hoje, '2026-11-11')).toBe(hoje);
  });

  it('aceita entre o início da análise e hoje', () => {
    expect(validarDataPagamento('2026-11-11', hoje, '2026-11-11')).toBe(
      '2026-11-11',
    );
    expect(validarDataPagamento('2026-12-18', hoje, '2026-11-11')).toBe(hoje);
  });

  it('recusa futura, anterior ao início e inválida', () => {
    expect(() => validarDataPagamento('2026-12-19', hoje, null)).toThrow(
      /futura/,
    );
    expect(() =>
      validarDataPagamento('2026-11-10', hoje, '2026-11-11'),
    ).toThrow(/anterior/);
    expect(() => validarDataPagamento('2026-13-40', hoje, null)).toThrow(
      /inválida/,
    );
  });
});

describe('parcelas retroativas', () => {
  it('só de [início, hoje): o vencimento de hoje fica para a previsão', () => {
    const venc = [
      '2026-11-05',
      '2026-11-15',
      '2026-12-15',
      '2026-12-18',
      '2027-01-15',
    ];
    expect(datasRetroativas(venc, '2026-11-11', '2026-12-18')).toEqual([
      '2026-11-15',
      '2026-12-15',
    ]);
  });
});
