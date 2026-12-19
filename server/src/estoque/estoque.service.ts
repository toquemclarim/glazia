import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { AuthContext } from '../auth/auth-context';
import { DatabaseService, type Queryable } from '../database/database.service';
import { montarObservacaoCusto } from '../lancamentos/custo-observacao';
import { carregarRecorteAnalise, hojeBrasil } from '../periodo/periodo';
import {
  devolverAosLotes,
  normalizarMetodo,
  planejarSaida,
  resumoDosLotes,
  type LoteSaldo,
  type MetodoEstoque,
  type PlanoSaida,
  type Retirada,
} from './estoque.calculo';

type Leitor = Pick<DatabaseService, 'query' | 'table'>;

type LoteRow = {
  id_lote: string;
  id_custo_catalogo: number;
  origem: string;
  id_custo: string | null;
  data_entrada: string;
  criado_em: string | Date;
  quantidade_entrada: number;
  valor_entrada: number;
  quantidade_saldo: number;
  valor_saldo: number;
};

export type ItemMaterial = {
  idCusto: number;
  descricao: string;
  tipoCusto: string;
  linha: string | null;
  espessura: string | null;
  unidade: string;
};

/** Saída do estoque para uma venda ou uma perda na contagem. */
export type PedidoSaida = {
  idCustoCatalogo: number;
  quantidade: number;
  data: string;
  tipo: 'CONSUMO_VENDA' | 'PERDA_CONTAGEM';
  idVenda?: string | null;
  idVendaItem?: string | null;
  /** dim_produto do custo gravado (SKU vendido ou o próprio insumo). */
  idProdutoConsumido: string;
  linhaProduto?: string | null;
  agora: string;
  /**
   * Edição de venda: o mesmo uso de antes (mesmo item e quantidade) repete
   * as retiradas e o método da época, para o custo não mudar.
   */
  repetir?: SaidaAnterior;
};

/** Saída já gravada de uma venda, devolvida ao estoque antes de editar. */
export type SaidaAnterior = {
  idCustoCatalogo: number;
  quantidade: number;
  metodo: MetodoEstoque;
  retiradas: Retirada[];
};

export type ResultadoSaida = {
  /** Quantidade que o estoque cobriu. */
  quantidade: number;
  /** Custo dessa quantidade. */
  valor: number;
  /** Quantidade que o estoque não tinha. */
  faltam: number;
  /** Custo gravado na análise (null se o estoque estava vazio). */
  idCusto: string | null;
  metodo: MetodoEstoque;
};

const emReais = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function q4(n: number) {
  return Math.round(Number(n) * 10_000) / 10_000;
}

function texto(data: string | Date | null | undefined): string {
  if (data instanceof Date) return data.toISOString().slice(0, 10);
  return String(data ?? '').slice(0, 10);
}

function lerRetiradas(detalhe: unknown): Retirada[] {
  const lista = (
    typeof detalhe === 'string' ? JSON.parse(detalhe) : detalhe
  ) as Retirada[];
  return (lista ?? []).map((r) => ({
    idLote: r.idLote,
    quantidade: Number(r.quantidade),
    valor: Number(r.valor),
  }));
}

function paraLote(r: LoteRow): LoteSaldo {
  return {
    idLote: r.id_lote,
    dataEntrada: texto(r.data_entrada),
    ordem: `${r.criado_em instanceof Date ? r.criado_em.toISOString() : String(r.criado_em)}|${r.id_lote}`,
    quantidadeSaldo: Number(r.quantidade_saldo),
    valorSaldo: Number(r.valor_saldo),
  };
}

@Injectable()
export class EstoqueService {
  constructor(private readonly db: DatabaseService) {}

  private leitorTx(tx: Queryable): Leitor {
    return {
      query: (sql, params) => tx.query(sql, params),
      table: (n) => this.db.table(n),
    };
  }

  private get lotes() {
    return this.db.table('estoque_lote');
  }

  private get movimentos() {
    return this.db.table('estoque_movimento');
  }

  // ---------------------------------------------------------------------------
  // Método
  // ---------------------------------------------------------------------------

