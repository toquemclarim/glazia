import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { AuthContext } from '../auth/auth-context';
import { DatabaseService, type Queryable } from '../database/database.service';
import { EstoqueService, type SaidaAnterior } from '../estoque/estoque.service';
import {
  carregarDiaInicioPeriodo,
  carregarRecorteAnalise,
  dataVisivel,
  hojeBrasil,
  mesAtualComercial,
  periodoDoMes,
  sqlCustoVisivel,
  sqlDataVisivel,
} from '../periodo/periodo';
import type {
  AtualizarCustoEstoqueDto,
  AtualizarVendaDto,
  CalendarioVendasQueryDto,
  CriarCustoDto,
  CriarVendaDto,
  GastoItemDto,
  ItemVendaDto,
  ListarCustosEstoqueQueryDto,
  ListarVendasQueryDto,
} from './dto/lancamentos.dto';
import {
  COR_SENTINELA,
  corPrincipalDoSlot,
  politicaDaLinha,
  slotsDoItem,
  tipoEfetivo,
  type TipoCorPrincipal,
} from './cores-item';
import {
  montarObservacaoCusto,
  parseObservacaoCusto,
} from './custo-observacao';

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function catalogProductId(idProdutoCatalogo: number): string {
  return `ctl_${idProdutoCatalogo}`;
}

/** Insumo do catálogo consumido fora de uma venda (estoque ou custo avulso). */
function catalogCostProductId(idCustoCatalogo: number): string {
  return `custo_cat_${idCustoCatalogo}`;
}

/** Gasto que sai do estoque em vez de ser comprado para a venda. */
function doEstoque(g: GastoItemDto): boolean {
  return g.origem === 'ESTOQUE';
}

function q4(n: number): number {
  return Math.round(Number(n) * 10_000) / 10_000;
}

/** Quantidade × unitário, com total arredondado em 2 casas. */
function valoresDoGasto(gasto: {
  quantidade?: number;
  valorUnitario?: number;
  valor: number;
}) {
  const quantidade =
    gasto.quantidade != null && Number(gasto.quantidade) > 0
      ? Number(gasto.quantidade)
      : 1;
  const valorUnitario =
    gasto.valorUnitario != null && Number.isFinite(Number(gasto.valorUnitario))
      ? Number(gasto.valorUnitario)
      : Number(gasto.valor) / quantidade;
  const valorTotal = Math.round(quantidade * valorUnitario * 100) / 100;
  return { quantidade, valorUnitario, valorTotal };
}

function parseCtlProductId(idProduto: string | null): number {
  if (!idProduto?.startsWith('ctl_')) return 0;
  const n = Number(idProduto.slice(4));
  return Number.isFinite(n) ? n : 0;
}

