import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleInit,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { AuthContext } from '../auth/auth-context';
import { DatabaseService, type Queryable } from '../database/database.service';
import {
  carregarDiaInicioPeriodo,
  carregarRecorteAnalise,
  dataVencimentoNoPeriodo,
  hojeBrasil,
  instanteDoDia,
  mesAtualComercial,
  nextMonth,
  normalizarDiaInicio,
  periodoDoMes,
  sqlDataVisivel,
  validarDataPagamento,
} from '../periodo/periodo';
import {
  CATEGORIAS_CUSTO_FIXO,
  categoriaIdFromPlanoContas,
  getCategoriaCustoFixo,
  planoContasIdFromCategoria,
} from './categorias';
import {
  type AtualizarDespesaFixaDto,
  type CriarDespesaFixaDto,
} from './dto/despesas-fixas.dto';

type DespesaRow = {
  id_despesa_fixa: string;
  id_empresa: string;
  id_plano_contas: string;
  descricao: string;
  valor_mensal: number;
  dia_vencimento: number;
  data_inicio: string;
  data_fim: string | null;
  ativo: boolean;
  observacao: string | null;
};

const CAMPOS = `
  id_despesa_fixa, id_empresa, id_plano_contas, descricao,
  valor_mensal, dia_vencimento, data_inicio, data_fim, ativo, observacao
`;

const STATUS_EM_ABERTO = new Set(['PREVISTO', 'PENDENTE', 'ABERTO', 'VENCIDO']);

/** Vencimentos que o retroativo lança como pagos: [início da análise, hoje). */
export function datasRetroativas(
  vencimentos: string[],
  inicio: string,
  hoje: string,
): string[] {
  return vencimentos.filter((d) => d >= inicio && d < hoje);
}

/** Meses à frente gerados no fluxo quando o custo não tem término. */
const HORIZONTE_MESES_SEM_FIM = 18;