  async metodoDaEmpresa(
    leitor: Leitor,
    empresaId: string,
  ): Promise<{ metodo: MetodoEstoque; escolhido: boolean }> {
    const [row] = await leitor.query<{ metodo_estoque: string | null }>(
      `
      SELECT metodo_estoque
      FROM ${this.db.table('dim_empresa')}
      WHERE id_empresa = @empresaId
      LIMIT 1
    `,
      { empresaId },
    );
    return {
      metodo: normalizarMetodo(row?.metodo_estoque),
      escolhido: row?.metodo_estoque != null,
    };
  }

  /** Só o Diretor. Vale para as saídas seguintes; as anteriores não mudam. */
  async definirMetodo(auth: AuthContext, metodo: MetodoEstoque) {
    const atual = await this.metodoDaEmpresa(this.db, auth.empresaId);
    await this.db.query(
      `
      UPDATE ${this.db.table('dim_empresa')}
      SET metodo_estoque = @metodo,
          alterado_em = now()
      WHERE id_empresa = @empresaId
    `,
      { metodo, empresaId: auth.empresaId },
    );
    const nome = metodo === 'PEPS' ? 'Ordem de compra (PEPS)' : 'Preço médio';
    return {
      metodo,
      escolhido: true,
      mensagem:
        atual.escolhido && atual.metodo !== metodo
          ? `Método trocado para ${nome}. Vale para os próximos usos do estoque; o que já saiu não muda.`
          : `Método do estoque: ${nome}.`,
    };
  }

  // ---------------------------------------------------------------------------
  // Catálogo
  // ---------------------------------------------------------------------------

  /** Item do catálogo de custos, se for material (o que pode ir para o estoque). */
  async itemDeMaterial(
    leitor: Leitor,
    idCustoCatalogo: number,
  ): Promise<ItemMaterial | null> {
    const [row] = await leitor.query<{
      id_custo: number;
      descricao: string;
      tipo_custo: string;
      linha: string | null;
      espessura: string | null;
      unidade_custo: string;
    }>(
      `
      SELECT c.id_custo, c.descricao, c.tipo_custo, c.linha, c.espessura, c.unidade_custo
      FROM ${this.db.catalogTable('ctl_custos')} c
      JOIN ${this.db.catalogTable('dim_tipo_custo')} t
        ON UPPER(t.codigo) = UPPER(c.tipo_custo)
      WHERE c.id_custo = @id
        AND UPPER(t.grupo_bi) = 'MATERIAL'
      LIMIT 1
    `,
      { id: idCustoCatalogo },
    );
    if (!row) return null;
    return {
      idCusto: Number(row.id_custo),
      descricao: row.descricao,
      tipoCusto: row.tipo_custo,
      linha: row.linha,
      espessura: row.espessura,
      unidade: row.unidade_custo || 'UN',
    };
  }

  private async exigirMaterial(leitor: Leitor, idCustoCatalogo: number) {
    const item = await this.itemDeMaterial(leitor, idCustoCatalogo);
    if (!item) {
      throw new BadRequestException(
        'Só material (vidro, perfil, ferragem, acessório…) entra no estoque',
      );
    }
    return item;
  }

  // ---------------------------------------------------------------------------
  // Lotes
  // ---------------------------------------------------------------------------

  private async lotesDoItem(
    leitor: Leitor,
    empresaId: string,
    idCustoCatalogo: number,
    opts: { travar?: boolean; incluirZerados?: boolean } = {},
  ): Promise<LoteRow[]> {
    return leitor.query<LoteRow>(
      `
      SELECT id_lote, id_custo_catalogo, origem, id_custo,
             data_entrada::text AS data_entrada, criado_em,
             quantidade_entrada, valor_entrada, quantidade_saldo, valor_saldo
      FROM ${this.lotes}
      WHERE id_empresa = @empresaId
        AND id_custo_catalogo = @item
        ${opts.incluirZerados ? '' : 'AND quantidade_saldo > 0'}
      ORDER BY data_entrada, criado_em, id_lote
      ${opts.travar ? 'FOR UPDATE' : ''}
    `,
      { empresaId, item: idCustoCatalogo },
    );
  }

