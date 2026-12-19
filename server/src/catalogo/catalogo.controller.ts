import { Controller, Get, Query } from '@nestjs/common';
import type { AuthContext } from '../auth/auth-context';
import { Permissao } from '../auth/acesso.decorator';
import { CurrentAuth } from '../auth/current-auth.decorator';
import { CatalogoService } from './catalogo.service';
import {
  CatalogoCoresQueryDto,
  CatalogoCustosQueryDto,
  CatalogoProdutosQueryDto,
} from './dto/catalogo-query.dto';

@Controller('catalogo')
export class CatalogoController {
  constructor(private readonly catalogoService: CatalogoService) {}

  /** Linhas comerciais ativas (ex.: GOLD, SUPREMA, TEMPERADO). */
  @Permissao('vendas:editar', 'custos:editar')
  @Get('linhas')
  linhas() {
    return this.catalogoService.listarLinhas();
  }

  /**
   * Cascata do dropdown de venda.
   * Query: linha?, produto?, q?
   */
  @Permissao('vendas:editar', 'custos:editar')
  @Get('produtos')
  produtos(
    @CurrentAuth() auth: AuthContext,
    @Query() query: CatalogoProdutosQueryDto,
  ) {
    return this.catalogoService.listarProdutos(query);
  }

  /**
   * Cores de referência (dim_cor) por aplicação: PERFIL, VIDRO ou ACESSORIO.
   */
  @Permissao('vendas:editar', 'custos:editar')
  @Get('cores')
  cores(
    @CurrentAuth() auth: AuthContext,
    @Query() query: CatalogoCoresQueryDto,
  ) {
    return this.catalogoService.listarCores(query);
  }

  /** Tipos de custo (VIDRO, PERFIL, FERRAGEM...). */
  @Permissao('vendas:editar', 'custos:editar')
  @Get('tipos-custo')
  tiposCusto() {
    return this.catalogoService.listarTiposCusto();
  }

  /**
   * Linhas de custo para cascata Tipo → Linha → Item.
   * Query: tipoCusto?
   */
  @Permissao('vendas:editar', 'custos:editar')
  @Get('custos/linhas')
  linhasCusto(
    @CurrentAuth() auth: AuthContext,
    @Query('tipoCusto') tipoCusto?: string,
  ) {
    return this.catalogoService.listarLinhasCusto(tipoCusto);
  }

  /**
   * Itens de custo/insumo para o CRUD.
   * Query: tipoCusto?, linha?, q?, idProduto?
   */
  @Permissao('vendas:editar', 'custos:editar')
  @Get('custos')
  custos(
    @CurrentAuth() auth: AuthContext,
    @Query() query: CatalogoCustosQueryDto,
  ) {
    return this.catalogoService.listarCustos(query);
  }
}
