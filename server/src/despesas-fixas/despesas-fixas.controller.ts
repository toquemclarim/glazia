import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import type { AuthContext } from '../auth/auth-context';
import { Permissao } from '../auth/acesso.decorator';
import { CurrentAuth } from '../auth/current-auth.decorator';
import { PermissoesAtuais } from '../auth/permissoes-atuais.decorator';
import { atendeAlguma, type MapaPermissoes } from '../auth/permissoes';
import { DespesasFixasService } from './despesas-fixas.service';
import {
  AtualizarDespesaFixaDto,
  CriarDespesaFixaDto,
  MarcarPagoDto,
} from './dto/despesas-fixas.dto';

/**
 * Lançar parcelas passadas como pagas, ou apagar pagamentos ao remover,
 * mexe no caixa: exige caixa:editar.
 */
function assertPodeMexerNoCaixa(mexe: boolean, permissoes: MapaPermissoes) {
  if (mexe && !atendeAlguma(permissoes, ['caixa:editar'])) {
    throw new ForbiddenException({
      statusCode: 403,
      code: 'SEM_PERMISSAO',
      message: 'Seu cargo não pode lançar nem apagar pagamentos no caixa',
      exige: ['caixa:editar'],
    });
  }
}

@Controller('despesas-fixas')
export class DespesasFixasController {
  constructor(private readonly service: DespesasFixasService) {}

  @Permissao('custos_fixos:ver')
  @Get('categorias')
  categorias() {
    return this.service.listarCategorias();
  }

  /** Próximos vencimentos (padrão: 5 dias) — tela inicial do diretor. */
  @Permissao('caixa:ver')
  @Get('proximos-vencimentos')
  proximos(@CurrentAuth() auth: AuthContext, @Query('dias') dias?: string) {
    const n = dias ? Number(dias) : 5;
    return this.service.proximosVencimentos(
      auth,
      Number.isFinite(n) && n > 0 ? Math.min(n, 30) : 5,
    );
  }

  @Permissao('custos_fixos:ver')
  @Get()
  listar(@CurrentAuth() auth: AuthContext) {
    return this.service.listar(auth);
  }

  @Permissao('custos_fixos:ver')
  @Get(':id/historico-pagamentos')
  historico(@CurrentAuth() auth: AuthContext, @Param('id') id: string) {
    return this.service.historicoPagamentos(auth, id);
  }

  @Permissao('custos_fixos:editar')
  @Post()
  criar(
    @CurrentAuth() auth: AuthContext,
    @PermissoesAtuais() permissoes: MapaPermissoes,
    @Body() body: CriarDespesaFixaDto,
  ) {
    assertPodeMexerNoCaixa(
      Boolean(body.retroativoPago) ||
        Boolean(body.parcelasPassadas?.some((p) => p.pago)),
      permissoes,
    );
    return this.service.criar(auth, body);
  }

  @Permissao('caixa:editar')
  @Post(':id/marcar-pago')
  marcarPago(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Body() body: MarcarPagoDto = {},
  ) {
    return this.service.marcarPago(
      auth,
      id,
      body?.idTransacao,
      body?.dataPagamento,
      body?.valorAcrescimo,
    );
  }

  @Permissao('custos_fixos:editar')
  @Patch(':id')
  atualizar(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @PermissoesAtuais() permissoes: MapaPermissoes,
    @Body() body: AtualizarDespesaFixaDto,
  ) {
    assertPodeMexerNoCaixa(Boolean(body.retroativoPago), permissoes);
    return this.service.atualizar(auth, id, body);
  }

  /** `?descartarPagamentos=true`: cadastro feito por engano, pagamentos saem do caixa. */
  @Permissao('custos_fixos:editar')
  @Delete(':id')
  remover(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @PermissoesAtuais() permissoes: MapaPermissoes,
    @Query('descartarPagamentos') descartarPagamentos?: string,
  ) {
    const descartar = descartarPagamentos === 'true';
    assertPodeMexerNoCaixa(descartar, permissoes);
    return this.service.remover(auth, id, descartar);
  }
}
