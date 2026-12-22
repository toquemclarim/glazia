import { parseObservacaoCusto } from '../lancamentos/custo-observacao';
import { textoAmigavelFinanceiro } from './texto-financeiro';

/**
 * Linha do tempo do caixa: o mesmo caixa da Análise (saldo inicial + o que
 * entrou e saiu de fato, por data de pagamento), contado dia a dia e fato a fato.
 */

export const TIPOS_ENTRADA = ['ENTRADA', 'RECEITA', 'RECEBIMENTO'] as const;
export const TIPOS_SAIDA = ['SAIDA', 'DESPESA', 'PAGAMENTO'] as const;
export const STATUS_REALIZADO = ['RECEBIDO', 'REALIZADO', 'PAGO'] as const;

const sqlLista = (itens: readonly string[]) =>
  itens.map((i) => `'${i}'`).join(', ');

export const SQL_TIPOS_ENTRADA = sqlLista(TIPOS_ENTRADA);
export const SQL_TIPOS_SAIDA = sqlLista(TIPOS_SAIDA);
export const SQL_STATUS_REALIZADO = sqlLista(STATUS_REALIZADO);

export type CategoriaCaixa =
  | 'RECEBIMENTO_VENDA'
  | 'OUTRA_ENTRADA'
  | 'CUSTO_VARIAVEL'
  | 'COMPRA_ESTOQUE'
  | 'DESPESA_FIXA'
  | 'OUTRA_SAIDA';

export const ROTULO_CATEGORIA: Record<CategoriaCaixa, string> = {
  RECEBIMENTO_VENDA: 'Recebimento de venda',
  OUTRA_ENTRADA: 'Outra entrada',
  CUSTO_VARIAVEL: 'Custo variável',
  COMPRA_ESTOQUE: 'Compra para o estoque',
  DESPESA_FIXA: 'Despesa fixa',
  OUTRA_SAIDA: 'Outra saída',
};

/** Uma linha de fato_fluxo_caixa já paga, com o que se sabe da origem. */
export type LinhaFluxoBruta = {
  id_transacao: string;
  tipo_movimentacao: string;
  data_pagamento: string;
  data_vencimento: string | null;
  data_competencia: string | null;
  valor: number;
  descricao: string | null;
  metodo_pagamento: string | null;
  criado_em: Date | string | null;
  registrado_em: Date | string | null;
  lancado_por: string | null;
  plano_categoria: string | null;
  plano_subcategoria: string | null;
  // Venda (recebimento)
  id_venda: string | null;
  data_venda: string | null;
  venda_observacao: string | null;
  cliente: string | null;
  // Custo variável
  id_custo_operacional: string | null;
  custo_observacao: string | null;
  custo_tipo: string | null;
  custo_linha: string | null;
  custo_quantidade: number | null;
  custo_valor_unitario: number | null;
  custo_natureza: string | null;
  custo_data_nf: string | null;
  custo_id_venda: string | null;
  custo_cliente: string | null;
  custo_data_venda: string | null;
  // Despesa fixa
  id_despesa_fixa: string | null;
  despesa_descricao: string | null;
  despesa_observacao: string | null;
  pagamento_observacao: string | null;
  pagamento_competencia: string | null;
};

export interface DetalheEvento {
  rotulo: string;
  valor: string;
}

export interface EventoCaixa {
  id: string;
  data: string;
  direcao: 'ENTRADA' | 'SAIDA';
  /** Sempre positivo. */
  valor: number;
  /** Com sinal: + entrada, − saída. */
  delta: number;
  categoria: CategoriaCaixa;
  categoriaRotulo: string;
  titulo: string;
  observacao: string | null;
  cliente: string | null;
  lancadoPor: string | null;
  lancadoEm: string | null;
  detalhes: DetalheEvento[];
  origem: {
    tipo: 'VENDA' | 'CUSTO' | 'DESPESA_FIXA' | 'OUTRO';
    id: string | null;
  };
  saldoAntes: number;
  saldoDepois: number;
}

export type TotalDia = {
  dia: string;
  entradas: number;
  saidas: number;
  qtd: number;
};