  private async aplicar(
    tx: Queryable,
    empresaId: string,
    retiradas: Retirada[],
    sinal: 1 | -1,
  ) {
    for (const r of retiradas) {
      await tx.query(
        `
        UPDATE ${this.lotes}
        SET quantidade_saldo = quantidade_saldo + @q,
            valor_saldo = valor_saldo + @v,
            alterado_em = now()
        WHERE id_lote = @id AND id_empresa = @empresaId
      `,
        {
          q: sinal * r.quantidade,
          v: sinal * r.valor,
          id: r.idLote,
          empresaId,
        },
      );
    }
  }

  /** Compra lançada para o estoque vira um lote com a quantidade e o valor pagos. */
  async registrarCompra(
    tx: Queryable,
    auth: AuthContext,
    compra: {
      idCusto: string;
      idCustoCatalogo: number;
      quantidade: number;
      valor: number;
      data: string;
    },
  ) {
    await this.exigirMaterial(this.leitorTx(tx), compra.idCustoCatalogo);
    await tx.insert(this.lotes, [
      {
        id_lote: `lot_${randomUUID().replace(/-/g, '')}`,
        id_empresa: auth.empresaId,
        id_custo_catalogo: compra.idCustoCatalogo,
        origem: 'COMPRA',
        id_custo: compra.idCusto,
        data_entrada: compra.data,
        quantidade_entrada: compra.quantidade,
        valor_entrada: compra.valor,
        quantidade_saldo: compra.quantidade,
        valor_saldo: compra.valor,
        id_usuario_criacao: auth.userId,
        criado_em: new Date().toISOString(),
      },
    ]);
  }

  /** Lote da compra, travado, desde que nada dele tenha saído. */
  private async loteIntactoDaCompra(
    tx: Queryable,
    empresaId: string,
    idCusto: string,
  ) {
    const [lote] = await tx.query<LoteRow>(
      `
      SELECT id_lote, id_custo_catalogo, origem, id_custo,
             data_entrada::text AS data_entrada, criado_em,
             quantidade_entrada, valor_entrada, quantidade_saldo, valor_saldo
      FROM ${this.lotes}
      WHERE id_empresa = @empresaId AND id_custo = @idCusto
      FOR UPDATE
    `,
      { empresaId, idCusto },
    );
    if (!lote) return null;
    const intacto =
      Number(lote.quantidade_saldo) === Number(lote.quantidade_entrada) &&
      Number(lote.valor_saldo) === Number(lote.valor_entrada);
    if (!intacto) {
      throw new BadRequestException(
        'Parte desta compra já saiu do estoque (usada em venda ou perdida na contagem). Para corrigir, edite essas vendas antes ou lance a diferença como uma nova compra.',
      );
    }
    return lote;
  }

  /** Editar a compra: só enquanto nada dela saiu do estoque. */
  async atualizarCompra(
    tx: Queryable,
    empresaId: string,
    idCusto: string,
    compra: { quantidade: number; valor: number; data: string },
  ) {
    const lote = await this.loteIntactoDaCompra(tx, empresaId, idCusto);
    if (!lote) return;
    await tx.query(
      `
      UPDATE ${this.lotes}
      SET quantidade_entrada = @q, quantidade_saldo = @q,
          valor_entrada = @v, valor_saldo = @v,
          data_entrada = @data::date,
          alterado_em = now()
      WHERE id_lote = @id
    `,
      {
        q: compra.quantidade,
        v: compra.valor,
        data: compra.data,
        id: lote.id_lote,
      },
    );
  }

  /** Excluir a compra: só enquanto nada dela saiu do estoque. */
  async removerCompra(tx: Queryable, empresaId: string, idCusto: string) {
    const lote = await this.loteIntactoDaCompra(tx, empresaId, idCusto);
    if (!lote) return;
    await tx.query(`DELETE FROM ${this.lotes} WHERE id_lote = @id`, {
      id: lote.id_lote,
    });
  }

