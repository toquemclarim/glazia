import type { DatabaseService } from '../database/database.service';

/** Janela [mesInicio, mesFim) do mês comercial. `fim` é o último dia incluído. */
export type PeriodoMes = {
  mes: string;
  diaInicio: number;
  mesInicio: string;
  mesFim: string;
  fim: string;
};

export function normalizarDiaInicio(valor: unknown): number {
  const n = typeof valor === 'number' ? valor : Number(valor);
  if (!Number.isInteger(n) || n < 1 || n > 28) return 1;
  return n;
}

/** Dia civil em America/Sao_Paulo (YYYY-MM-DD). */
export function hojeBrasil(agora = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(agora);
}

/** Dia de vencimento da parcela, no mesmo teto de 28 usado ao gerar o fluxo. */
export function normalizarDiaVencimento(valor: unknown): number {
  const n = typeof valor === 'number' ? valor : Number(valor);
  if (!Number.isInteger(n) || n < 1) return 1;
  return Math.min(n, 28);
}

function isoUtc(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Mês rotulado por `YYYY-MM` começa no dia `diaInicio` desse mês
 * e termina na véspera do mesmo dia no mês seguinte.
 * Dia 1 reproduz o calendário civil.
 */
export function periodoDoMes(mes: string, diaInicio = 1): PeriodoMes {
  const dia = normalizarDiaInicio(diaInicio);
  const match = /^(\d{4})-(\d{2})$/.exec(mes.trim());
  if (!match) {
    throw new Error('Mês inválido');
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) {
    throw new Error('Mês inválido');
  }
  const inicio = new Date(Date.UTC(year, month - 1, dia));
  const fimExclusivo = new Date(Date.UTC(year, month, dia));
  const fim = new Date(Date.UTC(year, month, dia - 1));
  return {
    mes: `${year}-${String(month).padStart(2, '0')}`,
    diaInicio: dia,
    mesInicio: isoUtc(inicio),
    mesFim: isoUtc(fimExclusivo),
    fim: isoUtc(fim),
  };
}

/** Período comercial que contém `agora` (UTC, como o restante da análise). */
export function mesAtualComercial(diaInicio: number, agora = new Date()): string {
  const dia = normalizarDiaInicio(diaInicio);
  const ano = agora.getUTCFullYear();
  const mes = agora.getUTCMonth();
  const diaHoje = agora.getUTCDate();
  const base =
    diaHoje >= dia
      ? new Date(Date.UTC(ano, mes, 1))
      : new Date(Date.UTC(ano, mes - 1, 1));
  return `${base.getUTCFullYear()}-${String(base.getUTCMonth() + 1).padStart(2, '0')}`;
}

/**
 * Vencimento que cai dentro do período comercial rotulado por `mes`.
 * Se o dia de vencimento é anterior ao corte, a parcela fica no mês civil seguinte.
 */
export function dataVencimentoNoPeriodo(
  mes: string,
  diaInicio: number,
  diaVencimento: number,
): string {
  const periodo = periodoDoMes(mes, diaInicio);
  const venc = normalizarDiaVencimento(diaVencimento);
  const [year, month] = periodo.mes.split('-').map(Number);
  const noMes = `${year}-${String(month).padStart(2, '0')}-${String(venc).padStart(2, '0')}`;
  if (noMes >= periodo.mesInicio && noMes < periodo.mesFim) return noMes;
  const seguinte = nextMonth(periodo.mes);
  const [y2, m2] = seguinte.split('-').map(Number);
  return `${y2}-${String(m2).padStart(2, '0')}-${String(venc).padStart(2, '0')}`;
}

export function nextMonth(mes: string): string {
  const [year, month] = mes.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, 1));
  date.setUTCMonth(date.getUTCMonth() + 1);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

export type RecorteAnalise = {
  analiseInicio: string | null;
  saldoCaixaInicial: number | null;
};