export interface PontoSerie {
  data: string;
  entradas: number;
  saidas: number;
  liquido: number;
  /** Saldo no fim do dia. */
  saldo: number;
  qtd: number;
}

export function roundMoney(n: number): number {
  return Math.round(Number(n) * 100) / 100;
}

function texto(v: string | null | undefined): string | null {
  const t = v?.trim();
  return t ? t : null;
}

function dataIso(v: Date | string | null | undefined): string | null {
  if (v == null) return null;
  if (v instanceof Date) {
    return Number.isNaN(v.getTime()) ? null : v.toISOString();
  }
  return String(v);
}

function dataBr(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const [y, m, d] = String(iso).slice(0, 10).split('-');
  return y && m && d ? `${d}/${m}/${y}` : null;
}

function competenciaBr(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const [y, m] = String(iso).slice(0, 10).split('-');
  return y && m ? `${m}/${y}` : null;
}

/** Dias entre o vencimento e o pagamento; 0 quando pago no dia ou antes. */
export function diasDeAtraso(
  vencimento: string | null | undefined,
  pagamento: string | null | undefined,
): number {
  const v = String(vencimento ?? '').slice(0, 10);
  const p = String(pagamento ?? '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || !/^\d{4}-\d{2}-\d{2}$/.test(p)) {
    return 0;
  }
  const dias = Math.round(
    (Date.parse(`${p}T12:00:00Z`) - Date.parse(`${v}T12:00:00Z`)) / 86_400_000,
  );
  return dias > 0 ? dias : 0;
}

function brl(n: number): string {
  return Number(n).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

function qtd(n: number): string {
  return Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 4 });
}

const METODO: Record<string, string> = {
  PIX: 'Pix',
  DINHEIRO: 'Dinheiro',
  BOLETO: 'Boleto',
  CARTAO: 'Cartão',
  CARTAO_CREDITO: 'Cartão de crédito',
  CARTAO_DEBITO: 'Cartão de débito',
  TRANSFERENCIA: 'Transferência',
  CHEQUE: 'Cheque',
};

function metodoLegivel(m: string | null): string | null {
  const t = texto(m);
  if (!t) return null;
  return METODO[t.toUpperCase()] ?? t;
}

export function ehEntrada(tipo: string): boolean {
  return (TIPOS_ENTRADA as readonly string[]).includes(
    (tipo ?? '').toUpperCase(),
  );
}

export function classificarCategoria(
  r: Pick<
    LinhaFluxoBruta,
    | 'tipo_movimentacao'
    | 'id_venda'
    | 'id_custo_operacional'
    | 'custo_natureza'
    | 'id_despesa_fixa'
  >,
): CategoriaCaixa {
  if (ehEntrada(r.tipo_movimentacao)) {
    return r.id_venda ? 'RECEBIMENTO_VENDA' : 'OUTRA_ENTRADA';
  }
  if (r.id_custo_operacional) {
    return r.custo_natureza === 'COMPRA_ESTOQUE'
      ? 'COMPRA_ESTOQUE'
      : 'CUSTO_VARIAVEL';
  }
  if (r.id_despesa_fixa) return 'DESPESA_FIXA';
  return 'OUTRA_SAIDA';
}