  // ---------------------------------------------------------------------------
  // Saídas
  // ---------------------------------------------------------------------------

  /**
   * Tira do estoque pelo método da empresa e grava o custo na análise
   * (sem saída de caixa: o dinheiro saiu na compra). O que faltar volta em
   * `faltam` para quem chamou decidir (a venda pergunta o preço pago).
   */
  async retirar(
    tx: Queryable,
    auth: AuthContext,
    pedido: PedidoSaida,
  ): Promise<ResultadoSaida> {
    const leitor = this.leitorTx(tx);
    const item = await this.exigirMaterial(leitor, pedido.idCustoCatalogo);
    let metodo: MetodoEstoque;
    let plano: PlanoSaida;
    if (pedido.repetir) {
      metodo = pedido.repetir.metodo;
      plano = {
        retiradas: pedido.repetir.retiradas,
        quantidade: pedido.repetir.quantidade,
        valor:
          Math.round(
            pedido.repetir.retiradas.reduce((s, r) => s + r.valor * 100, 0),
          ) / 100,
        faltam: 0,
      };
    } else {
      metodo = (await this.metodoDaEmpresa(leitor, auth.empresaId)).metodo;
      const lotes = await this.lotesDoItem(
        leitor,
        auth.empresaId,
        pedido.idCustoCatalogo,
        { travar: true },
      );
      plano = planejarSaida(lotes.map(paraLote), pedido.quantidade, metodo);
    }
    if (plano.quantidade <= 0) {
      return {
        quantidade: 0,
        valor: 0,
        faltam: plano.faltam,
        idCusto: null,
        metodo,
      };
    }

    await this.aplicar(tx, auth.empresaId, plano.retiradas, -1);

    const idCusto = `cst_${randomUUID().replace(/-/g, '')}`;
    const consumo = pedido.tipo === 'CONSUMO_VENDA';
    await tx.insert(this.db.table('fato_custos_operacionais'), [
      {
        id_custo: idCusto,
        id_empresa: auth.empresaId,
        id_projeto: null,
        id_produto_consumido: pedido.idProdutoConsumido,
        id_fornecedor: null,
        quantidade: plano.quantidade,
        valor_unitario:
          Math.round((plano.valor / plano.quantidade) * 100) / 100,
        valor_total_custo: plano.valor,
        data_emissao_nf: pedido.data,
        id_venda: pedido.idVenda ?? null,
        id_venda_item: pedido.idVendaItem ?? null,
        linha_produto: pedido.linhaProduto ?? item.linha,
        tipo_custo: consumo ? item.tipoCusto : 'PERDA_DESPERDICIO',
        id_motivo_custo: null,
        etapa_ocorrencia: null,
        quantidade_perdida: consumo ? null : plano.quantidade,
        id_funcionario_responsavel: null,
        id_custo_origem: null,
        observacao: montarObservacaoCusto({
          descricao: item.descricao,
          espessura: item.espessura,
          destino: consumo ? 'ITEM_VENDA' : 'ESTOQUE',
          observacao: consumo ? null : 'Falta apurada na contagem do estoque',
          idCustoCatalogo: item.idCusto,
        }),
        data_ocorrencia: pedido.data,
        id_usuario_criacao: auth.userId,
        criado_em: pedido.agora,
        id_usuario_alteracao: null,
        alterado_em: null,
        origem: 'ESTOQUE',
        natureza: consumo ? 'CONSUMO_ESTOQUE' : 'PERDA_ESTOQUE',
      },
    ]);

    await tx.insert(this.movimentos, [
      {
        id_movimento: `mov_${randomUUID().replace(/-/g, '')}`,
        id_empresa: auth.empresaId,
        id_custo_catalogo: pedido.idCustoCatalogo,
        tipo: pedido.tipo,
        metodo,
        data_movimento: pedido.data,
        quantidade: plano.quantidade,
        valor: plano.valor,
        id_venda: pedido.idVenda ?? null,
        id_venda_item: pedido.idVendaItem ?? null,
        id_custo: idCusto,
        detalhe: JSON.stringify(plano.retiradas),
        id_usuario_criacao: auth.userId,
        criado_em: pedido.agora,
      },
    ]);

    return {
      quantidade: plano.quantidade,
      valor: plano.valor,
      faltam: plano.faltam,
      idCusto,
      metodo,
    };
  }

