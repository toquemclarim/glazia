/**
 * Regras de saída do estoque, sem banco: o serviço lê os lotes, chama
 * planejarSaida e grava o resultado.
 *
 * Cada compra que entra no estoque é um lote, com a quantidade e o valor
 * pagos. A saída tira dos lotes pelo método escolhido pelo Diretor:
 *
 * - MEDIO (preço médio): tira de todos os lotes na mesma proporção. Cada lote
 *   continua com o próprio preço unitário, então o preço médio do estoque não
 *   muda com a saída e trocar de método depois não distorce nada.
 * - PEPS (primeiro que entra, primeiro que sai): esvazia o lote mais antigo
 *   antes de tocar no seguinte.
 *
 * O valor de cada retirada é a proporção do valor do lote; quando o lote
 * esvazia, leva todo o valor que restava nele. Assim o estoque nunca fica com
 * centavos soltos.
 *
 * As contas são feitas em inteiros: quantidade em décimos de milésimo
 * (4 casas, como no banco) e valor em centavos.
 */

export type MetodoEstoque = 'MEDIO' | 'PEPS';

export const METODOS_ESTOQUE: readonly MetodoEstoque[] = ['MEDIO', 'PEPS'];

/** Sem escolha do Diretor, o estoque usa o preço médio. */
export const METODO_PADRAO: MetodoEstoque = 'MEDIO';

export type LoteSaldo = {
  idLote: string;
  /** Data de entrada (YYYY-MM-DD): ordem do PEPS. */
  dataEntrada: string;
  /** Desempate do PEPS entre lotes do mesmo dia. */
  ordem: string;
  quantidadeSaldo: number;
  valorSaldo: number;
};

export type Retirada = {
  idLote: string;
  quantidade: number;
  valor: number;
};

export type PlanoSaida = {
  retiradas: Retirada[];
  /** Quantidade que o estoque cobriu. */
  quantidade: number;
  /** Custo da quantidade coberta. */
  valor: number;
  /** Quantidade pedida que o estoque não tinha. */
  faltam: number;
};

const Q = 10_000;

const paraQ = (quantidade: number) => Math.round(Number(quantidade) * Q);
const paraCentavos = (valor: number) => Math.round(Number(valor) * 100);
const deQ = (q: number) => q / Q;
const deCentavos = (c: number) => c / 100;

export function normalizarMetodo(valor: unknown): MetodoEstoque {
  return valor === 'PEPS' ? 'PEPS' : METODO_PADRAO;
}

/** Valor proporcional à quantidade retirada; lote esvaziado leva o resto. */
function valorDaRetirada(lote: { q: number; c: number }, tiraQ: number) {
  if (tiraQ >= lote.q) return lote.c;
  return Math.round((lote.c * tiraQ) / lote.q);
}

/** PEPS: do lote mais antigo para o mais novo. */
function retiradasPeps(lotes: { q: number; c: number }[], pedidoQ: number) {
  const tiras: number[] = [];
  let resta = pedidoQ;
  for (const lote of lotes) {
    const tira = Math.min(resta, lote.q);
    tiras.push(tira);
    resta -= tira;
  }
  return tiras;
}

/**
 * Preço médio: a mesma fração de cada lote. Os arredondamentos são
 * distribuídos pelo maior resto, então nenhum lote perde mais do que tem.
 */
function retiradasMedio(lotes: { q: number; c: number }[], usarQ: number) {
  const totalQ = lotes.reduce((s, l) => s + l.q, 0);
  if (usarQ >= totalQ) return lotes.map((l) => l.q);
  const exatas = lotes.map((l) => (l.q * usarQ) / totalQ);
  const tiras = exatas.map((x) => Math.floor(x));
  let falta = usarQ - tiras.reduce((s, t) => s + t, 0);
  const porResto = exatas
    .map((x, i) => ({ i, resto: x - Math.floor(x) }))
    .filter((r) => r.resto > 0)
    .sort((a, b) => b.resto - a.resto || a.i - b.i);
  for (const { i } of porResto) {
    if (falta <= 0) break;
    tiras[i] += 1;
    falta -= 1;
  }
  return tiras;
}

/** Lotes na ordem do PEPS: entrada mais antiga primeiro. */
export function ordenarLotes<
  T extends Pick<LoteSaldo, 'dataEntrada' | 'ordem'>,
>(lotes: T[]): T[] {
  return [...lotes].sort(
    (a, b) =>
      a.dataEntrada.localeCompare(b.dataEntrada) ||
      a.ordem.localeCompare(b.ordem),
  );
}

/**
 * Quanto sai de cada lote para atender `quantidade`, pelo método.
 * O que o estoque não cobre volta em `faltam`.
 */
export function planejarSaida(
  lotes: LoteSaldo[],
  quantidade: number,
  metodo: MetodoEstoque,
): PlanoSaida {
  const pedidoQ = paraQ(quantidade);
  const comSaldo = ordenarLotes(lotes)
    .map((l) => ({
      idLote: l.idLote,
      q: paraQ(l.quantidadeSaldo),
      c: paraCentavos(l.valorSaldo),
    }))
    .filter((l) => l.q > 0);
  const totalQ = comSaldo.reduce((s, l) => s + l.q, 0);
  const usarQ = Math.max(0, Math.min(pedidoQ, totalQ));

  const tiras =
    metodo === 'PEPS'
      ? retiradasPeps(comSaldo, usarQ)
      : retiradasMedio(comSaldo, usarQ);

  const retiradas: Retirada[] = [];
  let valorC = 0;
  comSaldo.forEach((lote, i) => {
    const tira = tiras[i] ?? 0;
    if (tira <= 0) return;
    const c = valorDaRetirada(lote, tira);
    valorC += c;
    retiradas.push({
      idLote: lote.idLote,
      quantidade: deQ(tira),
      valor: deCentavos(c),
    });
  });

  return {
    retiradas,
    quantidade: deQ(usarQ),
    valor: deCentavos(valorC),
    faltam: deQ(pedidoQ - usarQ),
  };
}

/** Saldo do item: quantidade, valor e preço médio. */
export function resumoDosLotes(lotes: LoteSaldo[]) {
  const q = lotes.reduce((s, l) => s + paraQ(l.quantidadeSaldo), 0);
  const c = lotes.reduce((s, l) => s + paraCentavos(l.valorSaldo), 0);
  const proximo = ordenarLotes(lotes).find((l) => paraQ(l.quantidadeSaldo) > 0);
  return {
    quantidade: deQ(q),
    valor: deCentavos(c),
    precoMedio: q > 0 ? Math.round((c / q) * Q) / 100 : 0,
    /** Preço unitário do lote que sai primeiro no PEPS. */
    precoProximoPeps: proximo
      ? Math.round(
          (paraCentavos(proximo.valorSaldo) / paraQ(proximo.quantidadeSaldo)) *
            Q,
        ) / 100
      : 0,
  };
}

/** Devolve as retiradas aos lotes (ao editar ou excluir a venda). */
export function devolverAosLotes(
  lotes: LoteSaldo[],
  retiradas: Retirada[],
): LoteSaldo[] {
  return lotes.map((lote) => {
    const daqui = retiradas.filter((r) => r.idLote === lote.idLote);
    if (!daqui.length) return lote;
    const q = daqui.reduce((s, r) => s + paraQ(r.quantidade), 0);
    const c = daqui.reduce((s, r) => s + paraCentavos(r.valor), 0);
    return {
      ...lote,
      quantidadeSaldo: deQ(paraQ(lote.quantidadeSaldo) + q),
      valorSaldo: deCentavos(paraCentavos(lote.valorSaldo) + c),
    };
  });
}