/** Transforma a linha do banco no fato que a pessoa lê. Sem saldo ainda. */
export function montarEvento(
  r: LinhaFluxoBruta,
): Omit<EventoCaixa, 'saldoAntes' | 'saldoDepois'> {
  const categoria = classificarCategoria(r);
  const entrada = ehEntrada(r.tipo_movimentacao);
  const valor = roundMoney(Number(r.valor ?? 0));
  const detalhes: DetalheEvento[] = [];
  const add = (rotulo: string, v: string | null | undefined) => {
    const t = texto(v);
    if (t) detalhes.push({ rotulo, valor: t });
  };

  let titulo: string;
  let observacao: string | null = null;
  let cliente: string | null = null;
  let origem: EventoCaixa['origem'] = { tipo: 'OUTRO', id: null };

  switch (categoria) {
    case 'RECEBIMENTO_VENDA': {
      cliente = texto(r.cliente);
      titulo =
        textoAmigavelFinanceiro(r.descricao, { temVenda: true, cliente }) ??
        'Recebimento de venda';
      observacao = texto(r.venda_observacao);
      origem = { tipo: 'VENDA', id: r.id_venda };
      add('Cliente', cliente);
      add('Data da venda', dataBr(r.data_venda));
      add('Vencimento da parcela', dataBr(r.data_vencimento));
      add('Forma de pagamento', metodoLegivel(r.metodo_pagamento));
      break;
    }
    case 'CUSTO_VARIAVEL':
    case 'COMPRA_ESTOQUE': {
      const parsed = parseObservacaoCusto(r.custo_observacao);
      titulo = parsed.descricao;
      observacao = parsed.observacao;
      cliente = texto(r.custo_cliente);
      origem = { tipo: 'CUSTO', id: r.id_custo_operacional };
      add('Tipo de custo', r.custo_tipo);
      add('Linha', r.custo_linha);
      add('Espessura', parsed.espessura);
      add('Destino', parsed.destino);
      if (r.custo_quantidade != null && Number(r.custo_quantidade) > 0) {
        add('Quantidade', qtd(Number(r.custo_quantidade)));
      }
      if (r.custo_valor_unitario != null) {
        add('Valor unitário', brl(Number(r.custo_valor_unitario)));
      }
      add('Data da nota', dataBr(r.custo_data_nf));
      if (r.custo_id_venda) {
        add(
          'Venda ligada',
          [cliente, dataBr(r.custo_data_venda)].filter(Boolean).join(' · ') ||
            'Sim',
        );
      }
      if (categoria === 'COMPRA_ESTOQUE') {
        add(
          'Na análise',
          'Não entra no mês da compra: entra quando o material é usado numa venda',
        );
      }
      break;
    }
    case 'DESPESA_FIXA': {
      const nome = texto(r.despesa_descricao) ?? 'Despesa fixa';
      const atraso = diasDeAtraso(r.data_vencimento, r.data_pagamento);
      titulo = atraso > 0 ? `Pagamento atrasado de ${nome}` : nome;
      observacao = texto(r.pagamento_observacao) ?? texto(r.despesa_observacao);
      origem = { tipo: 'DESPESA_FIXA', id: r.id_despesa_fixa };
      add(
        'Competência',
        competenciaBr(r.pagamento_competencia ?? r.data_competencia),
      );
      add('Vencimento', dataBr(r.data_vencimento));
      if (atraso > 0) {
        add(
          'Atraso',
          `Pago ${atraso} ${atraso === 1 ? 'dia' : 'dias'} depois do vencimento`,
        );
      }
      add('Categoria', r.plano_subcategoria ?? r.plano_categoria);
      add('Forma de pagamento', metodoLegivel(r.metodo_pagamento));
      break;
    }
    default: {
      titulo =
        textoAmigavelFinanceiro(r.descricao, {
          temVenda: false,
          cliente: null,
        }) ??
        texto(r.plano_subcategoria) ??
        texto(r.plano_categoria) ??
        (entrada ? 'Entrada' : 'Saída');
      add('Categoria', r.plano_subcategoria ?? r.plano_categoria);
      add('Vencimento', dataBr(r.data_vencimento));
      add('Forma de pagamento', metodoLegivel(r.metodo_pagamento));
    }
  }

  return {
    id: r.id_transacao,
    data: String(r.data_pagamento).slice(0, 10),
    direcao: entrada ? 'ENTRADA' : 'SAIDA',
    valor,
    delta: entrada ? valor : -valor,
    categoria,
    categoriaRotulo: ROTULO_CATEGORIA[categoria],
    titulo,
    observacao,
    cliente,
    lancadoPor: texto(r.lancado_por),
    lancadoEm: dataIso(r.registrado_em ?? r.criado_em),
    detalhes,
    origem,
  };
}

/** Saldo antes e depois de cada fato, na ordem recebida. */
export function aplicarSaldoCorrido<T extends { delta: number }>(
  saldoAbertura: number,
  eventos: T[],
): (T & { saldoAntes: number; saldoDepois: number })[] {
  let saldo = roundMoney(saldoAbertura);
  return eventos.map((e) => {
    const saldoAntes = saldo;
    saldo = roundMoney(saldo + e.delta);
    return { ...e, saldoAntes, saldoDepois: saldo };
  });
}

