import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { CATEGORIA_IDS } from '../categorias';

/** Resposta da pessoa para um vencimento que já passou quando o custo é cadastrado. */
export class ParcelaPassadaDto {
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  vencimento!: string;

  /** true = já foi paga; false = continua pendente (em atraso). */
  @IsBoolean()
  pago!: boolean;

  /** Dia em que foi paga. Obrigatório quando pago. */
  @ValidateIf((o: ParcelaPassadaDto) => o.pago === true)
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dataPagamento?: string;
}

export class CriarDespesaFixaDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  descricao!: string;

  @IsIn([...CATEGORIA_IDS])
  categoriaId!: string;

  @IsNumber()
  @Min(0.01)
  valorMensal!: number;

  @IsInt()
  @Min(1)
  @Max(28)
  diaVencimento!: number;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dataInicio!: string;

  /** true = custo sem data de término */
  @IsBoolean()
  semTermino!: boolean;

  @ValidateIf((o: CriarDespesaFixaDto) => !o.semTermino)
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dataFim?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  observacao?: string;

  /**
   * Lança como pagas as parcelas desde o início da análise até ontem
   * (a empresa começou a registrar em data passada e já pagou esses meses).
   */
  @IsOptional()
  @IsBoolean()
  retroativoPago?: boolean;

  /**
   * O custo começou num mês que já passou: uma resposta para cada vencimento
   * entre o início (nunca antes do início da análise) e ontem. A lista tem
   * de bater com os vencimentos que o servidor calcula.
   */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(60)
  @ValidateNested({ each: true })
  @Type(() => ParcelaPassadaDto)
  parcelasPassadas?: ParcelaPassadaDto[];
}

export class AtualizarDespesaFixaDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  descricao?: string;

  @IsOptional()
  @IsIn([...CATEGORIA_IDS])
  categoriaId?: string;

  @IsOptional()
  @IsNumber()
  @Min(0.01)
  valorMensal?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(28)
  diaVencimento?: number;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dataInicio?: string;

  @IsOptional()
  @IsBoolean()
  semTermino?: boolean;

  @ValidateIf(
    (o: AtualizarDespesaFixaDto) =>
      o.semTermino === false ||
      (o.semTermino === undefined && o.dataFim != null),
  )
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dataFim?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  observacao?: string | null;

  /** Igual ao do cadastro: confirma como pagas as parcelas passadas. */
  @IsOptional()
  @IsBoolean()
  retroativoPago?: boolean;

  /**
   * Resposta à pergunta feita quando o dia de vencimento muda e a parcela do
   * período atual já venceu sem ser paga: true = ela passa para o dia novo;
   * false = fica na data antiga. Ausente nesse caso, a API devolve 409
   * ESCOLHER_VENCIMENTO_PARCELA com as duas datas.
   */
  @IsOptional()
  @IsBoolean()
  parcelaAtualNoNovoDia?: boolean;
}

export class MarcarPagoDto {
  @IsOptional()
  @IsString()
  idTransacao?: string;

  /** Dia em que foi pago (YYYY-MM-DD). Vazio = hoje. */
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dataPagamento?: string;

  /**
   * Juros, multa ou taxa contratual pagos junto com a parcela, em R$.
   * Somam no valor pago (caixa e resultado do mês) sem mudar o valor
   * padrão do cadastro nem as próximas parcelas. Vazio ou 0 = sem acréscimo.
   */
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(9_999_999)
  valorAcrescimo?: number;
}
