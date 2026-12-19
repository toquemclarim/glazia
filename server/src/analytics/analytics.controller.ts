import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import type { AuthContext } from '../auth/auth-context';
import { Permissao } from '../auth/acesso.decorator';
import { CurrentAuth } from '../auth/current-auth.decorator';
import { PermissoesAtuais } from '../auth/permissoes-atuais.decorator';
import type { MapaPermissoes } from '../auth/permissoes';
import { AnalyticsService } from './analytics.service';
import {
  LinhaTempoCaixaQueryDto,
  MarcarRecebidoDto,
  MesQueryDto,
  ProdutoQueryDto,
} from './dto/analytics-query.dto';

@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  @Permissao('analise:ver')
  @Get('resultado')
  resultado(@CurrentAuth() auth: AuthContext, @Query() query: MesQueryDto) {
    return this.analyticsService.resultadoMensal(auth.empresaId, query.mes);
  }

  @Permissao('analise:ver')
  @Get('rentabilidade')
  rentabilidade(@CurrentAuth() auth: AuthContext, @Query() query: MesQueryDto) {
    return this.analyticsService.rentabilidadeProdutos(
      auth.empresaId,
      query.mes,
    );
  }

  @Permissao('analise:ver')
  @Get('quantidade-produto')
  quantidadeProduto(
    @CurrentAuth() auth: AuthContext,
    @Query() query: ProdutoQueryDto,
  ) {
    return this.analyticsService.quantidadeProduto(
      auth.empresaId,
      query.produto ?? 'Janela',
      query.mes,
    );
  }

  @Permissao('analise:ver')
  @Get('custos-fixos')
  custosFixos(@CurrentAuth() auth: AuthContext, @Query() query: MesQueryDto) {
    return this.analyticsService.custosFixos(auth.empresaId, query.mes);
  }

  @Permissao('caixa:ver')
  @Get('contas-a-vencer')
  contasAVencer(@CurrentAuth() auth: AuthContext, @Query() query: MesQueryDto) {
    return this.analyticsService.contasAVencer(auth.empresaId, query.mes);
  }

  /** Dívidas a pagar: vencidas em aberto + próximas saídas (chat / painel). */
  @Permissao('caixa:ver')
  @Get('contas-a-pagar')
  contasAPagar(@CurrentAuth() auth: AuthContext, @Query('dias') dias?: string) {
    const n = dias ? Number(dias) : 45;
    return this.analyticsService.contasAPagar(
      auth.empresaId,
      Number.isFinite(n) && n > 0 ? n : 45,
    );
  }

  @Permissao('caixa:ver')
  @Get('contas-a-receber')
  contasAReceber(
    @CurrentAuth() auth: AuthContext,
    @Query() query: MesQueryDto,
  ) {
    return this.analyticsService.contasAReceber(auth.empresaId, query.mes);
  }

  @Permissao('caixa:ver')
  @Get('fluxo-caixa')
  fluxoCaixa(@CurrentAuth() auth: AuthContext, @Query() query: MesQueryDto) {
    return this.analyticsService.fluxoCaixaMensal(auth.empresaId, query.mes);
  }

  /** Linha do tempo do caixa: saldo dia a dia e cada fato que o mudou. */
  @Permissao('caixa:ver')
  @Get('linha-tempo-caixa')
  linhaTempoCaixa(
    @CurrentAuth() auth: AuthContext,
    @Query() query: LinhaTempoCaixaQueryDto,
  ) {
    return this.analyticsService.linhaTempoCaixa(auth.empresaId, {
      de: query.de,
      ate: query.ate,
    });
  }

  @Permissao('caixa:editar')
  @Post('contas-a-receber/:id/marcar-recebido')
  marcarRecebido(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body() body: MarcarRecebidoDto = {},
  ) {
    return this.analyticsService.marcarRecebido(
      auth,
      id,
      body?.valorRecebido,
      body?.dataRecebimento,
    );
  }

  @Permissao('analise:ver')
  @Get('projecao-metas')
  projecaoMetas(@CurrentAuth() auth: AuthContext, @Query() query: MesQueryDto) {
    return this.analyticsService.projecaoEMetas(auth.empresaId, query.mes);
  }

  /**
   * O painel junta análise e caixa. Quem vê a análise mas não o caixa
   * (matriz do Diretor) recebe o painel sem fluxo de caixa e contas a receber.
   */
  @Permissao('analise:ver')
  @Get('painel-socios')
  async painelSocios(
    @CurrentAuth() auth: AuthContext,
    @Query() query: MesQueryDto,
    @PermissoesAtuais() permissoes: MapaPermissoes,
  ) {
    const painel = await this.analyticsService.painelSocios(
      auth.empresaId,
      query.mes,
    );
    if (permissoes.caixa !== 'nenhum') return painel;
    return { ...painel, fluxoCaixa: undefined, contasAReceber: undefined };
  }
}