  /**
   * Devolve ao estoque tudo o que a venda tirou e apaga esses movimentos.
   * Quem chama apaga em seguida os custos de consumo da venda.
   */
  async devolverDaVenda(
    tx: Queryable,
    empresaId: string,
    idVenda: string,
  ): Promise<SaidaAnterior[]> {
    const movs = await tx.query<{
      id_movimento: string;
      id_custo_catalogo: number;
      quantidade: number;
      metodo: string;
      detalhe: unknown;
    }>(
      `
      SELECT id_movimento, id_custo_catalogo, quantidade, metodo, detalhe
      FROM ${this.movimentos}
      WHERE id_empresa = @empresaId AND id_venda = @idVenda
      ORDER BY criado_em, id_movimento
      FOR UPDATE
    `,
      { empresaId, idVenda },
    );
    const anteriores: SaidaAnterior[] = [];
    for (const mov of movs) {
      const retiradas = lerRetiradas(mov.detalhe);
      await this.aplicar(tx, empresaId, retiradas, 1);
      await tx.query(
        `DELETE FROM ${this.movimentos} WHERE id_movimento = @id`,
        { id: mov.id_movimento },
      );
      anteriores.push({
        idCustoCatalogo: Number(mov.id_custo_catalogo),
        quantidade: Number(mov.quantidade),
        metodo: normalizarMetodo(mov.metodo),
        retiradas,
      });
    }
    return anteriores;
  }

  // ---------------------------------------------------------------------------
  // Telas
  // ---------------------------------------------------------------------------

  /** Página Estoque: cada item com quantidade, valor e preço, mais os totais. */
  async listar(auth: AuthContext) {
    const { metodo, escolhido } = await this.metodoDaEmpresa(
      this.db,
      auth.empresaId,
    );
    const rows = await this.db.query<
      LoteRow & {
        descricao: string | null;
        tipo_custo: string | null;
        linha: string | null;
        espessura: string | null;
        unidade_custo: string | null;
      }
    >(
      `
      SELECT l.id_lote, l.id_custo_catalogo, l.origem, l.id_custo,
             l.data_entrada::text AS data_entrada, l.criado_em,
             l.quantidade_entrada, l.valor_entrada,
             l.quantidade_saldo, l.valor_saldo,
             c.descricao, c.tipo_custo, c.linha, c.espessura, c.unidade_custo
      FROM ${this.lotes} l
      LEFT JOIN ${this.db.catalogTable('ctl_custos')} c
        ON c.id_custo = l.id_custo_catalogo
      WHERE l.id_empresa = @empresaId
      ORDER BY l.data_entrada, l.criado_em
    `,
      { empresaId: auth.empresaId },
    );

    const porItem = new Map<number, typeof rows>();
    for (const r of rows) {
      const id = Number(r.id_custo_catalogo);
      const lista = porItem.get(id) ?? [];
      lista.push(r);
      porItem.set(id, lista);
    }

    const itens = [...porItem.entries()].map(([id, lotes]) => {
      const resumo = resumoDosLotes(lotes.map(paraLote));
      const base = lotes[0];
      return {
        idCustoCatalogo: id,
        descricao: base.descricao ?? `Item ${id}`,
        tipoCusto: base.tipo_custo,
        linha: base.linha,
        espessura: base.espessura,
        unidade: base.unidade_custo ?? 'UN',
        quantidade: resumo.quantidade,
        valor: resumo.valor,
        precoMedio: resumo.precoMedio,
        precoProximoPeps: resumo.precoProximoPeps,
        /** Preço que o próximo uso vai considerar, pelo método da empresa. */
        precoDaProximaSaida:
          metodo === 'PEPS' ? resumo.precoProximoPeps : resumo.precoMedio,
        lotesComSaldo: lotes.filter((l) => Number(l.quantidade_saldo) > 0)
          .length,
        ultimaEntrada: texto(lotes[lotes.length - 1].data_entrada),
      };
    });
    itens.sort(
      (a, b) =>
        Number(b.quantidade > 0) - Number(a.quantidade > 0) ||
        b.valor - a.valor ||
        a.descricao.localeCompare(b.descricao, 'pt-BR'),
    );

    const [inicial] = await this.db.query<{ n: number }>(
      `
      SELECT count(*)::int AS n
      FROM ${this.lotes}
      WHERE id_empresa = @empresaId AND origem = 'ESTOQUE_INICIAL'
    `,
      { empresaId: auth.empresaId },
    );

    return {
      metodo,
      metodoEscolhido: escolhido,
      temEstoqueInicial: Number(inicial?.n ?? 0) > 0,
      valorTotal:
        Math.round(itens.reduce((s, i) => s + i.valor * 100, 0)) / 100,
      itensComSaldo: itens.filter((i) => i.quantidade > 0).length,
      itens,
    };
  }