function likeContains(term: string): string {
  return `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

const STATUS_RECEBIDO = new Set(['RECEBIDO', 'REALIZADO', 'PAGO']);
const STATUS_ABERTO = new Set(['PREVISTO', 'PENDENTE', 'ABERTO', 'VENCIDO']);

function roundMoney(n: number): number {
  return Math.round(Number(n) * 100) / 100;
}

function statusRecebido(status: string | null | undefined): boolean {
  return STATUS_RECEBIDO.has((status ?? '').toUpperCase());
}

function statusAberto(status: string | null | undefined): boolean {
  return STATUS_ABERTO.has((status ?? '').toUpperCase());
}

/** Conta das saídas de caixa dos custos variáveis (migration 0024). */
const PLANO_CUSTO_VARIAVEL = 'pc_custo_variavel';

function descricaoSaidaCusto(descricao: string | null | undefined): string {
  const texto = descricao?.trim();
  return texto ? `Custo variável — ${texto}` : 'Custo variável';
}

function novoIdFluxo(): string {
  return `flx_${randomUUID().replace(/-/g, '')}`;
}

@Injectable()
export class LancamentosService {
  constructor(
    private readonly db: DatabaseService,
    private readonly estoque: EstoqueService,
  ) {}

  private async recorte(empresaId: string) {
    return carregarRecorteAnalise(this.db, empresaId);
  }

  private async assertDataNoRecorte(empresaId: string, data: string | null) {
    const { analiseInicio } = await this.recorte(empresaId);
    if (!dataVisivel(data, analiseInicio)) {
      throw new BadRequestException(
        'Essa data é anterior ao início da análise desta empresa',
      );
    }
  }

  async listarVendas(auth: AuthContext, query: ListarVendasQueryDto) {
    const recorte = await this.recorte(auth.empresaId);
    const vendas = this.db.table('fato_venda');
    const itens = this.db.table('fato_venda_item');
    const produtos = this.db.table('dim_produto');
    const clientes = this.db.table('dim_cliente');
    const params: Record<string, unknown> = {
      empresaId: auth.empresaId,
      analiseInicio: recorte.analiseInicio,
    };
    const search = query.q?.trim();
    const data = query.data?.trim();

    let searchSql = '';
    if (search) {
      params.q = likeContains(search);
      searchSql = `
        AND (
          COALESCE(v.observacao, '') ILIKE @q
          OR COALESCE(c.nome, '') ILIKE @q
          OR EXISTS (
            SELECT 1
            FROM ${itens} i
            LEFT JOIN ${produtos} p
              ON p.id_produto = i.id_produto
             AND (p.id_empresa IS NULL OR p.id_empresa = i.id_empresa)
            WHERE i.id_venda = v.id_venda
              AND i.id_empresa = v.id_empresa
              AND (
                COALESCE(i.linha_produto, '') ILIKE @q
                OR COALESCE(p.nome_produto, '') ILIKE @q
              )
          )
        )
      `;
    }

    let dataSql = '';
    if (data) {
      params.data = data;
      dataSql = `AND (v.data_venda)::date = @data::date`;
    }

    const limite = data ? 500 : search ? 200 : 120;

    const rows = await this.db.query<{
      id_venda: string;
      data_venda: string;
      valor_total_informado: number;
      status_venda: string | null;
      observacao: string | null;
      cliente: string | null;
      qtd_itens: number;
      resumo_itens: string | null;
    }>(
      `
      SELECT
        v.id_venda,
        v.data_venda,
        v.valor_total_informado,
        v.status_venda,
        v.observacao,
        c.nome AS cliente,
        (SELECT COUNT(*) FROM ${itens} i WHERE i.id_venda = v.id_venda AND i.id_empresa = v.id_empresa) AS qtd_itens,
        (
          SELECT STRING_AGG(txt, ', ' ORDER BY txt)
          FROM (
            SELECT DISTINCT COALESCE(
              NULLIF(TRIM(p.nome_produto), ''),
              NULLIF(TRIM(i.linha_produto), ''),
              'Item'
            ) AS txt
            FROM ${itens} i
            LEFT JOIN ${produtos} p
              ON p.id_produto = i.id_produto
             AND (p.id_empresa IS NULL OR p.id_empresa = i.id_empresa)
            WHERE i.id_venda = v.id_venda AND i.id_empresa = v.id_empresa
          ) s
        ) AS resumo_itens
      FROM ${vendas} v
      LEFT JOIN ${clientes} c
        ON c.id_cliente = v.id_cliente AND c.id_empresa = v.id_empresa
      WHERE v.id_empresa = @empresaId
        AND ${sqlDataVisivel('v.data_venda')}
        AND UPPER(COALESCE(v.status_venda, 'FECHADA')) <> 'CANCELADA'
        ${searchSql}
        ${dataSql}
      ORDER BY v.data_venda DESC, v.criado_em DESC
      LIMIT ${limite}
    `,
      params,
    );

    return {
      itens: rows.map((r) => {
        const dataVenda = this.asDateString(r.data_venda);
        const valorTotal = Number(r.valor_total_informado ?? 0);
        const resumo = r.resumo_itens;
        const cliente = r.cliente?.trim() || null;
        const partes = [
          dataVenda.split('-').reverse().join('/'),
          `R$ ${valorTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
          cliente,
          resumo,
        ].filter(Boolean);
        return {
          idVenda: r.id_venda,
          dataVenda,
          valorTotal,
          status: r.status_venda ?? 'FECHADA',
          observacao: r.observacao,
          qtdItens: Number(r.qtd_itens ?? 0),
          resumo,
          cliente,
          rotulo: partes.join(' · '),
        };
      }),
    };
  }

  async calendarioVendas(auth: AuthContext, query: CalendarioVendasQueryDto) {
    const recorte = await this.recorte(auth.empresaId);
    const mes = query.mes?.trim() || new Date().toISOString().slice(0, 7);
    const vendas = this.db.table('fato_venda');
    const rows = await this.db.query<{
      data_venda: string;
      quantidade: number;
      faturamento: number;
    }>(
      `
      SELECT
        (v.data_venda)::date::text AS data_venda,
        COUNT(*)::int AS quantidade,
        COALESCE(SUM(v.valor_total_informado), 0)::float AS faturamento
      FROM ${vendas} v
      WHERE v.id_empresa = @empresaId
        AND ${sqlDataVisivel('v.data_venda')}
        AND UPPER(COALESCE(v.status_venda, 'FECHADA')) <> 'CANCELADA'
        AND to_char(v.data_venda, 'YYYY-MM') = @mes
      GROUP BY (v.data_venda)::date
      ORDER BY 1
    `,
      { empresaId: auth.empresaId, analiseInicio: recorte.analiseInicio, mes },
    );

    return {
      mes,
      dias: rows.map((r) => ({
        data: this.asDateString(r.data_venda),
        quantidade: Number(r.quantidade ?? 0),
        faturamento: Number(r.faturamento ?? 0),
      })),
    };
  }

  async criarVenda(auth: AuthContext, dto: CriarVendaDto) {
    const idVenda = `vnd_${randomUUID().replace(/-/g, '')}`;
    const dataVenda = dto.dataVenda ?? todayIsoDate();
    await this.assertDataNoRecorte(auth.empresaId, dataVenda);
    const agora = new Date().toISOString();
    const valorTotal = dto.itens.reduce(
      (acc, item) => acc + item.quantidade * item.valorUnitario,
      0,
    );

    const [cliente] = await this.db.query<{ id_cliente: string; nome: string }>(
      `
      SELECT id_cliente, nome
      FROM ${this.db.table('dim_cliente')}
      WHERE id_cliente = @idCliente
        AND id_empresa = @empresaId
        AND COALESCE(ativo, TRUE) = TRUE
      LIMIT 1
    `,
      { idCliente: dto.idCliente, empresaId: auth.empresaId },
    );
    if (!cliente) {
      throw new BadRequestException(
        'Cliente inválido ou inativo. Cadastre ou selecione um cliente da lista.',
      );
    }

    const resolved = await this.resolverItensCatalogo(dto.itens);
    const dimProdutos = this.buildDimProdutoRows(
      auth,
      resolved.map((r) => r.item),
    );
    const vendaRow = {
      id_venda: idVenda,
      id_empresa: auth.empresaId,
      id_projeto: null,
      id_cliente: dto.idCliente,
      data_venda: dataVenda,
      status_venda: 'FECHADA',
      valor_total_informado: valorTotal,
      observacao: dto.observacao ?? null,
      origem: 'CRM_LANCAMENTOS',
      criado_em: agora,
      id_usuario_criacao: auth.userId,
      id_usuario_alteracao: null,
      alterado_em: null,
    };

    const itemRows = resolved.map(({ item, slots }) => {
      const idVendaItem = `vit_${randomUUID().replace(/-/g, '')}`;
      const total = item.quantidade * item.valorUnitario;
      const gastos = (item.gastos ?? []).filter((g) => !doEstoque(g));
      const custoTotal = gastos.reduce(
        (a, g) => a + valoresDoGasto(g).valorTotal,
        0,
      );
      return {
        idVendaItem,
        row: {
          id_venda_item: idVendaItem,
          id_venda: idVenda,
          id_empresa: auth.empresaId,
          id_produto: catalogProductId(item.idProdutoCatalogo),
          linha_produto: item.linha,
          quantidade: item.quantidade,
          valor_unitario: item.valorUnitario,
          valor_total_item: total,
          custo_unitario_estimado:
            item.quantidade > 0 ? custoTotal / item.quantidade : null,
          custo_total_estimado: custoTotal > 0 ? custoTotal : null,
          data_venda: dataVenda,
          id_usuario_criacao: auth.userId,
          criado_em: agora,
          id_usuario_alteracao: null,
          alterado_em: null,
          origem: 'CRM_LANCAMENTOS',
          ...slots,
        },
        item,
      };
    });

    const custoRows: Record<string, unknown>[] = [];
    for (const { idVendaItem, item } of itemRows) {
      for (const gasto of (item.gastos ?? []).filter((g) => !doEstoque(g))) {
        custoRows.push(
          this.buildCustoRow(auth, {
            gasto,
            data: dataVenda,
            agora,
            idVenda,
            idVendaItem,
            linhaProduto: item.linha,
            idProdutoConsumido: catalogProductId(item.idProdutoCatalogo),
            destino: 'ITEM_VENDA',
          }),
        );
      }
    }

    const valorTotalArred = roundMoney(valorTotal);
    const houveSinal = dto.houveSinal === true;
    const valorSinal = houveSinal ? roundMoney(Number(dto.valorSinal ?? 0)) : 0;
    if (houveSinal) {
      if (!(valorSinal > 0)) {
        throw new BadRequestException('Informe o valor do sinal');
      }
      if (valorSinal > valorTotalArred + 0.001) {
        throw new BadRequestException(
          'O sinal não pode ser maior que o total da venda',
        );
      }
    }
    const valorPendente = roundMoney(valorTotalArred - valorSinal);
    const hoje = hojeBrasil();
    let dataPagamentoSinal: string | null = null;
    if (houveSinal && valorSinal > 0) {
      dataPagamentoSinal = dto.dataRecebimento ?? dataVenda;
      if (dataPagamentoSinal > hoje) {
        throw new BadRequestException(
          'Recebimento não pode ser em data futura. Se ainda não foi pago, informe a data prevista.',
        );
      }
      await this.assertDataNoRecorte(auth.empresaId, dataPagamentoSinal);
    }
    if (valorPendente > 0) {
      if (!dto.dataPrevisaoRecebimento) {
        throw new BadRequestException(
          'Informe a previsão de recebimento do saldo',
        );
      }
      await this.assertDataNoRecorte(
        auth.empresaId,
        dto.dataPrevisaoRecebimento,
      );
    }

    const fluxoRows: Record<string, unknown>[] = [];
    if (houveSinal && valorSinal > 0 && dataPagamentoSinal) {
      fluxoRows.push(
        this.linhaFluxoVenda({
          auth,
          idVenda,
          agora,
          dataVencimento: dataPagamentoSinal,
          dataPagamento: dataPagamentoSinal,
          dataCompetencia: dataVenda,
          valorPrevisto: valorSinal,
          valorRealizado: valorSinal,
          status: 'RECEBIDO',
          descricao:
            valorPendente > 0
              ? `Sinal — ${cliente.nome}`
              : `Recebimento — ${cliente.nome}`,
        }),
      );
    }
    if (valorPendente > 0 && dto.dataPrevisaoRecebimento) {
      fluxoRows.push(
        this.linhaFluxoVenda({
          auth,
          idVenda,
          agora,
          dataVencimento: dto.dataPrevisaoRecebimento,
          dataPagamento: null,
          dataCompetencia: dataVenda,
          valorPrevisto: valorPendente,
          valorRealizado: null,
          status: 'PREVISTO',
          descricao:
            houveSinal && valorSinal > 0
              ? `Saldo a receber — ${cliente.nome}`
              : `Recebimento previsto — ${cliente.nome}`,
        }),
      );
    }

    // Venda, itens, custos, estoque e previsão de recebimento entram ou falham juntos.
    const usoEstoque = await this.db.transaction(async (tx) => {
      await this.upsertDimProdutos(tx, dimProdutos);
      await this.ensurePlanoContas(
        tx,
        auth.empresaId,
        'pc_receita_vendas',
        'RECEITA',
        'Vendas',
        'Recebimento de vendas',
      );
      await tx.insert(this.db.table('fato_venda'), [vendaRow]);
      await tx.insert(
        this.db.table('fato_venda_item'),
        itemRows.map((x) => x.row),
      );
      if (custoRows.length) {
        await tx.insert(this.db.table('fato_custos_operacionais'), custoRows);
        await this.inserirSaidasDeCustos(tx, auth, custoRows, agora);
      }
      if (fluxoRows.length) {
        await tx.insert(this.db.table('fato_fluxo_caixa'), fluxoRows);
      }
      return this.lancarGastosDeEstoque(tx, auth, {
        idVenda,
        dataVenda,
        agora,
        itens: itemRows,
        anteriores: [],
      });
    });

    return {
      idVenda,
      idCliente: dto.idCliente,
      cliente: cliente.nome,
      dataVenda,
      dataPrevisaoRecebimento:
        dto.dataPrevisaoRecebimento ?? dataPagamentoSinal ?? dataVenda,
      valorTotal,
      qtdItens: dto.itens.length,
      qtdGastos: custoRows.length + usoEstoque.gastos,
      mensagem: `Venda lançada para ${cliente.nome}${usoEstoque.mensagem}`,
    };
  }

  async obterVenda(auth: AuthContext, idVenda: string) {
    const vendas = this.db.table('fato_venda');
    const itens = this.db.table('fato_venda_item');
    const custos = this.db.table('fato_custos_operacionais');
    const fluxo = this.db.table('fato_fluxo_caixa');
    const clientes = this.db.table('dim_cliente');
    const catalogo = this.db.catalogTable('ctl_produtos');

    const [venda] = await this.db.query<{
      id_venda: string;
      id_cliente: string | null;
      cliente: string | null;
      data_venda: string;
      status_venda: string | null;
      observacao: string | null;
      valor_total_informado: number;
    }>(
      `
      SELECT
        v.id_venda,
        v.id_cliente,
        c.nome AS cliente,
        v.data_venda,
        v.status_venda,
        v.observacao,
        v.valor_total_informado
      FROM ${vendas} v
      LEFT JOIN ${clientes} c
        ON c.id_cliente = v.id_cliente AND c.id_empresa = v.id_empresa
      WHERE v.id_empresa = @empresaId
        AND v.id_venda = @idVenda
        AND UPPER(COALESCE(v.status_venda, 'FECHADA')) <> 'CANCELADA'
      LIMIT 1
    `,
      { empresaId: auth.empresaId, idVenda },
    );
    if (!venda) {
      throw new NotFoundException('Venda não encontrada');
    }
    const recorte = await this.recorte(auth.empresaId);
    if (
      !dataVisivel(this.asDateString(venda.data_venda), recorte.analiseInicio)
    ) {
      throw new NotFoundException('Venda não encontrada');
    }

    const itemRows = await this.db.query<{
      id_venda_item: string;
      id_produto: string | null;
      linha_produto: string | null;
      quantidade: number;
      valor_unitario: number;
      valor_total_item: number | null;
      custo_total_estimado: number | null;
      produto: string | null;
      cor_sku: string | null;
      unidade_venda: string | null;
      tipo_cor_principal: string | null;
      cor_perfil: string | null;
      cor_vidro: string | null;
      cor_acessorio: string | null;
    }>(
      `
      SELECT
        i.id_venda_item,
        i.id_produto,
        i.linha_produto,
        i.quantidade,
        i.valor_unitario,
        i.valor_total_item,
        i.custo_total_estimado,
        COALESCE(cp.produto, i.linha_produto) AS produto,
        COALESCE(cp.cor, '') AS cor_sku,
        COALESCE(cp.unidade_venda, 'UN') AS unidade_venda,
        i.tipo_cor_principal,
        i.cor_perfil,
        i.cor_vidro,
        i.cor_acessorio
      FROM ${itens} i
      LEFT JOIN ${catalogo} cp
        ON i.id_produto LIKE 'ctl_%'
       AND cp.id_produto = NULLIF(regexp_replace(i.id_produto, '^ctl_', ''), '')::int
      WHERE i.id_empresa = @empresaId AND i.id_venda = @idVenda
      ORDER BY i.criado_em, i.id_venda_item
    `,
      { empresaId: auth.empresaId, idVenda },
    );

    const custoRows = await this.db.query<{
      id_custo: string;
      id_venda_item: string | null;
      valor_total_custo: number;
      quantidade: number | null;
      valor_unitario: number | null;
      observacao: string | null;
      tipo_custo: string | null;
      linha_produto: string | null;
      data_emissao_nf: string | null;
      natureza: string | null;
    }>(
      `
      SELECT id_custo, id_venda_item, valor_total_custo, quantidade, valor_unitario,
             observacao, tipo_custo, linha_produto, data_emissao_nf, natureza
      FROM ${custos}
      WHERE id_empresa = @empresaId
        AND id_venda = @idVenda
      ORDER BY criado_em
    `,
      { empresaId: auth.empresaId, idVenda },
    );

    const fluxoRows = await this.db.query<{
      data_vencimento: string | null;
      data_pagamento: string | null;
      status_financeiro: string | null;
      valor_previsto: number | null;
      valor_realizado: number | null;
    }>(
      `
      SELECT data_vencimento, data_pagamento, status_financeiro,
             valor_previsto, valor_realizado
      FROM ${fluxo}
      WHERE id_empresa = @empresaId AND id_venda = @idVenda
        AND UPPER(COALESCE(status_financeiro, '')) <> 'CANCELADO'
      ORDER BY criado_em
    `,
      { empresaId: auth.empresaId, idVenda },
    );

    const gastosPorItem = new Map<
      string,
      Array<{
        idCustoCatalogo: number;
        descricao: string;
        tipoCusto: string | null;
        linha: string | null;
        valor: number;
        quantidade: number;
        valorUnitario: number;
        /** ESTOQUE = saiu do estoque; COMPRA = comprado para a venda. */
        origem: 'COMPRA' | 'ESTOQUE';
      }>
    >();
    const custosDaVenda: Array<{
      idCusto: string;
      descricao: string;
      dataCusto: string;
      observacao: string | null;
      quantidade: number;
      valorUnitario: number;
      valor: number;
    }> = [];
    for (const c of custoRows) {
      const parsedCusto = parseObservacaoCusto(c.observacao);
      const descricao = parsedCusto.descricao || 'Custo da venda';
      const valor = Number(c.valor_total_custo ?? 0);
      const quantidade =
        c.quantidade != null && Number(c.quantidade) > 0
          ? Number(c.quantidade)
          : 1;
      const valorUnitario =
        c.valor_unitario != null && Number.isFinite(Number(c.valor_unitario))
          ? Number(c.valor_unitario)
          : valor / quantidade;
      if (!c.id_venda_item) {
        custosDaVenda.push({
          idCusto: c.id_custo,
          descricao,
          dataCusto: this.asDateString(c.data_emissao_nf),
          observacao: parsedCusto.observacao,
          quantidade,
          valorUnitario,
          valor,
        });
        continue;
      }
      const list = gastosPorItem.get(c.id_venda_item) ?? [];
      list.push({
        idCustoCatalogo: parsedCusto.idCustoCatalogo ?? 0,
        descricao,
        tipoCusto: c.tipo_custo,
        linha: c.linha_produto,
        valor,
        quantidade,
        valorUnitario,
        origem: c.natureza === 'CONSUMO_ESTOQUE' ? 'ESTOQUE' : 'COMPRA',
      });
      gastosPorItem.set(c.id_venda_item, list);
    }

    const statusFluxoAgg = {
      valorRecebido: 0,
      valorPendente: 0,
      temRecebido: false,
      temAberto: false,
      dataPagamento: '',
      dataPrevisao: '',
    };
    for (const row of fluxoRows) {
      if (statusRecebido(row.status_financeiro)) {
        statusFluxoAgg.temRecebido = true;
        statusFluxoAgg.valorRecebido += Number(
          row.valor_realizado ?? row.valor_previsto ?? 0,
        );
        const pag = this.asDateString(row.data_pagamento ?? null);
        if (pag && pag > statusFluxoAgg.dataPagamento) {
          statusFluxoAgg.dataPagamento = pag;
        }
      } else {
        statusFluxoAgg.temAberto = true;
        statusFluxoAgg.valorPendente += Number(row.valor_previsto ?? 0);
        const venc = this.asDateString(row.data_vencimento ?? null);
        if (
          venc &&
          (!statusFluxoAgg.dataPrevisao || venc < statusFluxoAgg.dataPrevisao)
        ) {
          statusFluxoAgg.dataPrevisao = venc;
        }
      }
    }
    if (!statusFluxoAgg.dataPrevisao) {
      const vencimentos = fluxoRows
        .map((r) => this.asDateString(r.data_vencimento ?? null))
        .filter(Boolean)
        .sort();
      statusFluxoAgg.dataPrevisao = vencimentos[vencimentos.length - 1] ?? '';
    }
    const valorRecebido = roundMoney(statusFluxoAgg.valorRecebido);
    const valorPendente = roundMoney(statusFluxoAgg.valorPendente);
    const jaRecebido = statusFluxoAgg.temRecebido && !statusFluxoAgg.temAberto;
    const recebimentoParcial =
      statusFluxoAgg.temRecebido && statusFluxoAgg.temAberto;
    const dataPagamento = statusFluxoAgg.dataPagamento;
    const mesRecebimento = dataPagamento ? dataPagamento.slice(0, 7) : null;

    const itensDetalhe = itemRows.map((i) => {
      const idProdutoCatalogo = parseCtlProductId(i.id_produto);
      const quantidade = Number(i.quantidade ?? 0);
      const valorUnitario = Number(i.valor_unitario ?? 0);
      const faturamento =
        Number(i.valor_total_item ?? 0) || quantidade * valorUnitario;
      const gastosTodos = gastosPorItem.get(i.id_venda_item) ?? [];
      const gastosLancados = gastosTodos.reduce((acc, g) => acc + g.valor, 0);
      const gastosTotal =
        gastosLancados > 0
          ? gastosLancados
          : Number(i.custo_total_estimado ?? 0);
      const lucro = faturamento - gastosTotal;
      const margemPercentual =
        faturamento > 0 ? (lucro / faturamento) * 100 : 0;
      const cor = corPrincipalDoSlot({
        tipo: i.tipo_cor_principal,
        corPerfil: i.cor_perfil,
        corVidro: i.cor_vidro,
        corAcessorio: i.cor_acessorio,
        fallback: i.cor_sku,
      });
      return {
        idVendaItem: i.id_venda_item,
        idProdutoCatalogo,
        linha: i.linha_produto ?? '',
        produto: i.produto ?? '',
        cor,
        tipoCorPrincipal: i.tipo_cor_principal ?? 'PERFIL',
        corPerfil: i.cor_perfil,
        corVidro: i.cor_vidro,
        corAcessorio: i.cor_acessorio,
        unidadeVenda: i.unidade_venda ?? 'UN',
        quantidade,
        valorUnitario,
        faturamento,
        gastosTotal,
        lucro,
        margemPercentual,
        temGastosLancados: gastosLancados > 0,
        gastos: gastosTodos.filter((g) => g.idCustoCatalogo > 0),
      };
    });

    const faturamento = itensDetalhe.reduce((a, i) => a + i.faturamento, 0);
    const gastosItens = itensDetalhe.reduce((a, i) => a + i.gastosTotal, 0);
    const gastosAvulsos = custosDaVenda.reduce((a, c) => a + c.valor, 0);
    const gastos = gastosItens + gastosAvulsos;
    const lucro = faturamento - gastos;
    const margemPercentual = faturamento > 0 ? (lucro / faturamento) * 100 : 0;

    return {
      idVenda: venda.id_venda,
      idCliente: venda.id_cliente,
      cliente: venda.cliente,
      dataVenda: this.asDateString(venda.data_venda),
      dataPrevisaoRecebimento: statusFluxoAgg.dataPrevisao,
      dataPagamento: dataPagamento || null,
      mesRecebimento,
      observacao: venda.observacao,
      valorTotal: Number(venda.valor_total_informado ?? 0),
      valorRecebido,
      valorPendente,
      recebimentoParcial,
      status: venda.status_venda ?? 'FECHADA',
      jaRecebido,
      totais: {
        faturamento,
        gastos,
        lucro,
        margemPercentual,
        temGastosLancados:
          itensDetalhe.some((i) => i.temGastosLancados) ||
          custosDaVenda.length > 0,
      },
      itens: itensDetalhe,
      custosDaVenda,
    };
  }

  async atualizarVenda(
    auth: AuthContext,
    idVenda: string,
    dto: AtualizarVendaDto,
  ) {
    const atual = await this.obterVenda(auth, idVenda);
    const dataVenda = dto.dataVenda ?? atual.dataVenda ?? todayIsoDate();
    await this.assertDataNoRecorte(auth.empresaId, dataVenda);
    if (dto.dataPrevisaoRecebimento) {
      await this.assertDataNoRecorte(
        auth.empresaId,
        dto.dataPrevisaoRecebimento,
      );
    }
    const agora = new Date().toISOString();
    const valorTotal = dto.itens.reduce(
      (acc, item) => acc + item.quantidade * item.valorUnitario,
      0,
    );

    const [cliente] = await this.db.query<{ id_cliente: string; nome: string }>(
      `
      SELECT id_cliente, nome
      FROM ${this.db.table('dim_cliente')}
      WHERE id_cliente = @idCliente
        AND id_empresa = @empresaId
        AND COALESCE(ativo, TRUE) = TRUE
      LIMIT 1
    `,
      { idCliente: dto.idCliente, empresaId: auth.empresaId },
    );
    if (!cliente) {
      throw new BadRequestException(
        'Cliente inválido ou inativo. Cadastre ou selecione um cliente da lista.',
      );
    }

    const resolved = await this.resolverItensCatalogo(dto.itens);
    const dimProdutos = this.buildDimProdutoRows(
      auth,
      resolved.map((r) => r.item),
    );
    const itemRows = resolved.map(({ item, slots }) => {
      const idVendaItem = `vit_${randomUUID().replace(/-/g, '')}`;
      const total = item.quantidade * item.valorUnitario;
      const gastos = (item.gastos ?? []).filter((g) => !doEstoque(g));
      const custoTotal = gastos.reduce(
        (a, g) => a + valoresDoGasto(g).valorTotal,
        0,
      );
      return {
        idVendaItem,
        row: {
          id_venda_item: idVendaItem,
          id_venda: idVenda,
          id_empresa: auth.empresaId,
          id_produto: catalogProductId(item.idProdutoCatalogo),
          linha_produto: item.linha,
          quantidade: item.quantidade,
          valor_unitario: item.valorUnitario,
          valor_total_item: total,
          custo_unitario_estimado:
            item.quantidade > 0 ? custoTotal / item.quantidade : null,
          custo_total_estimado: custoTotal > 0 ? custoTotal : null,
          data_venda: dataVenda,
          id_usuario_criacao: auth.userId,
          criado_em: agora,
          id_usuario_alteracao: auth.userId,
          alterado_em: agora,
          origem: 'CRM_LANCAMENTOS',
          ...slots,
        },
        item,
      };
    });

    const custoRows: Record<string, unknown>[] = [];
    for (const { idVendaItem, item } of itemRows) {
      for (const gasto of (item.gastos ?? []).filter((g) => !doEstoque(g))) {
        custoRows.push(
          this.buildCustoRow(auth, {
            gasto,
            data: dataVenda,
            agora,
            idVenda,
            idVendaItem,
            linhaProduto: item.linha,
            idProdutoConsumido: catalogProductId(item.idProdutoCatalogo),
            destino: 'ITEM_VENDA',
          }),
        );
      }
    }

    const vendas = this.db.table('fato_venda');
    const itens = this.db.table('fato_venda_item');
    const custos = this.db.table('fato_custos_operacionais');
    const fluxo = this.db.table('fato_fluxo_caixa');

    const usoEstoque = await this.db.transaction(async (tx) => {
      await this.upsertDimProdutos(tx, dimProdutos);
      await this.ensurePlanoContas(
        tx,
        auth.empresaId,
        'pc_receita_vendas',
        'RECEITA',
        'Vendas',
        'Recebimento de vendas',
      );

      // O material que a venda tirou volta ao estoque antes de recriar os itens.
      const anteriores = await this.estoque.devolverDaVenda(
        tx,
        auth.empresaId,
        idVenda,
      );

      // Custos de item e os próprios itens são recriados; custos avulsos da venda ficam.
      // A saída de caixa de cada custo apagado cai junto (FK ON DELETE CASCADE).
      await tx.query(
        `
        DELETE FROM ${custos}
        WHERE id_empresa = @empresaId
          AND id_venda = @idVenda
          AND id_venda_item IS NOT NULL
      `,
        { empresaId: auth.empresaId, idVenda },
      );
      await tx.query(
        `
        DELETE FROM ${itens}
        WHERE id_empresa = @empresaId AND id_venda = @idVenda
      `,
        { empresaId: auth.empresaId, idVenda },
      );

      await tx.query(
        `
        UPDATE ${vendas}
        SET id_cliente = @idCliente,
            data_venda = @dataVenda,
            valor_total_informado = @valorTotal,
            observacao = @observacao,
            id_usuario_alteracao = @userId,
            alterado_em = @agora
        WHERE id_empresa = @empresaId AND id_venda = @idVenda
      `,
        {
          empresaId: auth.empresaId,
          idVenda,
          idCliente: dto.idCliente,
          dataVenda,
          valorTotal,
          observacao: dto.observacao ?? null,
          userId: auth.userId,
          agora,
        },
      );

      await tx.insert(
        itens,
        itemRows.map((x) => x.row),
      );
      if (custoRows.length) {
        await tx.insert(custos, custoRows);
        await this.inserirSaidasDeCustos(tx, auth, custoRows, agora);
      }
      const uso = await this.lancarGastosDeEstoque(tx, auth, {
        idVenda,
        dataVenda,
        agora,
        itens: itemRows,
        anteriores,
      });

      const parcelas = await tx.query<{
        id_transacao: string;
        status_financeiro: string | null;
        valor_previsto: number | null;
        valor_realizado: number | null;
      }>(
        `
        SELECT id_transacao, status_financeiro, valor_previsto, valor_realizado
        FROM ${fluxo}
        WHERE id_empresa = @empresaId AND id_venda = @idVenda
          AND UPPER(COALESCE(status_financeiro, '')) <> 'CANCELADO'
      `,
        { empresaId: auth.empresaId, idVenda },
      );

      const recebidas = parcelas.filter((p) =>
        statusRecebido(p.status_financeiro),
      );
      const abertas = parcelas.filter((p) => statusAberto(p.status_financeiro));
      const jaRecebidoValor = roundMoney(
        recebidas.reduce(
          (s, p) => s + Number(p.valor_realizado ?? p.valor_previsto ?? 0),
          0,
        ),
      );
      const valorTotalArred = roundMoney(valorTotal);
      if (valorTotalArred + 0.001 < jaRecebidoValor) {
        throw new BadRequestException(
          'O total da venda não pode ser menor que o valor já recebido',
        );
      }
      const restante = roundMoney(valorTotalArred - jaRecebidoValor);
      const previsaoSaldo = dto.dataPrevisaoRecebimento ?? '';
      if (restante > 0 && !previsaoSaldo) {
        throw new BadRequestException(
          'Informe a previsão de recebimento do saldo',
        );
      }
      const descricaoAberto =
        jaRecebidoValor > 0
          ? `Saldo a receber — ${cliente.nome}`
          : `Recebimento previsto — ${cliente.nome}`;

      await tx.query(
        `
        UPDATE ${fluxo}
        SET data_competencia = @dataVenda,
            id_usuario_alteracao = @userId,
            alterado_em = @agora
        WHERE id_empresa = @empresaId AND id_venda = @idVenda
          AND UPPER(COALESCE(status_financeiro, '')) IN ('RECEBIDO', 'REALIZADO', 'PAGO')
      `,
        {
          empresaId: auth.empresaId,
          idVenda,
          dataVenda,
          userId: auth.userId,
          agora,
        },
      );

      if (restante <= 0) {
        if (abertas.length) {
          await tx.query(
            `
            UPDATE ${fluxo}
            SET status_financeiro = 'CANCELADO',
                id_usuario_alteracao = @userId,
                alterado_em = @agora
            WHERE id_empresa = @empresaId AND id_venda = @idVenda
              AND UPPER(COALESCE(status_financeiro, '')) IN ('PREVISTO', 'PENDENTE', 'ABERTO', 'VENCIDO')
          `,
            { empresaId: auth.empresaId, idVenda, userId: auth.userId, agora },
          );
        }
      } else if (abertas.length === 0) {
        await tx.insert(fluxo, [
          this.linhaFluxoVenda({
            auth,
            idVenda,
            agora,
            dataVencimento: previsaoSaldo,
            dataPagamento: null,
            dataCompetencia: dataVenda,
            valorPrevisto: restante,
            valorRealizado: null,
            status: 'PREVISTO',
            descricao: descricaoAberto,
          }),
        ]);
      } else {
        const [primeira, ...extras] = abertas;
        await tx.query(
          `
          UPDATE ${fluxo}
          SET data_vencimento = @previsao,
              valor_previsto = @restante,
              data_competencia = @dataVenda,
              descricao = @descricao,
              id_usuario_alteracao = @userId,
              alterado_em = @agora
          WHERE id_transacao = @id AND id_empresa = @empresaId
        `,
          {
            previsao: previsaoSaldo,
            restante,
            dataVenda,
            descricao: descricaoAberto,
            userId: auth.userId,
            agora,
            id: primeira.id_transacao,
            empresaId: auth.empresaId,
          },
        );
        for (const extra of extras) {
          await tx.query(
            `
            UPDATE ${fluxo}
            SET status_financeiro = 'CANCELADO',
                id_usuario_alteracao = @userId,
                alterado_em = @agora
            WHERE id_transacao = @id AND id_empresa = @empresaId
          `,
            {
              id: extra.id_transacao,
              empresaId: auth.empresaId,
              userId: auth.userId,
              agora,
            },
          );
        }
      }
      return uso;
    });

    return {
      idVenda,
      idCliente: dto.idCliente,
      cliente: cliente.nome,
      dataVenda,
      dataPrevisaoRecebimento: dto.dataPrevisaoRecebimento,
      valorTotal,
      qtdItens: dto.itens.length,
      qtdGastos: custoRows.length + usoEstoque.gastos,
      jaRecebido: atual.jaRecebido,
      mensagem: `Venda atualizada · ${cliente.nome}${usoEstoque.mensagem}`,
    };
  }

  async excluirVenda(auth: AuthContext, idVenda: string) {
    const existe = await this.vendaExiste(auth.empresaId, idVenda);
    if (!existe) {
      throw new NotFoundException('Venda não encontrada para esta empresa');
    }
    const [dataRow] = await this.db.query<{ data_venda: string }>(
      `
      SELECT data_venda
      FROM ${this.db.table('fato_venda')}
      WHERE id_empresa = @empresaId AND id_venda = @idVenda
      LIMIT 1
    `,
      { empresaId: auth.empresaId, idVenda },
    );
    const recorte = await this.recorte(auth.empresaId);
    if (!dataVisivel(dataRow?.data_venda, recorte.analiseInicio)) {
      throw new NotFoundException('Venda não encontrada para esta empresa');
    }

    const vendas = this.db.table('fato_venda');
    const custos = this.db.table('fato_custos_operacionais');
    const fluxo = this.db.table('fato_fluxo_caixa');

    const [fluxoInfo] = await this.db.query<{
      recebido: boolean;
    }>(
      `
      SELECT EXISTS (
        SELECT 1 FROM ${fluxo}
        WHERE id_empresa = @empresaId
          AND id_venda = @idVenda
          AND UPPER(COALESCE(status_financeiro, '')) IN ('RECEBIDO', 'REALIZADO', 'PAGO')
      ) AS recebido
    `,
      { empresaId: auth.empresaId, idVenda },
    );

    await this.db.transaction(async (tx) => {
      // O material usado na venda volta ao estoque.
      await this.estoque.devolverDaVenda(tx, auth.empresaId, idVenda);
      await tx.query(
        `
        DELETE FROM ${fluxo}
        WHERE id_empresa = @empresaId AND id_venda = @idVenda
      `,
        { empresaId: auth.empresaId, idVenda },
      );
      await tx.query(
        `
        DELETE FROM ${custos}
        WHERE id_empresa = @empresaId AND id_venda = @idVenda
      `,
        { empresaId: auth.empresaId, idVenda },
      );
      // fato_venda_item cascateia via FK ON DELETE CASCADE.
      await tx.query(
        `
        DELETE FROM ${vendas}
        WHERE id_empresa = @empresaId AND id_venda = @idVenda
      `,
        { empresaId: auth.empresaId, idVenda },
      );
    });

    return {
      idVenda,
      jaRecebido: Boolean(fluxoInfo?.recebido),
      mensagem: 'Venda excluída',
    };
  }

  async criarCusto(auth: AuthContext, dto: CriarCustoDto) {
    const dataCusto = dto.dataCusto ?? todayIsoDate();
    if (!dto.associadoAVenda) {
      await this.assertDataNoRecorte(auth.empresaId, dataCusto);
    }
    const agora = new Date().toISOString();

    const paraEstoque = !dto.associadoAVenda && dto.paraEstoque === true;
    if (paraEstoque) {
      const material = await this.estoque.itemDeMaterial(
        this.db,
        dto.idCustoCatalogo,
      );
      if (!material) {
        throw new BadRequestException(
          'Só material (vidro, perfil, ferragem, acessório…) vai para o estoque. Lance este custo como despesa do mês.',
        );
      }
    }

    let mensagem = paraEstoque
      ? 'Compra lançada no estoque. Saiu do caixa hoje e entra na análise quando o material for usado numa venda.'
      : 'Custo lançado como despesa do mês: entrou na análise e saiu do caixa.';
    if (dto.associadoAVenda) {
      if (!dto.idVenda) {
        throw new NotFoundException('Informe a venda para associar o custo');
      }
      const venda = await this.resumoVendaParaCusto(
        auth.empresaId,
        dto.idVenda,
      );
      if (!venda) {
        throw new NotFoundException('Venda não encontrada para esta empresa');
      }
      const recorteVenda = await this.recorte(auth.empresaId);
      if (!dataVisivel(venda.data_venda, recorteVenda.analiseInicio)) {
        throw new NotFoundException('Venda não encontrada para esta empresa');
      }
      const cliente = venda.cliente?.trim() || 'cliente';
      const dataBr = this.asDateString(venda.data_venda)
        .split('-')
        .reverse()
        .join('/');
      mensagem = dataBr
        ? `Custo associado à venda de ${cliente} (${dataBr}). Ele aparece nessa venda e na lista de custos.`
        : `Custo associado à venda de ${cliente}. Ele aparece nessa venda e na lista de custos.`;
    }

    const row = this.buildCustoRow(auth, {
      gasto: {
        idCustoCatalogo: dto.idCustoCatalogo,
        descricao: dto.descricao,
        tipoCusto: dto.tipoCusto,
        espessura: dto.espessura,
        linha: dto.linha,
        valor: dto.valor,
        quantidade: dto.quantidade,
        valorUnitario: dto.valorUnitario,
      },
      data: dataCusto,
      agora,
      idVenda: dto.associadoAVenda ? dto.idVenda : null,
      idVendaItem: null,
      linhaProduto: dto.linha ?? null,
      idProdutoConsumido: null,
      destino: dto.associadoAVenda ? 'VENDA' : 'ESTOQUE',
      observacaoExtra: dto.observacao,
    });
    const gravado = {
      ...row,
      natureza: paraEstoque ? 'COMPRA_ESTOQUE' : null,
    };

    await this.db.transaction(async (tx) => {
      await this.ensureProdutoDeCusto(tx, auth.empresaId, dto.idCustoCatalogo);
      await tx.insert(this.db.table('fato_custos_operacionais'), [gravado]);
      await this.inserirSaidasDeCustos(tx, auth, [gravado], agora);
      if (paraEstoque) {
        await this.estoque.registrarCompra(tx, auth, {
          idCusto: String(row.id_custo),
          idCustoCatalogo: dto.idCustoCatalogo,
          quantidade: Number(row.quantidade),
          valor: Number(row.valor_total_custo),
          data: dataCusto,
        });
      }
    });

    return {
      idCusto: row.id_custo,
      associadoAVenda: dto.associadoAVenda,
      idVenda: dto.idVenda ?? null,
      destino: dto.associadoAVenda ? 'VENDA' : 'ESTOQUE',
      paraEstoque,
      mensagem,
    };
  }

  /** Custos avulsos: estoque e custos da venda (id_venda_item nulo). */
  async listarCustosEstoque(
    auth: AuthContext,
    query: ListarCustosEstoqueQueryDto,
  ) {
    const recorte = await this.recorte(auth.empresaId);
    const custos = this.db.table('fato_custos_operacionais');
    const vendas = this.db.table('fato_venda');
    const clientes = this.db.table('dim_cliente');
    const dia = await carregarDiaInicioPeriodo(this.db, auth.empresaId);
    const periodo = periodoDoMes(
      query.mes?.trim() || mesAtualComercial(dia),
      dia,
    );
    const mes = periodo.mes;
    const { mesInicio, mesFim } = periodo;
    const search = query.q?.trim() ?? '';
    const vinculo = query.vinculo ?? 'todos';
    const params: Record<string, unknown> = {
      empresaId: auth.empresaId,
      analiseInicio: recorte.analiseInicio,
      mesInicio,
      mesFim,
    };

    let vinculoSql = 'AND c.id_venda_item IS NULL';
    if (vinculo === 'estoque') {
      vinculoSql = 'AND c.id_venda IS NULL AND c.id_venda_item IS NULL';
    } else if (vinculo === 'venda') {
      vinculoSql = 'AND c.id_venda IS NOT NULL AND c.id_venda_item IS NULL';
    }

    let searchSql = '';
    if (search) {
      params.q = likeContains(search);
      searchSql = `
        AND (
          COALESCE(c.observacao, '') ILIKE @q
          OR COALESCE(c.tipo_custo, '') ILIKE @q
          OR COALESCE(c.linha_produto, '') ILIKE @q
          OR COALESCE(cl.nome, '') ILIKE @q
        )
      `;
    }

    const rows = await this.db.query<{
      id_custo: string;
      id_venda: string | null;
      data_emissao_nf: string | null;
      tipo_custo: string | null;
      linha_produto: string | null;
      quantidade: number | null;
      valor_unitario: number | null;
      valor_total_custo: number;
      observacao: string | null;
      cliente: string | null;
      data_venda: string | null;
      natureza: string | null;
    }>(
      `
      SELECT
        c.natureza,
        c.id_custo,
        c.id_venda,
        c.data_emissao_nf,
        c.tipo_custo,
        c.linha_produto,
        c.quantidade,
        c.valor_unitario,
        c.valor_total_custo,
        c.observacao,
        cl.nome AS cliente,
        v.data_venda
      FROM ${custos} c
      LEFT JOIN ${vendas} v
        ON v.id_venda = c.id_venda AND v.id_empresa = c.id_empresa
      LEFT JOIN ${clientes} cl
        ON cl.id_cliente = v.id_cliente AND cl.id_empresa = v.id_empresa
      WHERE c.id_empresa = @empresaId
        AND c.data_emissao_nf >= @mesInicio
        AND c.data_emissao_nf < @mesFim
        AND ${sqlCustoVisivel('c', vendas)}
        ${vinculoSql}
        ${searchSql}
      ORDER BY c.data_emissao_nf DESC, c.criado_em DESC
      LIMIT 200
    `,
      params,
    );

    return {
      mes,
      itens: rows.map((r) => this.mapCustoEstoqueResumo(r)),
    };
  }

  async obterCustoEstoque(auth: AuthContext, idCusto: string) {
    const row = await this.buscarCustoEstoqueOuFalhar(auth.empresaId, idCusto);
    await this.assertCustoVisivel(auth.empresaId, row);
    this.assertCustoAvulso(row);
    return this.mapCustoEstoqueDetalhe(row);
  }

  async atualizarCustoEstoque(
    auth: AuthContext,
    idCusto: string,
    dto: AtualizarCustoEstoqueDto,
  ) {
    const row = await this.buscarCustoEstoqueOuFalhar(auth.empresaId, idCusto);
    await this.assertCustoVisivel(auth.empresaId, row);
    this.assertCustoAvulso(row);
    this.assertCustoEditavel(row);

    const { quantidade, valorUnitario, valorTotal } = valoresDoGasto({
      quantidade: dto.quantidade,
      valorUnitario: dto.valorUnitario,
      valor: dto.valor ?? dto.quantidade * dto.valorUnitario,
    });

    const parsed = parseObservacaoCusto(row.observacao);
    const descricao = (dto.descricao?.trim() || parsed.descricao).trim();
    const observacaoLivre =
      dto.observacao !== undefined
        ? dto.observacao.trim() || null
        : parsed.observacao;
    const observacao = montarObservacaoCusto({
      descricao,
      espessura: parsed.espessura,
      destino: parsed.destino,
      observacao: observacaoLivre,
      idCustoCatalogo: parsed.idCustoCatalogo,
    });
    const dataCusto = dto.dataCusto?.trim() || undefined;
    if (dataCusto && !row.id_venda) {
      await this.assertDataNoRecorte(auth.empresaId, dataCusto);
    }

    const agora = new Date().toISOString();
    const custos = this.db.table('fato_custos_operacionais');
    await this.db.transaction(async (tx) => {
      if (row.natureza === 'COMPRA_ESTOQUE') {
        // Só enquanto nada da compra saiu do estoque.
        await this.estoque.atualizarCompra(tx, auth.empresaId, idCusto, {
          quantidade,
          valor: valorTotal,
          data: dataCusto ?? this.asDateString(row.data_emissao_nf),
        });
      }
      await tx.update(
        custos,
        {
          quantidade,
          valor_unitario: valorUnitario,
          valor_total_custo: valorTotal,
          observacao,
          ...(dataCusto
            ? { data_emissao_nf: dataCusto, data_ocorrencia: dataCusto }
            : {}),
          id_usuario_alteracao: auth.userId,
          alterado_em: agora,
        },
        { id_custo: idCusto, id_empresa: auth.empresaId },
      );
      const dataSaida = dataCusto ?? this.asDateString(row.data_emissao_nf);
      const alteradas = await tx.query<{ id_transacao: string }>(
        `
        UPDATE ${this.db.table('fato_fluxo_caixa')}
        SET valor_previsto = @valor,
            valor_realizado = @valor,
            data_vencimento = @data,
            data_pagamento = @data,
            data_competencia = @data,
            descricao = @descricao,
            id_usuario_alteracao = @userId,
            alterado_em = now()
        WHERE id_empresa = @empresaId
          AND id_custo_operacional = @idCusto
          AND UPPER(status_financeiro) <> 'CANCELADO'
        RETURNING id_transacao
      `,
        {
          valor: valorTotal,
          data: dataSaida,
          descricao: descricaoSaidaCusto(descricao),
          userId: auth.userId,
          empresaId: auth.empresaId,
          idCusto,
        },
      );
      if (!alteradas.length) {
        await this.inserirSaidasDeCustos(
          tx,
          auth,
          [
            {
              id_custo: idCusto,
              valor_total_custo: valorTotal,
              data_emissao_nf: dataSaida,
              observacao,
            },
          ],
          agora,
        );
      }
    });

    return {
      idCusto,
      quantidade,
      valorUnitario,
      valor: valorTotal,
      mensagem: row.id_venda
        ? 'Custo da venda atualizado'
        : 'Custo de estoque atualizado',
    };
  }

  async excluirCustoEstoque(auth: AuthContext, idCusto: string) {
    const row = await this.buscarCustoEstoqueOuFalhar(auth.empresaId, idCusto);
    await this.assertCustoVisivel(auth.empresaId, row);
    this.assertCustoAvulso(row);
    this.assertCustoEditavel(row);

    const custos = this.db.table('fato_custos_operacionais');
    // A saída de caixa do custo cai junto (FK ON DELETE CASCADE).
    await this.db.transaction(async (tx) => {
      if (row.natureza === 'COMPRA_ESTOQUE') {
        // Só enquanto nada da compra saiu do estoque.
        await this.estoque.removerCompra(tx, auth.empresaId, idCusto);
      }
      await tx.remove(custos, {
        id_custo: idCusto,
        id_empresa: auth.empresaId,
      });
    });

    return {
      idCusto,
      mensagem: row.id_venda
        ? 'Custo removido da venda e da análise'
        : 'Custo de estoque excluído',
    };
  }

  private async assertCustoVisivel(
    empresaId: string,
    row: {
      id_venda: string | null;
      data_emissao_nf: string | null;
      data_venda: string | null;
    },
  ) {
    const { analiseInicio } = await this.recorte(empresaId);
    const visivel = row.id_venda
      ? dataVisivel(row.data_venda, analiseInicio)
      : dataVisivel(row.data_emissao_nf, analiseInicio);
    if (!visivel) {
      throw new NotFoundException('Custo não encontrado');
    }
  }

  /** Perda na contagem é ajuste do estoque: não se edita como custo. */
  private assertCustoEditavel(row: { natureza: string | null }) {
    if (row.natureza === 'PERDA_ESTOQUE') {
      throw new BadRequestException(
        'Esta perda veio da contagem do estoque e não pode ser alterada aqui.',
      );
    }
  }

  private assertCustoAvulso(row: { id_venda_item: string | null }) {
    if (row.id_venda_item) {
      throw new BadRequestException(
        'Este custo faz parte de um item da venda. Edite pela venda.',
      );
    }
  }

  private async buscarCustoEstoqueOuFalhar(empresaId: string, idCusto: string) {
    const custos = this.db.table('fato_custos_operacionais');
    const vendas = this.db.table('fato_venda');
    const clientes = this.db.table('dim_cliente');
    const [row] = await this.db.query<{
      id_custo: string;
      id_venda: string | null;
      id_venda_item: string | null;
      data_emissao_nf: string | null;
      tipo_custo: string | null;
      linha_produto: string | null;
      quantidade: number | null;
      valor_unitario: number | null;
      valor_total_custo: number;
      observacao: string | null;
      cliente: string | null;
      data_venda: string | null;
      natureza: string | null;
    }>(
      `
      SELECT
        c.id_custo, c.id_venda, c.id_venda_item, c.data_emissao_nf, c.tipo_custo,
        c.linha_produto, c.quantidade, c.valor_unitario, c.valor_total_custo,
        c.observacao, cl.nome AS cliente, v.data_venda, c.natureza
      FROM ${custos} c
      LEFT JOIN ${vendas} v
        ON v.id_venda = c.id_venda AND v.id_empresa = c.id_empresa
      LEFT JOIN ${clientes} cl
        ON cl.id_cliente = v.id_cliente AND cl.id_empresa = v.id_empresa
      WHERE c.id_empresa = @empresaId AND c.id_custo = @idCusto
      LIMIT 1
    `,
      { empresaId, idCusto },
    );
    if (!row) {
      throw new NotFoundException('Custo não encontrado');
    }
    return row;
  }

  private mapCustoEstoqueResumo(r: {
    id_custo: string;
    id_venda?: string | null;
    data_emissao_nf: string | null;
    tipo_custo: string | null;
    linha_produto: string | null;
    quantidade: number | null;
    valor_unitario: number | null;
    valor_total_custo: number;
    observacao: string | null;
    cliente?: string | null;
    data_venda?: string | null;
    natureza?: string | null;
  }) {
    const valor = Number(r.valor_total_custo ?? 0);
    const quantidade =
      r.quantidade != null && Number(r.quantidade) > 0
        ? Number(r.quantidade)
        : 1;
    const valorUnitario =
      r.valor_unitario != null && Number.isFinite(Number(r.valor_unitario))
        ? Number(r.valor_unitario)
        : valor / quantidade;
    const parsed = parseObservacaoCusto(r.observacao);
    const descricao = parsed.descricao;
    const dataCusto = this.asDateString(r.data_emissao_nf);
    const dataVenda = this.asDateString(r.data_venda ?? null);
    return {
      idCusto: r.id_custo,
      dataCusto,
      tipoCusto: r.tipo_custo,
      linha: r.linha_produto,
      descricao,
      observacao: parsed.observacao,
      quantidade,
      valorUnitario,
      valor,
      idCustoCatalogo: parsed.idCustoCatalogo,
      /** NULL = despesa do mês; COMPRA_ESTOQUE; PERDA_ESTOQUE. */
      natureza: r.natureza ?? null,
      associadoAVenda: Boolean(r.id_venda),
      idVenda: r.id_venda ?? null,
      cliente: r.cliente?.trim() || null,
      dataVenda: dataVenda || null,
      rotulo: [
        dataCusto ? dataCusto.split('-').reverse().join('/') : null,
        r.tipo_custo,
        descricao,
        parsed.observacao,
        r.cliente?.trim() || null,
        `R$ ${valor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      ]
        .filter(Boolean)
        .join(' · '),
    };
  }

  private mapCustoEstoqueDetalhe(r: {
    id_custo: string;
    id_venda: string | null;
    data_emissao_nf: string | null;
    tipo_custo: string | null;
    linha_produto: string | null;
    quantidade: number | null;
    valor_unitario: number | null;
    valor_total_custo: number;
    observacao: string | null;
    cliente?: string | null;
    data_venda?: string | null;
    natureza?: string | null;
  }) {
    const resumo = this.mapCustoEstoqueResumo(r);
    return {
      ...resumo,
      associadoAVenda: Boolean(r.id_venda),
      idVenda: r.id_venda,
    };
  }

  private async resumoVendaParaCusto(empresaId: string, idVenda: string) {
    const vendas = this.db.table('fato_venda');
    const clientes = this.db.table('dim_cliente');
    const [row] = await this.db.query<{
      id_venda: string;
      data_venda: string | null;
      cliente: string | null;
    }>(
      `
      SELECT v.id_venda, v.data_venda, c.nome AS cliente
      FROM ${vendas} v
      LEFT JOIN ${clientes} c
        ON c.id_cliente = v.id_cliente AND c.id_empresa = v.id_empresa
      WHERE v.id_empresa = @empresaId AND v.id_venda = @idVenda
      LIMIT 1
    `,
      { empresaId, idVenda },
    );
    return row ?? null;
  }

  private async vendaExiste(empresaId: string, idVenda: string) {
    const vendas = this.db.table('fato_venda');
    const rows = await this.db.query<{ id_venda: string }>(
      `
      SELECT id_venda
      FROM ${vendas}
      WHERE id_empresa = @empresaId AND id_venda = @idVenda
      LIMIT 1
    `,
      { empresaId, idVenda },
    );
    return rows.length > 0;
  }

  private async resolverItensCatalogo(itens: ItemVendaDto[]) {
    const resolved = [];
    for (const item of itens) {
      resolved.push(await this.resolverItemCatalogo(item));
    }
    return resolved;
  }

  private async resolverItemCatalogo(item: ItemVendaDto) {
    const catalogo = this.db.catalogTable('ctl_produtos');
    const dimLinha = this.db.catalogTable('dim_linha');
    const [linhaRow] = await this.db.query<{ cor_principal: string | null }>(
      `
      SELECT cor_principal
      FROM ${dimLinha}
      WHERE UPPER(codigo) = UPPER(@linha)
      LIMIT 1
    `,
      { linha: item.linha },
    );
    const politica = politicaDaLinha(item.linha, linhaRow?.cor_principal);
    let tipo: TipoCorPrincipal;
    try {
      tipo = tipoEfetivo({
        politica,
        tipoInformado: item.tipoCorPrincipal,
      });
    } catch (err) {
      throw new BadRequestException(
        err instanceof Error
          ? err.message
          : 'Escolha se a cor principal é perfil, vidro ou acessórios',
      );
    }

    const corPrincipal = item.cor?.trim();
    if (!corPrincipal) {
      throw new BadRequestException(
        'Informe a cor principal em todos os itens',
      );
    }

    const corFilter =
      politica === 'PERGUNTAR'
        ? `cor = '${COR_SENTINELA}'`
        : 'UPPER(cor) = UPPER(@cor)';
    const [sku] = await this.db.query<{
      id_produto: number;
      unidade_venda: string;
    }>(
      `
      SELECT id_produto, unidade_venda
      FROM ${catalogo}
      WHERE ativo = TRUE
        AND UPPER(linha) = UPPER(@linha)
        AND UPPER(produto) = UPPER(@produto)
        AND ${corFilter}
      LIMIT 1
    `,
      {
        linha: item.linha,
        produto: item.produto,
        cor: corPrincipal,
      },
    );
    if (!sku) {
      throw new BadRequestException(
        politica === 'PERGUNTAR'
          ? `Não há produto âncora para ${item.linha} · ${item.produto}.`
          : 'Preencha linha, produto e cor com uma combinação válida do catálogo',
      );
    }

    if (politica === 'PERGUNTAR') {
      await this.assertCorDim(tipo, corPrincipal);
    }
    const extras: Array<[TipoCorPrincipal, string | null | undefined]> = [
      ['PERFIL', item.corPerfil],
      ['VIDRO', item.corVidro],
      ['ACESSORIO', item.corAcessorio],
    ];
    for (const [slot, valor] of extras) {
      if (slot === tipo) continue;
      const trimmed = valor?.trim();
      if (trimmed) await this.assertCorDim(slot, trimmed);
    }

    const slots = slotsDoItem({
      tipo,
      corPrincipal,
      corPerfil: item.corPerfil,
      corVidro: item.corVidro,
      corAcessorio: item.corAcessorio,
    });

    return {
      item: {
        ...item,
        idProdutoCatalogo: Number(sku.id_produto),
        unidadeVenda: item.unidadeVenda ?? sku.unidade_venda,
        tipoCorPrincipal: tipo,
      },
      slots,
    };
  }

  private async assertCorDim(aplicavel: TipoCorPrincipal, cor: string) {
    const table = this.db.catalogTable('dim_cor');
    const [row] = await this.db.query<{ codigo: string }>(
      `
      SELECT codigo
      FROM ${table}
      WHERE ativo = TRUE
        AND codigo = @cor
        AND (
          UPPER(aplicavel_a) = UPPER(@aplicavel)
          OR UPPER(aplicavel_a) = 'AMBOS'
        )
      LIMIT 1
    `,
      { cor, aplicavel },
    );
    if (!row) {
      throw new BadRequestException(
        `A cor ${cor} não vale para ${aplicavel.toLowerCase()}.`,
      );
    }
  }

  private buildDimProdutoRows(_auth: AuthContext, itens: ItemVendaDto[]) {
    const map = new Map<string, Record<string, unknown>>();
    for (const item of itens) {
      const id = catalogProductId(item.idProdutoCatalogo);
      if (map.has(id)) continue;
      map.set(id, {
        id_produto: id,
        // SKU do catálogo é compartilhado: nenhuma empresa é dona dele.
        id_empresa: null,
        nome_produto: item.produto,
        tipo_item: item.produto,
        linha_produto: item.linha,
        unidade_medida: item.unidadeVenda ?? 'UN',
      });
    }
    return [...map.values()];
  }

  /** A dimensão é compartilhada entre lançamentos: só o primeiro cadastra. */
  private async upsertDimProdutos(
    tx: Queryable,
    rows: Record<string, unknown>[],
  ) {
    if (!rows.length) return;

    for (const row of rows) {
      await tx.query(
        `
        INSERT INTO ${this.db.table('dim_produto')}
          (id_produto, id_empresa, nome_produto, tipo_item, linha_produto, unidade_medida)
        VALUES (@idProduto, @idEmpresa, @nomeProduto, @tipoItem, @linhaProduto, @unidadeMedida)
        ON CONFLICT (id_produto) DO NOTHING
      `,
        {
          idProduto: row.id_produto,
          idEmpresa: row.id_empresa,
          nomeProduto: row.nome_produto,
          tipoItem: row.tipo_item,
          linhaProduto: row.linha_produto,
          unidadeMedida: row.unidade_medida,
        },
      );
    }
  }

  /**
   * Custo lançado fora de uma venda consome um insumo do catálogo, não um SKU
   * comercial. Registra esse insumo na dimensão para o custo ter produto real.
   */
  private async ensureProdutoDeCusto(
    tx: Queryable,
    _empresaId: string,
    idCustoCatalogo: number,
  ) {
    const idProduto = catalogCostProductId(idCustoCatalogo);
    // Insumo do catálogo é compartilhado: id_empresa fica NULL.
    await tx.query(
      `
      INSERT INTO ${this.db.table('dim_produto')}
        (id_produto, id_empresa, nome_produto, tipo_item, linha_produto, unidade_medida)
      SELECT
        @idProduto,
        NULL,
        c.descricao,
        c.tipo_custo,
        c.linha,
        COALESCE(c.unidade_custo, 'UN')
      FROM ${this.db.catalogTable('ctl_custos')} c
      WHERE c.id_custo = @idCustoCatalogo
      ON CONFLICT (id_produto) DO NOTHING
    `,
      { idProduto, idCustoCatalogo },
    );
    return idProduto;
  }

  /**
   * Gastos "saiu do estoque" da venda: baixa quantidade e valor do estoque
   * pelo método da empresa. O que o estoque não cobre vira compra para a
   * venda pelo preço informado (sai do caixa). Edição: o mesmo uso de antes
   * repete o custo da época.
   */
  private async lancarGastosDeEstoque(
    tx: Queryable,
    auth: AuthContext,
    opts: {
      idVenda: string;
      dataVenda: string;
      agora: string;
      itens: Array<{ idVendaItem: string; item: ItemVendaDto }>;
      anteriores: SaidaAnterior[];
    },
  ): Promise<{ gastos: number; mensagem: string }> {
    const sobra = [...opts.anteriores];
    let gastos = 0;
    let valorEstoque = 0;
    let valorFaltou = 0;

    for (const { idVendaItem, item } of opts.itens) {
      for (const gasto of (item.gastos ?? []).filter(doEstoque)) {
        const quantidade = q4(gasto.quantidade);
        const idx = sobra.findIndex(
          (a) =>
            a.idCustoCatalogo === Number(gasto.idCustoCatalogo) &&
            q4(a.quantidade) === quantidade,
        );
        const repetir = idx >= 0 ? sobra.splice(idx, 1)[0] : undefined;
        const idProdutoConsumido = catalogProductId(item.idProdutoCatalogo);
        const saida = await this.estoque.retirar(tx, auth, {
          idCustoCatalogo: Number(gasto.idCustoCatalogo),
          quantidade,
          data: opts.dataVenda,
          tipo: 'CONSUMO_VENDA',
          idVenda: opts.idVenda,
          idVendaItem,
          idProdutoConsumido,
          linhaProduto: item.linha,
          agora: opts.agora,
          repetir,
        });
        if (saida.quantidade > 0) {
          gastos += 1;
          valorEstoque += saida.valor;
        }
        if (saida.faltam <= 0) continue;

        const unitario = Number(gasto.valorUnitarioFaltante);
        if (gasto.valorUnitarioFaltante == null || !(unitario > 0)) {
          throw new BadRequestException({
            statusCode: 400,
            code: 'ESTOQUE_INSUFICIENTE',
            message: `Faltam ${saida.faltam.toLocaleString('pt-BR')} de "${gasto.descricao}" no estoque. Informe quanto foi pago por unidade no que faltou: esse valor sai do caixa.`,
            idCustoCatalogo: Number(gasto.idCustoCatalogo),
            faltam: saida.faltam,
          });
        }
        const row = this.buildCustoRow(auth, {
          gasto: {
            ...gasto,
            origem: 'COMPRA',
            quantidade: saida.faltam,
            valorUnitario: unitario,
            valor: saida.faltam * unitario,
          },
          data: opts.dataVenda,
          agora: opts.agora,
          idVenda: opts.idVenda,
          idVendaItem,
          linhaProduto: item.linha,
          idProdutoConsumido,
          destino: 'ITEM_VENDA',
          observacaoExtra: 'Faltou no estoque: comprado para esta venda',
        });
        await tx.insert(this.db.table('fato_custos_operacionais'), [row]);
        await this.inserirSaidasDeCustos(tx, auth, [row], opts.agora);
        gastos += 1;
        valorFaltou += Number(row.valor_total_custo);
      }
    }

    if (!gastos) return { gastos: 0, mensagem: '' };
    await this.recalcularCustoDosItens(tx, auth.empresaId, opts.idVenda);
    const reais = (v: number) =>
      v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    const partes = [
      valorEstoque > 0 ? `${reais(valorEstoque)} de material do estoque` : null,
      valorFaltou > 0
        ? `${reais(valorFaltou)} do que faltou saiu do caixa`
        : null,
    ].filter(Boolean);
    return {
      gastos,
      mensagem: partes.length ? ` · ${partes.join(' · ')}` : '',
    };
  }

  /** Custo estimado do item = soma dos custos gravados nele (compra + estoque). */
  private async recalcularCustoDosItens(
    tx: Queryable,
    empresaId: string,
    idVenda: string,
  ) {
    await tx.query(
      `
      UPDATE ${this.db.table('fato_venda_item')} i
      SET custo_total_estimado = NULLIF(c.total, 0),
          custo_unitario_estimado = CASE
            WHEN i.quantidade > 0 THEN c.total / i.quantidade
          END
      FROM (
        SELECT id_venda_item, SUM(valor_total_custo) AS total
        FROM ${this.db.table('fato_custos_operacionais')}
        WHERE id_empresa = @empresaId
          AND id_venda = @idVenda
          AND id_venda_item IS NOT NULL
        GROUP BY id_venda_item
      ) c
      WHERE i.id_venda_item = c.id_venda_item
        AND i.id_empresa = @empresaId
    `,
      { empresaId, idVenda },
    );
  }

  private buildCustoRow(
    auth: AuthContext,
    opts: {
      gasto: GastoItemDto;
      data: string;
      agora: string;
      idVenda: string | null | undefined;
      idVendaItem: string | null;
      linhaProduto: string | null;
      idProdutoConsumido: string | null;
      destino: 'ITEM_VENDA' | 'VENDA' | 'ESTOQUE';
      observacaoExtra?: string;
    },
  ) {
    const { quantidade, valorUnitario, valorTotal } = valoresDoGasto(
      opts.gasto,
    );
    const observacao = montarObservacaoCusto({
      descricao: opts.gasto.descricao,
      espessura: opts.gasto.espessura,
      destino: opts.destino,
      observacao: opts.observacaoExtra,
      idCustoCatalogo: opts.gasto.idCustoCatalogo,
    });

    return {
      id_custo: `cst_${randomUUID().replace(/-/g, '')}`,
      id_empresa: auth.empresaId,
      // Obra e fornecedor só são conhecidos em lançamentos com origem em NF.
      id_projeto: null,
      id_produto_consumido:
        opts.idProdutoConsumido ??
        catalogCostProductId(opts.gasto.idCustoCatalogo),
      id_fornecedor: null,
      quantidade,
      valor_unitario: valorUnitario,
      valor_total_custo: valorTotal,
      data_emissao_nf: opts.data,
      id_venda: opts.idVenda ?? null,
      id_venda_item: opts.idVendaItem,
      linha_produto: opts.linhaProduto,
      tipo_custo: opts.gasto.tipoCusto ?? 'OPERACIONAL',
      id_motivo_custo: null,
      etapa_ocorrencia: null,
      quantidade_perdida: null,
      id_funcionario_responsavel: null,
      id_custo_origem: null,
      observacao,
      data_ocorrencia: opts.data,
      id_usuario_criacao: auth.userId,
      criado_em: opts.agora,
      id_usuario_alteracao: null,
      alterado_em: null,
      origem: 'CRM_LANCAMENTOS',
    };
  }

  private async ensurePlanoContas(
    tx: Queryable,
    empresaId: string,
    idConta: string,
    tipoConta: string,
    categoria: string,
    subcategoria: string,
  ) {
    await tx.query(
      `
      INSERT INTO ${this.db.table('dim_plano_contas')}
        (id_conta, id_empresa, tipo_conta, categoria, subcategoria)
      VALUES (@idConta, @empresaId, @tipoConta, @categoria, @subcategoria)
      ON CONFLICT (id_conta) DO NOTHING
    `,
      { idConta, empresaId, tipoConta, categoria, subcategoria },
    );
    return idConta;
  }

  /**
   * Cada custo variável sai do caixa na própria data, já pago.
   * Sem id_venda de propósito: as somas de recebimento da venda leem o fluxo
   * por id_venda e não podem misturar saídas.
   */
  private async inserirSaidasDeCustos(
    tx: Queryable,
    auth: AuthContext,
    custos: Record<string, unknown>[],
    agora: string,
  ) {
    // Uso do estoque e perda na contagem não saem do caixa (já saiu na compra).
    custos = custos.filter(
      (c) => c.natureza !== 'CONSUMO_ESTOQUE' && c.natureza !== 'PERDA_ESTOQUE',
    );
    if (!custos.length) return;
    await this.ensurePlanoContas(
      tx,
      auth.empresaId,
      PLANO_CUSTO_VARIAVEL,
      'CUSTO VARIAVEL',
      'Custos variáveis',
      'Material, compras e serviços',
    );
    const rows = custos.map((c) => {
      const data = String(c.data_emissao_nf).slice(0, 10);
      const valor = Number(c.valor_total_custo);
      const { descricao } = parseObservacaoCusto(
        (c.observacao as string | null) ?? null,
      );
      return {
        id_transacao: novoIdFluxo(),
        id_empresa: auth.empresaId,
        tipo_movimentacao: 'SAIDA',
        id_plano_contas: PLANO_CUSTO_VARIAVEL,
        id_projeto: null,
        data_vencimento: data,
        data_pagamento: data,
        valor_previsto: valor,
        valor_realizado: valor,
        metodo_pagamento: null,
        status_financeiro: 'PAGO',
        data_competencia: data,
        id_despesa_fixa: null,
        id_venda: null,
        id_custo_operacional: c.id_custo,
        descricao: descricaoSaidaCusto(descricao),
        id_usuario_criacao: auth.userId,
        criado_em: agora,
        id_usuario_alteracao: null,
        alterado_em: null,
        origem: 'CUSTO_VARIAVEL',
      };
    });
    await tx.insert(this.db.table('fato_fluxo_caixa'), rows);
  }

  private linhaFluxoVenda(opts: {
    auth: AuthContext;
    idVenda: string;
    agora: string;
    dataVencimento: string;
    dataPagamento: string | null;
    dataCompetencia: string;
    valorPrevisto: number;
    valorRealizado: number | null;
    status: string;
    descricao: string;
  }): Record<string, unknown> {
    return {
      id_transacao: novoIdFluxo(),
      id_empresa: opts.auth.empresaId,
      tipo_movimentacao: 'ENTRADA',
      id_plano_contas: 'pc_receita_vendas',
      id_projeto: null,
      data_vencimento: opts.dataVencimento,
      data_pagamento: opts.dataPagamento,
      valor_previsto: opts.valorPrevisto,
      valor_realizado: opts.valorRealizado,
      metodo_pagamento: null,
      status_financeiro: opts.status,
      data_competencia: opts.dataCompetencia,
      id_despesa_fixa: null,
      id_venda: opts.idVenda,
      descricao: opts.descricao,
      id_usuario_criacao: opts.auth.userId,
      criado_em: opts.agora,
      id_usuario_alteracao: null,
      alterado_em: null,
      origem: 'CRM_LANCAMENTOS',
    };
  }

  private asDateString(value: string | null): string {
    if (!value) return '';
    return value.slice(0, 10);
  }
}
