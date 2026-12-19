import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

export class GastoItemDto {
  @IsNumber()
  idCustoCatalogo!: number;

  @IsString()
  descricao!: string;

  @IsOptional()
  @IsString()
  tipoCusto?: string;

  @IsOptional()
  @IsString()
  espessura?: string | null;

  @IsOptional()
  @IsString()
  linha?: string | null;

  /**
   * COMPRA (padrão) = comprado para esta venda: sai do caixa na data da venda.
   * ESTOQUE = material que já estava no estoque: o custo vem do estoque.
   */
  @IsOptional()
  @IsIn(['COMPRA', 'ESTOQUE'])
  origem?: 'COMPRA' | 'ESTOQUE';

  /** Na origem ESTOQUE o valor é calculado pelo estoque. */
  @ValidateIf((o: GastoItemDto) => o.origem !== 'ESTOQUE')
  @IsNumber()
  @Min(0.01)
  valor!: number;

  @IsNumber()
  @Min(0.0001)
  quantidade!: number;

  @ValidateIf((o: GastoItemDto) => o.origem !== 'ESTOQUE')
  @IsNumber()
  @Min(0)
  valorUnitario!: number;

  /**
   * ESTOQUE sem saldo suficiente: quanto a empresa pagou, por unidade, no que
   * faltou. Essa parte vira compra comum e sai do caixa.
   */
  @IsOptional()
  @IsNumber()
  @Min(0)
  valorUnitarioFaltante?: number;
}

export class ItemVendaDto {
  @IsNumber()
  idProdutoCatalogo!: number;

  @IsString()
  linha!: string;

  @IsString()
  produto!: string;

  @IsString()
  cor!: string;

  @IsOptional()
  @IsString()
  @IsIn(['PERFIL', 'VIDRO', 'ACESSORIO'])
  tipoCorPrincipal?: string;

  @IsOptional()
  @IsString()
  corPerfil?: string | null;

  @IsOptional()
  @IsString()
  corVidro?: string | null;

  @IsOptional()
  @IsString()
  corAcessorio?: string | null;

  @IsOptional()
  @IsString()
  unidadeVenda?: string;

  @IsNumber()
  @Min(0.0001)
  quantidade!: number;

  @IsNumber()
  @Min(0)
  valorUnitario!: number;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => GastoItemDto)
  gastos?: GastoItemDto[];
}

export class CriarVendaDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ItemVendaDto)
  itens!: ItemVendaDto[];

  /**
   * Previsão do saldo em aberto (YYYY-MM-DD).
   * Obrigatória quando ainda resta valor a receber; dispensada se o pagamento quita 100%.
   */
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dataPrevisaoRecebimento?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dataVenda?: string;

  /**
   * Dia em que o sinal/pagamento entrou no caixa (YYYY-MM-DD).
   * Sem este campo, o sinal entra na data da venda. Não pode ser futura.
   */
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dataRecebimento?: string;

  @IsOptional()
  @IsString()
  observacao?: string;

  /** Matrícula (PK) do cliente em dim_cliente — obrigatória. */
  @IsString()
  @Matches(/^\d{8}$/, {
    message: 'idCliente deve ser a matrícula de 8 dígitos',
  })
  idCliente!: string;

  /** Sinal pago no ato do fechamento. Sem sinal = 100% a receber. */
  @IsOptional()
  @IsBoolean()
  houveSinal?: boolean;

  @ValidateIf((o: CriarVendaDto) => o.houveSinal === true)
  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  valorSinal?: number;
}

export class CriarCustoDto {
  @IsNumber()
  idCustoCatalogo!: number;

  @IsString()
  descricao!: string;

  @IsOptional()
  @IsString()
  tipoCusto?: string;

  @IsOptional()
  @IsString()
  espessura?: string | null;

  @IsOptional()
  @IsString()
  linha?: string | null;

  @IsNumber()
  @Min(0.01)
  valor!: number;

  @IsNumber()
  @Min(0.0001)
  quantidade!: number;

  @IsNumber()
  @Min(0)
  valorUnitario!: number;

  @IsBoolean()
  associadoAVenda!: boolean;

  /**
   * Sem venda e item de material: true = vai para o estoque (sai do caixa,
   * entra na análise só quando for usado); false = despesa do mês.
   */
  @IsOptional()
  @IsBoolean()
  paraEstoque?: boolean;

  @ValidateIf((o: CriarCustoDto) => o.associadoAVenda === true)
  @IsString()
  idVenda?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dataCusto?: string;

  @IsOptional()
  @IsString()
  observacao?: string;
}

export class ListarVendasQueryDto {
  @IsOptional()
  @IsString()
  q?: string;

  /** Data de registro da venda (YYYY-MM-DD). */
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  data?: string;
}

export class CalendarioVendasQueryDto {
  /** Mês do calendário (YYYY-MM). Sem valor, usa o mês vigente. */
  @IsOptional()
  @Matches(/^\d{4}-\d{2}$/)
  mes?: string;
}

/** Custos avulsos do mês: todos, só estoque ou só associados a venda. */
export class ListarCustosEstoqueQueryDto {
  @IsOptional()
  @IsString()
  q?: string;

  /** Competência YYYY-MM (data_emissao_nf). Sem valor, mês vigente. */
  @IsOptional()
  @Matches(/^\d{4}-\d{2}$/)
  mes?: string;

  /** todos = estoque e venda; estoque = sem venda; venda = associado à venda. */
  @IsOptional()
  @IsIn(['todos', 'estoque', 'venda'])
  vinculo?: 'todos' | 'estoque' | 'venda';
}

export class AtualizarCustoEstoqueDto {
  @IsNumber()
  @Min(0.0001)
  quantidade!: number;

  @IsNumber()
  @Min(0)
  valorUnitario!: number;

  /** Total = quantidade × valorUnitario (servidor recalcula). */
  @IsOptional()
  @IsNumber()
  @Min(0.01)
  valor?: number;

  @IsOptional()
  @IsString()
  descricao?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dataCusto?: string;

  @IsOptional()
  @IsString()
  observacao?: string;
}

/** Mesmo payload da criação — substitui itens/custos da venda. */
export class AtualizarVendaDto extends CriarVendaDto {}