  /** Entradas e saídas de um item, da mais recente para a mais antiga. */
  async detalheItem(auth: AuthContext, idCustoCatalogo: number) {
    const lotes = await this.lotesDoItem(
      this.db,
      auth.empresaId,
      idCustoCatalogo,
      { incluirZerados: true },
    );
    if (!lotes.length) throw new NotFoundException('Item sem estoque');
    const movs = await this.db.query<{
      id_movimento: string;
      tipo: string;
      metodo: string;
      data_movimento: string;
      quantidade: number;
      valor: number;
      id_venda: string | null;
      cliente: string | null;
    }>(
      `
      SELECT m.id_movimento, m.tipo, m.metodo,
             m.data_movimento::text AS data_movimento,
             m.quantidade, m.valor, m.id_venda, c.nome AS cliente
      FROM ${this.movimentos} m
      LEFT JOIN ${this.db.table('fato_venda')} v
        ON v.id_venda = m.id_venda AND v.id_empresa = m.id_empresa
      LEFT JOIN ${this.db.table('dim_cliente')} c
        ON c.id_cliente = v.id_cliente AND c.id_empresa = v.id_empresa
      WHERE m.id_empresa = @empresaId AND m.id_custo_catalogo = @item
    `,
      { empresaId: auth.empresaId, item: idCustoCatalogo },
    );

    const historico = [
      ...lotes.map((l) => ({
        id: l.id_lote,
        data: texto(l.data_entrada),
        tipo: l.origem === 'ESTOQUE_INICIAL' ? 'ESTOQUE_INICIAL' : 'COMPRA',
        quantidade: Number(l.quantidade_entrada),
        valor: Number(l.valor_entrada),
        precoUnitario:
          Math.round(
            (Number(l.valor_entrada) / Number(l.quantidade_entrada)) * 100,
          ) / 100,
        saldoQuantidade: Number(l.quantidade_saldo),
        cliente: null as string | null,
        metodo: null as string | null,
      })),
      ...movs.map((m) => ({
        id: m.id_movimento,
        data: texto(m.data_movimento),
        tipo: m.tipo === 'PERDA_CONTAGEM' ? 'PERDA' : 'USO_EM_VENDA',
        quantidade: Number(m.quantidade),
        valor: Number(m.valor),
        precoUnitario:
          Math.round((Number(m.valor) / Number(m.quantidade)) * 100) / 100,
        saldoQuantidade: null as number | null,
        cliente: m.cliente?.trim() || null,
        metodo: m.metodo,
      })),
    ].sort((a, b) => b.data.localeCompare(a.data));

    return { idCustoCatalogo, historico };
  }

