import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { METODOS_ESTOQUE, type MetodoEstoque } from '../estoque.calculo';

export class DefinirMetodoEstoqueDto {
  @IsIn([...METODOS_ESTOQUE])
  metodo!: MetodoEstoque;
}

export class ItemEstoqueInicialDto {
  @IsInt()
  @Min(1)
  idCustoCatalogo!: number;

  @IsNumber()
  @Min(0.0001)
  quantidade!: number;

  @IsNumber()
  @Min(0)
  valorUnitario!: number;
}

export class LancarEstoqueInicialDto {
  @ValidateNested({ each: true })
  @Type(() => ItemEstoqueInicialDto)
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  itens!: ItemEstoqueInicialDto[];
}

export class ContagemEstoqueDto {
  @IsInt()
  @Min(1)
  idCustoCatalogo!: number;

  @IsNumber()
  @Min(0)
  quantidadeContada!: number;
}

export class SimularSaidaQueryDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  idCustoCatalogo!: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0.0001)
  quantidade!: number;

  /** Na edição: o que a própria venda já tirou conta como disponível. */
  @IsOptional()
  @IsString()
  idVenda?: string;
}