export function somarDias(iso: string, dias: number): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + dias));
  return dt.toISOString().slice(0, 10);
}

/**
 * Um ponto por dia, de `inicio` a `fim`, inclusive os dias sem movimento.
 * Dias fora do intervalo são ignorados.
 */
export function montarSerie(
  saldoInicial: number,
  inicio: string,
  fim: string,
  totais: TotalDia[],
): PontoSerie[] {
  if (fim < inicio) return [];
  const porDia = new Map<string, TotalDia>();
  for (const t of totais) {
    const dia = String(t.dia).slice(0, 10);
    const atual = porDia.get(dia);
    porDia.set(dia, {
      dia,
      entradas: (atual?.entradas ?? 0) + Number(t.entradas ?? 0),
      saidas: (atual?.saidas ?? 0) + Number(t.saidas ?? 0),
      qtd: (atual?.qtd ?? 0) + Number(t.qtd ?? 0),
    });
  }

  const serie: PontoSerie[] = [];
  let saldo = roundMoney(saldoInicial);
  for (let dia = inicio; dia <= fim; dia = somarDias(dia, 1)) {
    const t = porDia.get(dia);
    const entradas = roundMoney(t?.entradas ?? 0);
    const saidas = roundMoney(t?.saidas ?? 0);
    const liquido = roundMoney(entradas - saidas);
    saldo = roundMoney(saldo + liquido);
    serie.push({
      data: dia,
      entradas,
      saidas,
      liquido,
      saldo,
      qtd: t?.qtd ?? 0,
    });
  }
  return serie;
}

/** Saldo no começo de `dia` (fim do dia anterior). */
export function saldoAntesDe(
  saldoInicial: number,
  serie: PontoSerie[],
  dia: string,
): number {
  let saldo = roundMoney(saldoInicial);
  for (const p of serie) {
    if (p.data >= dia) break;
    saldo = p.saldo;
  }
  return saldo;
}

export function resumirJanela(
  saldoInicial: number,
  serie: PontoSerie[],
  de: string,
  ate: string,
) {
  const saldoAbertura = saldoAntesDe(saldoInicial, serie, de);
  let entradas = 0;
  let saidas = 0;
  let saldoFechamento = saldoAbertura;
  for (const p of serie) {
    if (p.data < de || p.data > ate) continue;
    entradas += p.entradas;
    saidas += p.saidas;
    saldoFechamento = p.saldo;
  }
  return {
    de,
    ate,
    saldoAbertura,
    saldoFechamento,
    entradas: roundMoney(entradas),
    saidas: roundMoney(saidas),
    variacao: roundMoney(saldoFechamento - saldoAbertura),
  };
}

export function totaisPorCategoria(
  eventos: Pick<EventoCaixa, 'categoria' | 'delta'>[],
) {
  const mapa = new Map<CategoriaCaixa, { total: number; qtd: number }>();
  for (const e of eventos) {
    const atual = mapa.get(e.categoria) ?? { total: 0, qtd: 0 };
    atual.total += Math.abs(e.delta);
    atual.qtd += 1;
    mapa.set(e.categoria, atual);
  }
  const ordem = Object.keys(ROTULO_CATEGORIA) as CategoriaCaixa[];
  return ordem
    .filter((c) => mapa.has(c))
    .map((c) => ({
      categoria: c,
      rotulo: ROTULO_CATEGORIA[c],
      direcao:
        c === 'RECEBIMENTO_VENDA' || c === 'OUTRA_ENTRADA'
          ? 'ENTRADA'
          : 'SAIDA',
      total: roundMoney(mapa.get(c)!.total),
      qtd: mapa.get(c)!.qtd,
    }));
}

/** Janela pedida recortada em [inicio, hoje]; nunca fica fora da linha do tempo. */
export function limitarJanela(
  pedida: { de: string; ate: string },
  inicio: string,
  hoje: string,
): { de: string; ate: string } {
  const prender = (d: string) => (d < inicio ? inicio : d > hoje ? hoje : d);
  let de = prender(pedida.de);
  let ate = prender(pedida.ate);
  if (de > ate) [de, ate] = [ate, de];
  return { de, ate };
}