  /**
   * Prévia para o formulário da venda: quanto o uso vai custar e quanto falta.
   * Na edição, o que a própria venda já tirou conta como disponível.
   */
  async simular(
    auth: AuthContext,
    idCustoCatalogo: number,
    quantidade: number,
    idVenda?: string,
  ) {
    const { metodo } = await this.metodoDaEmpresa(this.db, auth.empresaId);
    let lotes = (
      await this.lotesDoItem(this.db, auth.empresaId, idCustoCatalogo, {
        incluirZerados: Boolean(idVenda),
      })
    ).map(paraLote);
    let anterior: {
      quantidade: number;
      valor: number;
      metodo: MetodoEstoque;
    } | null = null;
    if (idVenda) {
      const movs = await this.db.query<{
        quantidade: number;
        valor: number;
        metodo: string;
        detalhe: unknown;
      }>(
        `
        SELECT quantidade, valor, metodo, detalhe
        FROM ${this.movimentos}
        WHERE id_empresa = @empresaId AND id_venda = @idVenda
          AND id_custo_catalogo = @item
        ORDER BY criado_em, id_movimento
      `,
        { empresaId: auth.empresaId, idVenda, item: idCustoCatalogo },
      );
      lotes = devolverAosLotes(
        lotes,
        movs.flatMap((m) => lerRetiradas(m.detalhe)),
      );
      // Mesmo uso de antes: o custo da época se mantém (ver retirar/repetir).
      const igual = movs.find((m) => q4(m.quantidade) === q4(quantidade));
      if (igual) {
        anterior = {
          quantidade: Number(igual.quantidade),
          valor: Number(igual.valor),
          metodo: normalizarMetodo(igual.metodo),
        };
      }
    }
    const resumo = resumoDosLotes(lotes);
    const plano = anterior
      ? { ...anterior, faltam: 0 }
      : { ...planejarSaida(lotes, quantidade, metodo), metodo };
    return {
      metodo: plano.metodo,
      disponivel: resumo.quantidade,
      quantidade: plano.quantidade,
      valor: plano.valor,
      faltam: plano.faltam,
      precoUnitario:
        plano.quantidade > 0
          ? Math.round((plano.valor / plano.quantidade) * 100) / 100
          : 0,
      mantemCustoAnterior: Boolean(anterior),
    };
  }

  /** Itens de material com saldo, para escolher no formulário da venda. */
  async disponiveis(auth: AuthContext) {
    const lista = await this.listar(auth);
    return {
      metodo: lista.metodo,
      itens: lista.itens
        .filter((i) => i.quantidade > 0)
        .map((i) => ({
          idCustoCatalogo: i.idCustoCatalogo,
          descricao: i.descricao,
          tipoCusto: i.tipoCusto,
          linha: i.linha,
          espessura: i.espessura,
          unidade: i.unidade,
          quantidade: i.quantidade,
          precoDaProximaSaida: i.precoDaProximaSaida,
        })),
    };
  }

  // ---------------------------------------------------------------------------
  // Estoque inicial e contagem
  // ---------------------------------------------------------------------------

  /**
   * Material que já era da empresa antes de usar o Glazia. Entra no estoque
   * sem sair do caixa e sem entrar na análise. Opcional.
   */
  async lancarEstoqueInicial(
    auth: AuthContext,
    itens: Array<{
      idCustoCatalogo: number;
      quantidade: number;
      valorUnitario: number;
    }>,
  ) {
    if (!itens.length)
      throw new BadRequestException('Informe ao menos um item');
    const recorte = await carregarRecorteAnalise(this.db, auth.empresaId);
    const data = recorte.analiseInicio ?? hojeBrasil();
    const agora = new Date().toISOString();

    return this.db.transaction(async (tx) => {
      const leitor = this.leitorTx(tx);
      const rows = [];
      for (const i of itens) {
        const quantidade = q4(i.quantidade);
        if (!(quantidade > 0) || !(Number(i.valorUnitario) >= 0)) {
          throw new BadRequestException(
            'Informe quantidade e valor unitário válidos em todos os itens',
          );
        }
        await this.exigirMaterial(leitor, i.idCustoCatalogo);
        const valor =
          Math.round(quantidade * Number(i.valorUnitario) * 100) / 100;
        rows.push({
          id_lote: `lot_${randomUUID().replace(/-/g, '')}`,
          id_empresa: auth.empresaId,
          id_custo_catalogo: i.idCustoCatalogo,
          origem: 'ESTOQUE_INICIAL',
          id_custo: null,
          data_entrada: data,
          quantidade_entrada: quantidade,
          valor_entrada: valor,
          quantidade_saldo: quantidade,
          valor_saldo: valor,
          id_usuario_criacao: auth.userId,
          criado_em: agora,
        });
      }
      await tx.insert(this.lotes, rows);
      const total = rows.reduce((s, r) => s + r.valor_entrada, 0);
      return {
        quantidadeItens: rows.length,
        valorTotal: Math.round(total * 100) / 100,
        mensagem: `Estoque inicial lançado: ${rows.length} item(ns), ${emReais(total)}. Não saiu do caixa nem entrou na análise.`,
      };
    });
  }

