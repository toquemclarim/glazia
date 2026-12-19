import { Type } from 'class-transformer';
import { IsNumber, IsOptional, IsString, Matches, Min } from 'class-validator';

export class MesQueryDto {
  /** Formato YYYY-MM. Se omitido, usa o mês atual (UTC). */
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}$/)
  mes?: string;
}

export class ProdutoQueryDto extends MesQueryDto {
  @IsOptional()
  @IsString()
  produto?: string;
}

export class MarcarRecebidoDto {
  /** Se omitido, quita o valor total da parcela. */
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  valorRecebido?: number;

  /** Dia em que o dinheiro entrou (YYYY-MM-DD). Vazio = hoje. */
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dataRecebimento?: string;
}

/** Janela da linha do tempo do caixa. Vazio = mês civil atual até hoje. */
export class LinhaTempoCaixaQueryDto {
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  de?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  ate?: string;
}
