import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNumber,
  IsString,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';

export class AlterarPeriodoDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(28)
  diaInicioPeriodo!: number;
}

/**
 * Passos 1–3 do assistente. O início vem como escolha (hoje ou um período),
 * nunca como data livre: o servidor calcula a data com o fechamento escolhido.
 */
export class SalvarOnboardingDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(28)
  diaInicioPeriodo!: number;

  @IsIn(['hoje', 'periodo'])
  inicioTipo!: 'hoje' | 'periodo';

  /** Período (YYYY-MM) cujo primeiro dia é o início. Só com inicioTipo = periodo. */
  @ValidateIf((o: SalvarOnboardingDto) => o.inicioTipo === 'periodo')
  @IsString()
  @Matches(/^\d{4}-\d{2}$/)
  inicioMes?: string;

  @Type(() => Number)
  @IsNumber({}, { message: 'Informe o capital inicial' })
  @Min(-99999999.99)
  @Max(99999999.99)
  saldoCaixaInicial!: number;
}

export class InformarSaldoCaixaDto {
  @Type(() => Number)
  @IsNumber({}, { message: 'Informe o saldo de caixa' })
  @Min(-99999999.99)
  @Max(99999999.99)
  saldoCaixaInicial!: number;
}
