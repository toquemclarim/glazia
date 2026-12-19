import {
  devolverAosLotes,
  planejarSaida,
  resumoDosLotes,
  type LoteSaldo,
} from './estoque.calculo';

const lote = (
  idLote: string,
  dataEntrada: string,
  quantidadeSaldo: number,
  valorSaldo: number,
): LoteSaldo => ({
  idLote,
  dataEntrada,
  ordem: idLote,
  quantidadeSaldo,
  valorSaldo,
});

describe('saída do estoque', () => {
  it('12 chapas por R$ 20.000: 6 custam R$ 10.000,00 (sem centavos perdidos)', () => {
    const lotes = [lote('a', '2026-11-05', 12, 20000)];
    for (const metodo of ['MEDIO', 'PEPS'] as const) {
      const plano = planejarSaida(lotes, 6, metodo);
      expect(plano.valor).toBe(10000);
      expect(plano.quantidade).toBe(6);
      expect(plano.faltam).toBe(0);
    }
  });

  it('a última unidade leva o que sobrou: as 3 saídas somam o lote inteiro', () => {
    let lotes = [lote('a', '2026-11-05', 3, 100)];
    let total = 0;
    for (let i = 0; i < 3; i++) {
      const plano = planejarSaida(lotes, 1, 'MEDIO');
      total += plano.valor;
      lotes = lotes.map((l) => ({
        ...l,
        quantidadeSaldo: l.quantidadeSaldo - plano.quantidade,
        valorSaldo: Math.round((l.valorSaldo - plano.valor) * 100) / 100,
      }));
    }
    expect(Math.round(total * 100) / 100).toBe(100);
    expect(lotes[0].valorSaldo).toBe(0);
  });

  describe('duas compras com preços diferentes', () => {
    // Novembro: 12 chapas a R$ 1.666,67. Dezembro: 10 chapas a R$ 1.900.
    const lotes = [
      lote('nov', '2026-11-05', 12, 20000),
      lote('dez', '2026-12-05', 10, 19000),
    ];

    it('preço médio: 6 chapas a R$ 1.772,73', () => {
      const plano = planejarSaida(lotes, 6, 'MEDIO');
      expect(plano.quantidade).toBe(6);
      expect(plano.valor).toBeCloseTo(10636.36, 1);
      // Cada lote perde a mesma fração e mantém o próprio preço.
      const nov = plano.retiradas.find((r) => r.idLote === 'nov')!;
      const dez = plano.retiradas.find((r) => r.idLote === 'dez')!;
      expect(nov.quantidade + dez.quantidade).toBe(6);
      expect(nov.valor / nov.quantidade).toBeCloseTo(20000 / 12, 1);
      expect(dez.valor / dez.quantidade).toBeCloseTo(1900, 1);
    });

    it('PEPS: as 6 saem da compra de novembro, a R$ 1.666,67', () => {
      const plano = planejarSaida(lotes, 6, 'PEPS');
      expect(plano.retiradas).toEqual([
        { idLote: 'nov', quantidade: 6, valor: 10000 },
      ]);
    });

    it('PEPS atravessa lotes: 14 chapas = 12 de novembro + 2 de dezembro', () => {
      const plano = planejarSaida(lotes, 14, 'PEPS');
      expect(plano.retiradas).toEqual([
        { idLote: 'nov', quantidade: 12, valor: 20000 },
        { idLote: 'dez', quantidade: 2, valor: 3800 },
      ]);
      expect(plano.valor).toBe(23800);
    });

    it('o PEPS segue a data de entrada, não a ordem da lista', () => {
      const plano = planejarSaida([...lotes].reverse(), 6, 'PEPS');
      expect(plano.retiradas[0].idLote).toBe('nov');
    });
  });

  it('pedido maior que o estoque: usa tudo e devolve o que falta', () => {
    const lotes = [lote('a', '2026-11-05', 4, 400)];
    const plano = planejarSaida(lotes, 6, 'MEDIO');
    expect(plano.quantidade).toBe(4);
    expect(plano.valor).toBe(400);
    expect(plano.faltam).toBe(2);
  });

  it('sem estoque: tudo falta', () => {
    const plano = planejarSaida([], 3, 'PEPS');
    expect(plano).toEqual({
      retiradas: [],
      quantidade: 0,
      valor: 0,
      faltam: 3,
    });
  });

  it('quantidade fracionada (1,5 chapa) no preço médio', () => {
    const lotes = [
      lote('a', '2026-11-05', 1, 100),
      lote('b', '2026-11-06', 1, 300),
    ];
    const plano = planejarSaida(lotes, 1.5, 'MEDIO');
    expect(plano.quantidade).toBe(1.5);
    expect(plano.valor).toBe(300);
    expect(plano.retiradas.every((r) => r.quantidade <= 1)).toBe(true);
  });

  it('nenhum lote perde mais do que tem, mesmo com arredondamento', () => {
    const lotes = [
      lote('a', '2026-11-01', 0.0001, 0.01),
      lote('b', '2026-11-02', 3, 9.99),
      lote('c', '2026-11-03', 7.3333, 51.17),
    ];
    const plano = planejarSaida(lotes, 10.3333, 'MEDIO');
    for (const r of plano.retiradas) {
      const origem = lotes.find((l) => l.idLote === r.idLote)!;
      expect(r.quantidade).toBeLessThanOrEqual(origem.quantidadeSaldo);
      expect(r.valor).toBeLessThanOrEqual(origem.valorSaldo);
    }
    expect(plano.quantidade).toBe(10.3333);
  });
});

describe('resumo e devolução', () => {
  it('preço médio e preço do próximo lote no PEPS', () => {
    const lotes = [
      lote('dez', '2026-12-05', 10, 19000),
      lote('nov', '2026-11-05', 12, 20000),
    ];
    const r = resumoDosLotes(lotes);
    expect(r.quantidade).toBe(22);
    expect(r.valor).toBe(39000);
    expect(r.precoMedio).toBeCloseTo(1772.73, 2);
    expect(r.precoProximoPeps).toBeCloseTo(1666.67, 2);
  });

  it('devolver as retiradas restaura os lotes', () => {
    const lotes = [lote('a', '2026-11-05', 12, 20000)];
    const plano = planejarSaida(lotes, 5, 'PEPS');
    const depois = lotes.map((l) => ({
      ...l,
      quantidadeSaldo: l.quantidadeSaldo - plano.quantidade,
      valorSaldo: l.valorSaldo - plano.valor,
    }));
    expect(devolverAosLotes(depois, plano.retiradas)).toEqual(lotes);
  });
});
