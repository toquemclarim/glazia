import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { DespesasFixasService } from '../despesas-fixas/despesas-fixas.service';
import {
  hojeBrasil,
  resolverInicioAnalise,
  type InicioAnalise,
} from '../periodo/periodo';
import type { AuthContext } from './auth-context';
import type { SalvarOnboardingDto } from './dto/conta.dto';

type EstadoEmpresa = {
  onboarding_concluido_em: string | Date | null;
  analise_inicio: string | null;
  saldo_caixa_inicial: number | null;
};

/**
 * Assistente de primeiro acesso do Diretor: fechamento do mês, início dos
 * registros e capital nessa data. A equipe usa os convites de sempre.
 * Depois de concluído, essas escolhas mudam pela tela Conta.
 */
@Injectable()
export class OnboardingService {
  constructor(
    private readonly db: DatabaseService,
    private readonly despesasFixas: DespesasFixasService,
  ) {}

  async salvar(auth: AuthContext, dto: SalvarOnboardingDto) {
    const hoje = hojeBrasil();
    const inicio: InicioAnalise =
      dto.inicioTipo === 'hoje'
        ? { tipo: 'hoje' }
        : { tipo: 'periodo', mes: dto.inicioMes ?? '' };
    const analiseInicio = resolverInicioAnalise(
      dto.diaInicioPeriodo,
      inicio,
      hoje,
    );
    if (!analiseInicio) {
      throw new BadRequestException(
        'Escolha uma das datas de início oferecidas',
      );
    }
    if (!Number.isFinite(dto.saldoCaixaInicial)) {
      throw new BadRequestException('Informe o capital inicial');
    }
    const saldo = Math.round(dto.saldoCaixaInicial * 100) / 100;
    const empresa = this.db.table('dim_empresa');

    await this.db.transaction(async (tx) => {
      const [atual] = await tx.query<EstadoEmpresa>(
        `
        SELECT onboarding_concluido_em, analise_inicio, saldo_caixa_inicial
        FROM ${empresa}
        WHERE id_empresa = @empresaId
        FOR UPDATE
      `,
        { empresaId: auth.empresaId },
      );
      if (!atual) throw new BadRequestException('Empresa não encontrada');
      if (atual.onboarding_concluido_em) {
        throw new ConflictException(
          'A configuração inicial já foi concluída. Ajuste pela tela Conta.',
        );
      }
      await tx.query(
        `
        UPDATE ${empresa}
        SET dia_inicio_periodo = @dia,
            analise_inicio = @analiseInicio::date,
            saldo_caixa_inicial = @saldo,
            alterado_em = now()
        WHERE id_empresa = @empresaId
      `,
        {
          empresaId: auth.empresaId,
          dia: dto.diaInicioPeriodo,
          analiseInicio,
          saldo,
        },
      );
    });

    // O fechamento pode ter mudado: completa as parcelas do período novo.
    await this.despesasFixas.garantirParcelasMesAtual(auth.empresaId);

    return {
      diaInicioPeriodo: dto.diaInicioPeriodo,
      analiseInicio,
      saldoCaixaInicial: saldo,
    };
  }

  async concluir(auth: AuthContext) {
    const empresa = this.db.table('dim_empresa');
    const [atual] = await this.db.query<EstadoEmpresa>(
      `
      SELECT onboarding_concluido_em, analise_inicio, saldo_caixa_inicial
      FROM ${empresa}
      WHERE id_empresa = @empresaId
    `,
      { empresaId: auth.empresaId },
    );
    if (!atual) throw new BadRequestException('Empresa não encontrada');
    if (!atual.analise_inicio || atual.saldo_caixa_inicial == null) {
      throw new BadRequestException(
        'Responda o fechamento, o início e o capital antes de concluir',
      );
    }
    const [row] = await this.db.query<{ onboarding_concluido_em: string }>(
      `
      UPDATE ${empresa}
      SET onboarding_concluido_em = COALESCE(onboarding_concluido_em, now()),
          alterado_em = now()
      WHERE id_empresa = @empresaId
      RETURNING onboarding_concluido_em::text AS onboarding_concluido_em
    `,
      { empresaId: auth.empresaId },
    );
    return { onboardingConcluidoEm: row?.onboarding_concluido_em ?? null };
  }
}
