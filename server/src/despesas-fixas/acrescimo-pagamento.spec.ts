import {
  acrescimoDoPagamento,
  valorPagoComAcrescimo,
} from './despesas-fixas.service';

describe('juros, multa ou taxas no pagamento de um custo fixo', () => {
  it('sem acréscimo, paga o valor padrão', () => {
    expect(valorPagoComAcrescimo(850)).toEqual({ valorPago: 850, acrescimo: 0 });
    expect(valorPagoComAcrescimo(850, 0)).toEqual({
      valorPago: 850,
      acrescimo: 0,
    });
  });

  it('soma o acréscimo ao valor padrão, em centavos', () => {
    expect(valorPagoComAcrescimo(850.1, 17.2)).toEqual({
      valorPago: 867.3,
      acrescimo: 17.2,
    });
  });

  it('acréscimo negativo não desconta', () => {
    expect(valorPagoComAcrescimo(850, -10)).toEqual({
      valorPago: 850,
      acrescimo: 0,
    });
  });

  it('o histórico acha o acréscimo comparando o pago com o padrão', () => {
    expect(acrescimoDoPagamento(867.3, 850.1)).toBe(17.2);
    expect(acrescimoDoPagamento(850, 850)).toBe(0);
    // Parcela apagada do fluxo: sem como comparar, sem ícone.
    expect(acrescimoDoPagamento(900, null)).toBe(0);
  });
});