export function normalizarAnaliseInicio(valor: unknown): string | null {
  if (valor == null || valor === '') return null;
  const texto =
    valor instanceof Date
      ? valor.toISOString().slice(0, 10)
      : String(valor).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(texto) ? texto : null;
}

/** Linha entra na leitura quando não há corte ou a data é o próprio início. */
export function dataVisivel(
  data: string | null | undefined,
  analiseInicio: string | null,
): boolean {
  if (!analiseInicio) return true;
  if (!data) return false;
  return String(data).slice(0, 10) >= analiseInicio;
}

/**
 * Período some quando termina no corte ou antes.
 * Outubro com fechamento em 10/11 fica de fora; novembro (11/11 em diante) fica.
 */
export function periodoVisivel(
  periodo: Pick<PeriodoMes, 'mesFim'>,
  analiseInicio: string | null,
): boolean {
  if (!analiseInicio) return true;
  return periodo.mesFim > analiseInicio;
}

/** `@analiseInicio` nulo libera a coluna. */
export function sqlDataVisivel(coluna: string): string {
  return `(@analiseInicio::date IS NULL OR ${coluna}::date >= @analiseInicio::date)`;
}

/**
 * Parcela some se o vencimento é anterior ao corte ou se a venda ligada é anterior,
 * mesmo com pagamento clicado depois.
 */
export function sqlFluxoVisivel(alias: string, vendas: string): string {
  return `(
    @analiseInicio::date IS NULL
    OR (
      ${alias}.data_vencimento >= @analiseInicio::date
      AND (
        ${alias}.id_venda IS NULL
        OR EXISTS (
          SELECT 1
          FROM ${vendas} v_corte
          WHERE v_corte.id_venda = ${alias}.id_venda
            AND v_corte.id_empresa = ${alias}.id_empresa
            AND v_corte.data_venda >= @analiseInicio::date
        )
      )
    )
  )`;
}

/**
 * Custo ligado a venda segue a data da venda.
 * Custo de estoque, sem venda, segue a data da nota.
 */
export function sqlCustoVisivel(alias: string, vendas: string): string {
  return `(
    @analiseInicio::date IS NULL
    OR (
      ${alias}.id_venda IS NULL
      AND ${alias}.data_emissao_nf >= @analiseInicio::date
    )
    OR (
      ${alias}.id_venda IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM ${vendas} v_corte
        WHERE v_corte.id_venda = ${alias}.id_venda
          AND v_corte.id_empresa = ${alias}.id_empresa
          AND v_corte.data_venda >= @analiseInicio::date
      )
    )
  )`;
}

export async function carregarRecorteAnalise(
  db: Pick<DatabaseService, 'query' | 'table'>,
  empresaId: string,
): Promise<RecorteAnalise> {
  const [row] = await db.query<{
    analise_inicio: string | null;
    saldo_caixa_inicial: number | null;
  }>(
    `
    SELECT analise_inicio, saldo_caixa_inicial
    FROM ${db.table('dim_empresa')}
    WHERE id_empresa = @empresaId
    LIMIT 1
  `,
    { empresaId },
  );
  const saldo = row?.saldo_caixa_inicial;
  return {
    analiseInicio: normalizarAnaliseInicio(row?.analise_inicio),
    saldoCaixaInicial:
      saldo == null || !Number.isFinite(Number(saldo)) ? null : Number(saldo),
  };
}

export async function carregarDiaInicioPeriodo(
  db: Pick<DatabaseService, 'query' | 'table'>,
  empresaId: string,
): Promise<number> {
  const [row] = await db.query<{ dia_inicio_periodo: number | null }>(
    `
    SELECT dia_inicio_periodo
    FROM ${db.table('dim_empresa')}
    WHERE id_empresa = @empresaId
    LIMIT 1
  `,
    { empresaId },
  );
  return normalizarDiaInicio(row?.dia_inicio_periodo);
}