  /**
   * Contagem do galpão. Se tem menos do que o sistema, a diferença sai do
   * estoque como perda (entra na análise, não no caixa). Se tem mais, nada
   * muda: provavelmente falta lançar uma compra.
   */
  async registrarContagem(
    auth: AuthContext,
    idCustoCatalogo: number,
    quantidadeContada: number,
  ) {
    const contada = q4(quantidadeContada);
    if (!(contada >= 0)) {
      throw new BadRequestException('Informe a quantidade contada');
    }
    const hoje = hojeBrasil();
    const agora = new Date().toISOString();

    return this.db.transaction(async (tx) => {
      const leitor = this.leitorTx(tx);
      const item = await this.exigirMaterial(leitor, idCustoCatalogo);
      const lotes = await this.lotesDoItem(
        leitor,
        auth.empresaId,
        idCustoCatalogo,
        { travar: true },
      );
      const noSistema = resumoDosLotes(lotes.map(paraLote)).quantidade;
      const diferenca = q4(noSistema - contada);
      const unidade = item.unidade.toLowerCase();

      if (diferenca === 0) {
        return {
          situacao: 'CONFERE' as const,
          diferenca: 0,
          valorPerda: 0,
          mensagem: `${item.descricao}: o galpão confere com o sistema.`,
        };
      }
      if (diferenca < 0) {
        return {
          situacao: 'SOBRA' as const,
          diferenca: -diferenca,
          valorPerda: 0,
          mensagem: `${item.descricao}: o galpão tem ${(-diferenca).toLocaleString('pt-BR')} ${unidade} a mais que o sistema. Provavelmente uma compra não foi lançada: lance-a em Lançamentos → Custos. Nada foi alterado.`,
        };
      }

      await this.garantirProdutoDoInsumo(tx, idCustoCatalogo);
      const saida = await this.retirar(tx, auth, {
        idCustoCatalogo,
        quantidade: diferenca,
        data: hoje,
        tipo: 'PERDA_CONTAGEM',
        idProdutoConsumido: `custo_cat_${idCustoCatalogo}`,
        agora,
      });
      return {
        situacao: 'PERDA' as const,
        diferenca,
        valorPerda: saida.valor,
        mensagem: `${item.descricao}: faltaram ${diferenca.toLocaleString('pt-BR')} ${unidade}. A perda de ${emReais(saida.valor)} entrou na análise do mês.`,
      };
    });
  }

  /** O custo da perda aponta para o próprio insumo na dim_produto. */
  private async garantirProdutoDoInsumo(
    tx: Queryable,
    idCustoCatalogo: number,
  ) {
    await tx.query(
      `
      INSERT INTO ${this.db.table('dim_produto')}
        (id_produto, id_empresa, nome_produto, tipo_item, linha_produto, unidade_medida)
      SELECT @idProduto, NULL, c.descricao, c.tipo_custo, c.linha,
             COALESCE(c.unidade_custo, 'UN')
      FROM ${this.db.catalogTable('ctl_custos')} c
      WHERE c.id_custo = @id
      ON CONFLICT (id_produto) DO NOTHING
    `,
      { idProduto: `custo_cat_${idCustoCatalogo}`, id: idCustoCatalogo },
    );
  }
}