@Injectable()
export class DespesasFixasService implements OnModuleInit {
  private readonly logger = new Logger(DespesasFixasService.name);
  /** YYYY-MM-DD (America/Sao_Paulo) da última rotina diária. */
  private lastRotinaDia1: string | null = null;
  private rotinaTimer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly db: DatabaseService) {}

  onModuleInit() {
    void this.talvezRodarInicioMes();
    this.rotinaTimer = setInterval(
      () => void this.talvezRodarInicioMes(),
      60 * 60 * 1000,
    );
  }

  private get tabela() {
    return this.db.table('cad_despesa_fixa');
  }

  /** O mesmo "hoje" em todo o serviço: rotina, previsões, retroativo e pagamento. */
  private hojeBrasil(): string {
    return hojeBrasil();
  }

  /** Uma vez por dia: no dia de corte de cada empresa, abre o período comercial. */
  private async talvezRodarInicioMes() {
    const hoje = this.hojeBrasil();
    if (this.lastRotinaDia1 === hoje) return;
    try {
      await this.rotinaInicioMes();
      this.lastRotinaDia1 = hoje;
    } catch (err) {
      this.logger.error(
        `Falha na rotina do dia 1 (${hoje}): ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  /**
   * No dia de corte de cada empresa:
   * - marca saídas atrasadas como VENCIDO
   * - garante a parcela do período comercial corrente e a do próximo
   */
  async rotinaInicioMes() {
    const hoje = this.hojeBrasil();
    const diaHoje = Number(hoje.slice(8, 10));
    const fluxo = this.db.table('fato_fluxo_caixa');
    const empresas = await this.db.query<{
      id_empresa: string;
      dia_inicio_periodo: number | null;
      analise_inicio: string | null;
    }>(
      `
      SELECT e.id_empresa, e.dia_inicio_periodo, e.analise_inicio
      FROM ${this.db.table('dim_empresa')} e
      WHERE EXISTS (
        SELECT 1
        FROM ${this.tabela} d
        WHERE d.id_empresa = e.id_empresa
          AND d.ativo = TRUE
      )
    `,
    );
    const doCorte = empresas.filter(
      (empresa) => normalizarDiaInicio(empresa.dia_inicio_periodo) === diaHoje,
    );

    let vencidas = 0;
    let criadas = 0;
    for (const empresa of doCorte) {
      const [row] = await this.db.query<{ n: number }>(
        `
        WITH u AS (
          UPDATE ${fluxo}
          SET status_financeiro = 'VENCIDO',
              alterado_em = now()
          WHERE id_empresa = @empresaId
            AND UPPER(tipo_movimentacao) IN ('SAIDA', 'DESPESA', 'PAGAMENTO')
            AND id_despesa_fixa IS NOT NULL
            AND data_vencimento < @hoje::date
            AND ${sqlDataVisivel('data_vencimento')}
            AND UPPER(status_financeiro) IN ('PREVISTO', 'PENDENTE', 'ABERTO')
          RETURNING 1
        )
        SELECT count(*)::int AS n FROM u
      `,
        {
          empresaId: empresa.id_empresa,
          hoje,
          analiseInicio: empresa.analise_inicio,
        },
      );
      vencidas += row?.n ?? 0;
      criadas += await this.garantirParcelasMesAtual(empresa.id_empresa);
    }

    this.logger.log(
      `Rotina do corte (dia ${diaHoje}): ${vencidas} parcela(s) → VENCIDO · ${criadas} parcela(s) criadas · ${doCorte.length} empresa(s)`,
    );
    return { vencidas, parcelasCriadas: criadas };
  }

  /** Garante as parcelas do período comercial corrente e do próximo. */
  async garantirParcelasMesAtual(empresaId: string): Promise<number> {
    const diaInicio = await carregarDiaInicioPeriodo(this.db, empresaId);
    const hoje = this.hojeBrasil();
    const mes = mesAtualComercial(diaInicio, this.instanteDoDia(hoje));
    const atual = await this.garantirParcelasDoPeriodo(
      empresaId,
      mes,
      diaInicio,
      hoje,
    );
    const proximo = await this.garantirParcelasDoPeriodo(
      empresaId,
      nextMonth(mes),
      diaInicio,
      hoje,
    );
    return atual + proximo;
  }

  private instanteDoDia(ymd: string): Date {
    return instanteDoDia(ymd);
  }

  /** Cria a parcela que falta na janela comercial, sem mexer nas que já existem. */
  private async garantirParcelasDoPeriodo(
    empresaId: string,
    mes: string,
    diaInicio: number,
    hoje: string,
  ): Promise<number> {
    const fluxo = this.db.table('fato_fluxo_caixa');
    const periodo = periodoDoMes(mes, diaInicio);
    const recorte = await carregarRecorteAnalise(this.db, empresaId);
    const faltantes = await this.db.query<DespesaRow>(
      `
      SELECT ${CAMPOS}
      FROM ${this.tabela} d
      WHERE d.id_empresa = @empresaId
        AND d.ativo = TRUE
        AND d.data_inicio < @mesFim::date
        AND (d.data_fim IS NULL OR d.data_fim >= @mesInicio::date)
        AND NOT EXISTS (
          SELECT 1
          FROM ${fluxo} f
          WHERE f.id_empresa = d.id_empresa
            AND f.id_despesa_fixa = d.id_despesa_fixa
            AND f.data_vencimento >= @mesInicio::date
            AND f.data_vencimento < @mesFim::date
            AND UPPER(f.status_financeiro) <> 'CANCELADO'
        )
    `,
      {
        empresaId,
        mesInicio: periodo.mesInicio,
        mesFim: periodo.mesFim,
      },
    );

    const agora = new Date().toISOString();
    const rows = faltantes.flatMap((d) => {
      const dataVenc = dataVencimentoNoPeriodo(
        mes,
        diaInicio,
        Number(d.dia_vencimento),
      );
      if (dataVenc < String(d.data_inicio).slice(0, 10)) return [];
      if (recorte.analiseInicio && dataVenc < recorte.analiseInicio) return [];
      if (d.data_fim && dataVenc > String(d.data_fim).slice(0, 10)) return [];
      return [
        {
          id_transacao: `flx_${randomUUID().replace(/-/g, '').slice(0, 18)}`,
          id_empresa: empresaId,
          tipo_movimentacao: 'SAIDA',
          id_plano_contas: d.id_plano_contas,
          id_projeto: null,
          data_vencimento: dataVenc,
          data_pagamento: null,
          valor_previsto: d.valor_mensal,
          valor_realizado: null,
          metodo_pagamento: null,
          status_financeiro: dataVenc < hoje ? 'VENCIDO' : 'PREVISTO',
          data_competencia: dataVenc,
          id_despesa_fixa: d.id_despesa_fixa,
          id_venda: null,
          descricao: d.descricao,
          id_usuario_criacao: 'system-rotina-mes',
          criado_em: agora,
          id_usuario_alteracao: null,
          alterado_em: null,
          origem: 'RECORRENCIA',
        },
      ];
    });

    if (!rows.length) return 0;
    await this.db.insert(fluxo, rows);
    return rows.length;
  }

  listarCategorias() {
    return {
      itens: CATEGORIAS_CUSTO_FIXO.map((c) => ({
        id: c.id,
        label: c.label,
        categoria: c.categoria,
        subcategoria: c.subcategoria,
      })),
    };
  }

  async listar(auth: AuthContext) {
    await this.garantirParcelasMesAtual(auth.empresaId);
    void this.talvezRodarInicioMes();
    const diaInicio = await carregarDiaInicioPeriodo(this.db, auth.empresaId);
    const hoje = this.hojeBrasil();
    const mes = mesAtualComercial(diaInicio, this.instanteDoDia(hoje));
    const periodo = periodoDoMes(mes, diaInicio);
    const recorte = await carregarRecorteAnalise(this.db, auth.empresaId);
    const corte = sqlDataVisivel('f.data_vencimento');
    const rows = await this.db.query<
      DespesaRow & {
        proxima_parcela_id: string | null;
        proxima_parcela_vencimento: string | null;
        proxima_parcela_status: string | null;
        parcela_mes_atual_status: string | null;
        parcela_mes_atual_id: string | null;
        qtd_pagamentos: number;
        ultimo_pagamento: string | null;
        parcela_ciclo_paga_id: string | null;
        parcela_ciclo_paga_vencimento: string | null;
        parcela_ciclo_paga_em: string | null;
      }
    >(
      `
      SELECT
        d.id_despesa_fixa, d.id_empresa, d.id_plano_contas, d.descricao,
        d.valor_mensal, d.dia_vencimento, d.data_inicio, d.data_fim, d.ativo,
        d.observacao,
        prox.id_transacao AS proxima_parcela_id,
        prox.data_vencimento AS proxima_parcela_vencimento,
        prox.status_financeiro AS proxima_parcela_status,
        mes.id_transacao AS parcela_mes_atual_id,
        mes.status_financeiro AS parcela_mes_atual_status,
        COALESCE(hist.qtd, 0) AS qtd_pagamentos,
        hist.ultimo AS ultimo_pagamento,
        paga_ciclo.id_transacao AS parcela_ciclo_paga_id,
        paga_ciclo.data_vencimento AS parcela_ciclo_paga_vencimento,
        paga_ciclo.data_pagamento AS parcela_ciclo_paga_em
      FROM ${this.tabela} d
      LEFT JOIN LATERAL (
        SELECT f.id_transacao, f.data_vencimento, f.status_financeiro
        FROM ${this.db.table('fato_fluxo_caixa')} f
        WHERE f.id_despesa_fixa = d.id_despesa_fixa
          AND f.id_empresa = d.id_empresa
          AND UPPER(f.status_financeiro) IN ('PREVISTO', 'PENDENTE', 'ABERTO', 'VENCIDO')
          AND ${corte}
        ORDER BY f.data_vencimento, f.id_transacao
        LIMIT 1
      ) prox ON TRUE
      LEFT JOIN LATERAL (
        SELECT f.id_transacao, f.status_financeiro
        FROM ${this.db.table('fato_fluxo_caixa')} f
        WHERE f.id_despesa_fixa = d.id_despesa_fixa
          AND f.id_empresa = d.id_empresa
          AND UPPER(f.status_financeiro) <> 'CANCELADO'
          AND f.data_vencimento >= @mesInicio::date
          AND f.data_vencimento < @mesFim::date
          AND ${corte}
        ORDER BY f.data_vencimento
        LIMIT 1
      ) mes ON TRUE
      LEFT JOIN LATERAL (
        SELECT count(*)::int AS qtd, max(h.data_pagamento)::text AS ultimo
        FROM ${this.db.table('hist_pagamento_despesa_fixa')} h
        WHERE h.id_despesa_fixa = d.id_despesa_fixa
          AND h.id_empresa = d.id_empresa
          AND ${sqlDataVisivel('h.competencia')}
      ) hist ON TRUE
      LEFT JOIN LATERAL (
        SELECT f.id_transacao, f.data_vencimento, f.data_pagamento
        FROM ${this.db.table('fato_fluxo_caixa')} f
        WHERE f.id_despesa_fixa = d.id_despesa_fixa
          AND f.id_empresa = d.id_empresa
          AND UPPER(f.status_financeiro) = 'PAGO'
          AND f.data_pagamento = CURRENT_DATE
          AND ${corte}
        ORDER BY f.data_vencimento DESC
        LIMIT 1
      ) paga_ciclo ON TRUE
      WHERE d.id_empresa = @empresaId AND d.ativo = TRUE
      ORDER BY d.valor_mensal DESC, d.descricao
    `,
      {
        empresaId: auth.empresaId,
        mesInicio: periodo.mesInicio,
        mesFim: periodo.mesFim,
        analiseInicio: recorte.analiseInicio,
      },
    );

    const itens = rows.map((r) => {
      const parcelaMesAtualPaga =
        (r.parcela_mes_atual_status ?? '').toUpperCase() === 'PAGO';
      const pagoHoje = Boolean(r.parcela_ciclo_paga_id);
      return {
        ...this.toDto(r),
        proximaParcela: r.proxima_parcela_id
          ? {
              idTransacao: r.proxima_parcela_id,
              dataVencimento: r.proxima_parcela_vencimento,
              status: r.proxima_parcela_status,
            }
          : null,
        parcelaMesAtualPaga,
        parcelaMesAtualId: r.parcela_mes_atual_id,
        qtdPagamentos: Number(r.qtd_pagamentos ?? 0),
        ultimoPagamento: r.ultimo_pagamento,
        pagoHoje,
        ultimaParcelaPagaHoje: r.parcela_ciclo_paga_id
          ? {
              idTransacao: r.parcela_ciclo_paga_id,
              dataVencimento: r.parcela_ciclo_paga_vencimento,
              dataPagamento: r.parcela_ciclo_paga_em,
            }
          : null,
      };
    });

    return {
      itens,
      totalMensal: itens.reduce((s, d) => s + d.valorMensal, 0),
      maiorCusto: itens[0] ?? null,
    };
  }

  /** Contas fixas vencidas em aberto + a vencer nos próximos N dias. */
  async proximosVencimentos(auth: AuthContext, dias = 5) {
    await this.garantirParcelasMesAtual(auth.empresaId);
    const recorte = await carregarRecorteAnalise(this.db, auth.empresaId);
    const hoje = this.hojeBrasil();
    const rows = await this.db.query<{
      id_transacao: string;
      id_despesa_fixa: string;
      descricao: string;
      data_vencimento: string;
      valor_previsto: number;
      status_financeiro: string;
      dia_vencimento: number;
    }>(
      `
      SELECT
        f.id_transacao,
        f.id_despesa_fixa,
        COALESCE(f.descricao, d.descricao) AS descricao,
        f.data_vencimento::text AS data_vencimento,
        f.valor_previsto,
        f.status_financeiro,
        d.dia_vencimento
      FROM ${this.db.table('fato_fluxo_caixa')} f
      INNER JOIN ${this.tabela} d
        ON d.id_despesa_fixa = f.id_despesa_fixa
       AND d.id_empresa = f.id_empresa
      WHERE f.id_empresa = @empresaId
        AND d.ativo = TRUE
        AND f.id_despesa_fixa IS NOT NULL
        AND UPPER(f.status_financeiro) IN ('PREVISTO', 'PENDENTE', 'ABERTO', 'VENCIDO')
        AND ${sqlDataVisivel('f.data_vencimento')}
        AND (
          f.data_vencimento < CURRENT_DATE
          OR (
            f.data_vencimento >= CURRENT_DATE
            AND f.data_vencimento < CURRENT_DATE + (@dias::int)
          )
        )
      ORDER BY f.data_vencimento, f.valor_previsto DESC
    `,
      { empresaId: auth.empresaId, dias, analiseInicio: recorte.analiseInicio },
    );

    return {
      dias,
      itens: rows.map((r) => {
        const dataVencimento = r.data_vencimento.slice(0, 10);
        return {
          idTransacao: r.id_transacao,
          idDespesaFixa: r.id_despesa_fixa,
          descricao: r.descricao,
          dataVencimento,
          valor: Number(r.valor_previsto),
          status: r.status_financeiro,
          diaVencimento: Number(r.dia_vencimento),
          vencida: dataVencimento < hoje,
        };
      }),
      total: rows.reduce((s, r) => s + Number(r.valor_previsto), 0),
    };
  }

  async historicoPagamentos(auth: AuthContext, idDespesa: string) {
    const [despesa] = await this.db.query<DespesaRow>(
      `
      SELECT ${CAMPOS}
      FROM ${this.tabela}
      WHERE id_despesa_fixa = @id AND id_empresa = @empresaId
      LIMIT 1
    `,
      { id: idDespesa, empresaId: auth.empresaId },
    );
    if (!despesa) throw new NotFoundException('Custo fixo não encontrado');

    const recorte = await carregarRecorteAnalise(this.db, auth.empresaId);
    const rows = await this.db.query<{
      id_pagamento: string;
      data_pagamento: string;
      competencia: string;
      valor_pago: number;
      id_usuario: string | null;
      observacao: string | null;
      criado_em: string;
    }>(
      `
      SELECT
        id_pagamento, data_pagamento, competencia, valor_pago,
        id_usuario, observacao, criado_em
      FROM ${this.db.table('hist_pagamento_despesa_fixa')}
      WHERE id_empresa = @empresaId AND id_despesa_fixa = @id
        AND ${sqlDataVisivel('competencia')}
      ORDER BY data_pagamento DESC, criado_em DESC
    `,
      {
        empresaId: auth.empresaId,
        id: idDespesa,
        analiseInicio: recorte.analiseInicio,
      },
    );

    return {
      despesa: this.toDto(despesa),
      itens: rows.map((r) => ({
        id: r.id_pagamento,
        dataPagamento: r.data_pagamento,
        competencia: r.competencia,
        valorPago: Number(r.valor_pago),
        idUsuario: r.id_usuario,
        observacao: r.observacao,
        criadoEm: r.criado_em,
      })),
    };
  }

  /**
   * Diretor/ADM sinaliza a parcela em aberto mais antiga como paga
   * (atraso do mês atual ou de meses anteriores — nunca a do mês seguinte).
   */
  async marcarPago(
    auth: AuthContext,
    idDespesa: string,
    idTransacao?: string,
    dataPagamento?: string,
  ) {
    const hojeBr = this.hojeBrasil();
    const recorteAntes = await carregarRecorteAnalise(this.db, auth.empresaId);
    const pagoEm = validarDataPagamento(
      dataPagamento,
      hojeBr,
      recorteAntes.analiseInicio,
    );
    return this.db.transaction(async (tx) => {
      const [despesa] = await tx.query<DespesaRow>(
        `
        SELECT ${CAMPOS}
        FROM ${this.tabela}
        WHERE id_despesa_fixa = @id AND id_empresa = @empresaId AND ativo = TRUE
        LIMIT 1
      `,
        { id: idDespesa, empresaId: auth.empresaId },
      );
      if (!despesa) throw new NotFoundException('Custo fixo não encontrado');

      const recorte = recorteAntes;
      const [parcela] = await tx.query<{
        id_transacao: string;
        data_vencimento: string;
        valor_previsto: number;
        status_financeiro: string;
      }>(
        `
        SELECT id_transacao, data_vencimento, valor_previsto, status_financeiro
        FROM ${this.db.table('fato_fluxo_caixa')}
        WHERE id_empresa = @empresaId
          AND id_despesa_fixa = @id
          AND UPPER(status_financeiro) IN ('PREVISTO', 'PENDENTE', 'ABERTO', 'VENCIDO')
          AND ${sqlDataVisivel('data_vencimento')}
        ORDER BY data_vencimento, id_transacao
        LIMIT 1
      `,
        {
          empresaId: auth.empresaId,
          id: idDespesa,
          analiseInicio: recorte.analiseInicio,
        },
      );

      if (!parcela) {
        throw new BadRequestException(
          'Não há parcela em aberto para este custo fixo',
        );
      }

      if (idTransacao && idTransacao !== parcela.id_transacao) {
        this.logger.warn(
          `marcarPago: parcela pedida ${idTransacao} ignorada; quitando a mais antiga ${parcela.id_transacao} (${parcela.data_vencimento})`,
        );
      }

      const hoje = pagoEm;
      const idPagamento = `pag_${randomUUID().replace(/-/g, '').slice(0, 16)}`;

      const updated = await tx.query<{ id_transacao: string }>(
        `
        UPDATE ${this.db.table('fato_fluxo_caixa')}
        SET status_financeiro = 'PAGO',
            data_pagamento = @hoje,
            valor_realizado = @valor,
            id_usuario_alteracao = @userId,
            alterado_em = now()
        WHERE id_transacao = @idTransacao
          AND id_empresa = @empresaId
          AND UPPER(status_financeiro) IN ('PREVISTO', 'PENDENTE', 'ABERTO', 'VENCIDO')
        RETURNING id_transacao
      `,
        {
          hoje,
          valor: parcela.valor_previsto,
          userId: auth.userId,
          idTransacao: parcela.id_transacao,
          empresaId: auth.empresaId,
        },
      );

      if (!updated.length) {
        throw new BadRequestException(
          'A parcela já foi paga ou não está mais disponível',
        );
      }

      await tx.query(
        `
        INSERT INTO ${this.db.table('hist_pagamento_despesa_fixa')} (
          id_pagamento, id_empresa, id_despesa_fixa, id_transacao,
          data_pagamento, competencia, valor_pago, id_usuario, observacao, criado_em
        ) VALUES (
          @idPagamento, @empresaId, @idDespesa, @idTransacao,
          @hoje, @competencia, @valor, @userId, NULL, now()
        )
        ON CONFLICT (id_pagamento) DO NOTHING
      `,
        {
          idPagamento,
          empresaId: auth.empresaId,
          idDespesa,
          idTransacao: parcela.id_transacao,
          hoje,
          competencia: parcela.data_vencimento,
          valor: parcela.valor_previsto,
          userId: auth.userId,
        },
      );

      this.logger.log(
        `Pagamento ${idPagamento} · despesa ${idDespesa} · parcela ${parcela.id_transacao} · ${hoje}`,
      );

      return {
        idPagamento,
        idDespesaFixa: idDespesa,
        idTransacao: parcela.id_transacao,
        dataPagamento: hoje,
        competencia: parcela.data_vencimento,
        valorPago: Number(parcela.valor_previsto),
        mensagem: `${despesa.descricao} marcada como paga em ${hoje.split('-').reverse().join('/')}`,
      };
    });
  }

  /**
   * Template enxuto de vidraçaria — valores ilustrativos para o Diretor ajustar.
   * Usado no provisionamento Platform Ops.
   */
  async seedTemplateVidracaria(auth: AuthContext) {
    const hoje = this.hojeBrasil();
    const templates: CriarDespesaFixaDto[] = [
      {
        descricao: 'Aluguel do galpão',
        categoriaId: 'estrutura',
        valorMensal: 3500,
        diaVencimento: 10,
        dataInicio: hoje,
        semTermino: true,
        observacao: 'Seed inicial Glazia — ajuste o valor real',
      },
      {
        descricao: 'Energia elétrica',
        categoriaId: 'utilidades',
        valorMensal: 850,
        diaVencimento: 15,
        dataInicio: hoje,
        semTermino: true,
        observacao: 'Seed inicial Glazia — ajuste o valor real',
      },
      {
        descricao: 'Internet / telefonia',
        categoriaId: 'utilidades',
        valorMensal: 180,
        diaVencimento: 12,
        dataInicio: hoje,
        semTermino: true,
      },
      {
        descricao: 'Sistema / software',
        categoriaId: 'software',
        valorMensal: 297,
        diaVencimento: 5,
        dataInicio: hoje,
        semTermino: true,
      },
      {
        descricao: 'Seguro patrimonial',
        categoriaId: 'seguros',
        valorMensal: 220,
        diaVencimento: 20,
        dataInicio: hoje,
        semTermino: true,
      },
    ];

    const criados = [];
    for (const item of templates) {
      criados.push(await this.criar(auth, item));
    }
    return { quantidade: criados.length, itens: criados };
  }

  async criar(auth: AuthContext, dto: CriarDespesaFixaDto) {
    this.validarVigencia(dto.semTermino, dto.dataInicio, dto.dataFim);

    const cat = getCategoriaCustoFixo(dto.categoriaId);
    if (!cat) throw new BadRequestException('Categoria inválida');

    const row: DespesaRow = {
      id_despesa_fixa: `df_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
      id_empresa: auth.empresaId,
      id_plano_contas: planoContasIdFromCategoria(cat.id),
      descricao: dto.descricao.trim(),
      valor_mensal: dto.valorMensal,
      dia_vencimento: dto.diaVencimento,
      data_inicio: dto.dataInicio,
      data_fim: dto.semTermino ? null : (dto.dataFim ?? null),
      ativo: true,
      observacao: dto.observacao?.trim() || null,
    };

    // Cadastro e previsões no fluxo precisam nascer juntos.
    const retro = await this.db.transaction(async (tx) => {
      await this.ensurePlanoContas(tx, auth.empresaId, cat.id);
      await tx.insert(this.tabela, [
        {
          ...row,
          id_usuario_criacao: auth.userId,
          criado_em: new Date().toISOString(),
        },
      ]);
      await this.syncFluxoParaDespesa(tx, auth, row);
      return dto.retroativoPago
        ? this.lancarRetroativoPago(tx, auth, row)
        : null;
    });

    const final = retro?.despesa ?? row;
    return {
      ...this.toDto(final),
      parcelasRetroativasPagas: retro?.parcelas ?? 0,
      mensagem: retro?.parcelas
        ? `Custo fixo cadastrado · ${retro.parcelas} parcela(s) passada(s) lançada(s) como paga(s)`
        : 'Custo fixo cadastrado e previsto no fluxo de caixa',
    };
  }

  async atualizar(auth: AuthContext, id: string, dto: AtualizarDespesaFixaDto) {
    return this.db.transaction(async (tx) => {
      const [atual] = await tx.query<DespesaRow>(
        `
        SELECT ${CAMPOS}
        FROM ${this.tabela}
        WHERE id_despesa_fixa = @id AND id_empresa = @empresaId AND ativo = TRUE
        FOR UPDATE
      `,
        { id, empresaId: auth.empresaId },
      );
      if (!atual) throw new NotFoundException('Custo fixo não encontrado');

      const semTermino = dto.semTermino ?? atual.data_fim == null;
      const dataInicio = dto.dataInicio ?? atual.data_inicio;
      const dataFim = semTermino
        ? null
        : dto.dataFim !== undefined
          ? dto.dataFim
          : atual.data_fim;

      this.validarVigencia(semTermino, dataInicio, dataFim ?? undefined);

      let idPlano = atual.id_plano_contas;
      if (dto.categoriaId) {
        const cat = getCategoriaCustoFixo(dto.categoriaId);
        if (!cat) throw new BadRequestException('Categoria inválida');
        await this.ensurePlanoContas(tx, auth.empresaId, cat.id);
        idPlano = planoContasIdFromCategoria(cat.id);
      }

      const updated: DespesaRow = {
        ...atual,
        descricao: dto.descricao?.trim() ?? atual.descricao,
        id_plano_contas: idPlano,
        valor_mensal: dto.valorMensal ?? atual.valor_mensal,
        dia_vencimento: dto.diaVencimento ?? atual.dia_vencimento,
        data_inicio: dataInicio,
        data_fim: dataFim,
        observacao:
          dto.observacao === undefined
            ? atual.observacao
            : dto.observacao?.trim() || null,
      };

      await tx.update(
        this.tabela,
        {
          descricao: updated.descricao,
          id_plano_contas: updated.id_plano_contas,
          valor_mensal: updated.valor_mensal,
          dia_vencimento: updated.dia_vencimento,
          data_inicio: updated.data_inicio,
          data_fim: updated.data_fim,
          observacao: updated.observacao,
          id_usuario_alteracao: auth.userId,
          alterado_em: new Date().toISOString(),
        },
        { id_despesa_fixa: id, id_empresa: auth.empresaId },
      );

      await this.syncFluxoParaDespesa(tx, auth, updated);
      const retro = dto.retroativoPago
        ? await this.lancarRetroativoPago(tx, auth, updated)
        : null;

      return {
        ...this.toDto(retro?.despesa ?? updated),
        parcelasRetroativasPagas: retro?.parcelas ?? 0,
        mensagem: retro?.parcelas
          ? `Custo fixo atualizado · ${retro.parcelas} parcela(s) passada(s) lançada(s) como paga(s)`
          : 'Custo fixo atualizado',
      };
    });
  }

  async remover(auth: AuthContext, id: string) {
    return this.db.transaction(async (tx) => {
      const alteradas = await tx.update(
        this.tabela,
        {
          ativo: false,
          id_usuario_alteracao: auth.userId,
          alterado_em: new Date().toISOString(),
        },
        { id_despesa_fixa: id, id_empresa: auth.empresaId, ativo: true },
      );
      if (!alteradas) throw new NotFoundException('Custo fixo não encontrado');

      await this.cancelarFluxoFuturo(tx, auth.empresaId, id);

      return { mensagem: 'Custo fixo removido', id };
    });
  }

  private validarVigencia(
    semTermino: boolean,
    dataInicio: string,
    dataFim?: string,
  ) {
    if (!semTermino) {
      if (!dataFim) {
        throw new BadRequestException(
          'Informe a data de término ou marque como sem fim',
        );
      }
      if (dataFim < dataInicio) {
        throw new BadRequestException(
          'A data de término deve ser igual ou posterior ao início',
        );
      }
    }
  }

  private toDto(row: DespesaRow) {
    const categoriaId = categoriaIdFromPlanoContas(row.id_plano_contas);
    const cat = categoriaId ? getCategoriaCustoFixo(categoriaId) : undefined;
    return {
      id: row.id_despesa_fixa,
      descricao: row.descricao,
      categoriaId: categoriaId ?? 'outros',
      categoriaLabel: cat?.label ?? 'Outros custos fixos',
      categoria: cat?.categoria ?? row.id_plano_contas,
      subcategoria: cat?.subcategoria ?? null,
      valorMensal: Number(row.valor_mensal),
      diaVencimento: Number(row.dia_vencimento),
      dataInicio: row.data_inicio,
      dataFim: row.data_fim,
      semTermino: row.data_fim == null,
      observacao: row.observacao,
      ativo: row.ativo,
    };
  }

  private async ensurePlanoContas(
    tx: Queryable,
    empresaId: string,
    categoriaId: string,
  ) {
    const cat = getCategoriaCustoFixo(categoriaId);
    if (!cat) throw new BadRequestException('Categoria inválida');
    const idConta = planoContasIdFromCategoria(categoriaId);

    await tx.query(
      `
      INSERT INTO ${this.db.table('dim_plano_contas')}
        (id_conta, id_empresa, tipo_conta, categoria, subcategoria)
      VALUES (@idConta, @empresaId, 'DESPESA FIXA', @categoria, @subcategoria)
      ON CONFLICT (id_conta) DO NOTHING
    `,
      {
        idConta,
        empresaId,
        categoria: cat.categoria,
        subcategoria: cat.subcategoria,
      },
    );

    return idConta;
  }

  /** Regera as previsões mensais no fluxo de caixa a partir da vigência. */
  private async syncFluxoParaDespesa(
    tx: Queryable,
    auth: AuthContext,
    despesa: DespesaRow,
  ) {
    await this.cancelarFluxoFuturo(tx, auth.empresaId, despesa.id_despesa_fixa);

    // Só regenera parcelas futuras — histórico (vencido/pago) permanece intacto.
    // Parcela futura já paga continua valendo: não recria a mesma data
    // (o índice fato_fluxo_despesa_venc_uk barraria a duplicata).
    const hoje = this.hojeBrasil();
    const ocupadas = await tx.query<{ data_vencimento: string }>(
      `
      SELECT data_vencimento::text AS data_vencimento
      FROM ${this.db.table('fato_fluxo_caixa')}
      WHERE id_empresa = @empresaId
        AND id_despesa_fixa = @idDespesa
        AND data_vencimento >= @hoje::date
        AND UPPER(status_financeiro) <> 'CANCELADO'
    `,
      { empresaId: auth.empresaId, idDespesa: despesa.id_despesa_fixa, hoje },
    );
    const jaExistem = new Set(
      ocupadas.map((r) => String(r.data_vencimento).slice(0, 10)),
    );
    const datas = this.gerarDatasVencimento(despesa).filter(
      (d) => d >= hoje && !jaExistem.has(d),
    );
    if (!datas.length) return;

    const agora = new Date().toISOString();
    const rows = datas.map((dataVenc) => ({
      id_transacao: `flx_${randomUUID().replace(/-/g, '').slice(0, 18)}`,
      id_empresa: auth.empresaId,
      tipo_movimentacao: 'SAIDA',
      id_plano_contas: despesa.id_plano_contas,
      id_projeto: null,
      data_vencimento: dataVenc,
      data_pagamento: null,
      valor_previsto: despesa.valor_mensal,
      valor_realizado: null,
      metodo_pagamento: null,
      status_financeiro: 'PREVISTO',
      data_competencia: dataVenc,
      id_despesa_fixa: despesa.id_despesa_fixa,
      id_venda: null,
      descricao: despesa.descricao,
      id_usuario_criacao: auth.userId,
      criado_em: agora,
      id_usuario_alteracao: null,
      alterado_em: null,
      origem: 'RECORRENCIA',
    }));

    await tx.insert(this.db.table('fato_fluxo_caixa'), rows);
    this.logger.log(
      `Fluxo: ${rows.length} parcela(s) para ${despesa.id_despesa_fixa}`,
    );
  }

  /**
   * A empresa começou a registrar numa data passada e já pagou esses meses:
   * cada vencimento em [início da análise, hoje) fica PAGO no próprio dia.
   * Parcela aberta nessa janela é quitada; data já paga não é recriada.
   * O cadastro que começa depois do início da análise recua até ele.
   */
  private async lancarRetroativoPago(
    tx: Queryable,
    auth: AuthContext,
    despesa: DespesaRow,
  ): Promise<{ despesa: DespesaRow; parcelas: number }> {
    const recorte = await carregarRecorteAnalise(
      {
        query: (sql, params) => tx.query(sql, params),
        table: (n) => this.db.table(n),
      },
      auth.empresaId,
    );
    const inicio = recorte.analiseInicio;
    const hoje = this.hojeBrasil();
    if (!inicio || inicio >= hoje) return { despesa, parcelas: 0 };

    let atual = despesa;
    if (String(despesa.data_inicio).slice(0, 10) > inicio) {
      atual = { ...despesa, data_inicio: inicio };
      await tx.update(
        this.tabela,
        {
          data_inicio: inicio,
          id_usuario_alteracao: auth.userId,
          alterado_em: new Date().toISOString(),
        },
        {
          id_despesa_fixa: despesa.id_despesa_fixa,
          id_empresa: auth.empresaId,
        },
      );
    }

    const datas = datasRetroativas(
      this.gerarDatasVencimento(atual),
      inicio,
      hoje,
    );
    if (!datas.length) return { despesa: atual, parcelas: 0 };

    const fluxo = this.db.table('fato_fluxo_caixa');
    const existentes = await tx.query<{
      id_transacao: string;
      data_vencimento: string;
      status_financeiro: string;
      valor_previsto: number;
    }>(
      `
      SELECT id_transacao, data_vencimento::text AS data_vencimento,
             status_financeiro, valor_previsto
      FROM ${fluxo}
      WHERE id_empresa = @empresaId
        AND id_despesa_fixa = @idDespesa
        AND data_vencimento >= @inicio::date
        AND data_vencimento < @hoje::date
        AND UPPER(status_financeiro) <> 'CANCELADO'
    `,
      {
        empresaId: auth.empresaId,
        idDespesa: despesa.id_despesa_fixa,
        inicio,
        hoje,
      },
    );
    const porData = new Map(
      existentes.map((r) => [String(r.data_vencimento).slice(0, 10), r]),
    );

    const agora = new Date().toISOString();
    let parcelas = 0;
    for (const data of datas) {
      const existente = porData.get(data);
      let idTransacao: string;
      let valor: number;
      if (existente) {
        if (!STATUS_EM_ABERTO.has(existente.status_financeiro.toUpperCase())) {
          continue;
        }
        idTransacao = existente.id_transacao;
        valor = Number(existente.valor_previsto);
        await tx.query(
          `
          UPDATE ${fluxo}
          SET status_financeiro = 'PAGO',
              data_pagamento = data_vencimento,
              valor_realizado = valor_previsto,
              id_usuario_alteracao = @userId,
              alterado_em = now()
          WHERE id_transacao = @idTransacao AND id_empresa = @empresaId
        `,
          { idTransacao, empresaId: auth.empresaId, userId: auth.userId },
        );
      } else {
        idTransacao = `flx_${randomUUID().replace(/-/g, '').slice(0, 18)}`;
        valor = Number(atual.valor_mensal);
        await tx.insert(fluxo, [
          {
            id_transacao: idTransacao,
            id_empresa: auth.empresaId,
            tipo_movimentacao: 'SAIDA',
            id_plano_contas: atual.id_plano_contas,
            id_projeto: null,
            data_vencimento: data,
            data_pagamento: data,
            valor_previsto: valor,
            valor_realizado: valor,
            metodo_pagamento: null,
            status_financeiro: 'PAGO',
            data_competencia: data,
            id_despesa_fixa: atual.id_despesa_fixa,
            id_venda: null,
            descricao: atual.descricao,
            id_usuario_criacao: auth.userId,
            criado_em: agora,
            id_usuario_alteracao: null,
            alterado_em: null,
            origem: 'RETROATIVO',
          },
        ]);
      }
      await tx.query(
        `
        INSERT INTO ${this.db.table('hist_pagamento_despesa_fixa')} (
          id_pagamento, id_empresa, id_despesa_fixa, id_transacao,
          data_pagamento, competencia, valor_pago, id_usuario, observacao, criado_em
        ) VALUES (
          @idPagamento, @empresaId, @idDespesa, @idTransacao,
          @data, @data, @valor, @userId, 'Lançado como pago no início dos registros', now()
        )
        ON CONFLICT (id_pagamento) DO NOTHING
      `,
        {
          idPagamento: `pag_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
          empresaId: auth.empresaId,
          idDespesa: atual.id_despesa_fixa,
          idTransacao,
          data,
          valor,
          userId: auth.userId,
        },
      );
      parcelas += 1;
    }

    if (parcelas) {
      this.logger.log(
        `Retroativo: ${parcelas} parcela(s) paga(s) para ${atual.id_despesa_fixa} desde ${inicio}`,
      );
    }
    return { despesa: atual, parcelas };
  }

  /** Parcelas já vencidas ou pagas são histórico e não podem ser mexidas. */
  private async cancelarFluxoFuturo(
    tx: Queryable,
    empresaId: string,
    idDespesa: string,
  ) {
    // Lê pela própria transação: pelo pool seria uma 2ª conexão presa
    // enquanto a transação segura a 1ª (com o pool cheio, trava).
    const recorte = await carregarRecorteAnalise(
      {
        query: (sql, params) => tx.query(sql, params),
        table: (n) => this.db.table(n),
      },
      empresaId,
    );
    await tx.query(
      `
      UPDATE ${this.db.table('fato_fluxo_caixa')}
      SET status_financeiro = 'CANCELADO',
          alterado_em = now()
      WHERE id_empresa = @empresaId
        AND id_despesa_fixa = @idDespesa
        AND data_vencimento >= @hoje::date
        AND ${sqlDataVisivel('data_vencimento')}
        AND UPPER(status_financeiro) IN ('PREVISTO', 'PENDENTE')
    `,
      {
        empresaId,
        idDespesa,
        hoje: this.hojeBrasil(),
        analiseInicio: recorte.analiseInicio,
      },
    );
  }

  private gerarDatasVencimento(despesa: DespesaRow): string[] {
    const inicio = despesa.data_inicio;
    let fim: string;
    if (despesa.data_fim) {
      fim = despesa.data_fim;
    } else {
      const d = new Date();
      d.setUTCMonth(d.getUTCMonth() + HORIZONTE_MESES_SEM_FIM);
      fim = d.toISOString().slice(0, 10);
    }

    const datas: string[] = [];
    const cursor = new Date(`${inicio}T12:00:00Z`);
    const end = new Date(`${fim}T12:00:00Z`);
    const dia = Math.min(Math.max(despesa.dia_vencimento, 1), 28);

    // Alinha ao mês de início
    cursor.setUTCDate(1);

    while (cursor <= end) {
      const y = cursor.getUTCFullYear();
      const m = cursor.getUTCMonth();
      const dateStr = `${y}-${String(m + 1).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
      if (dateStr >= inicio && dateStr <= fim) {
        datas.push(dateStr);
      }
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }

    return datas;
  }
}
