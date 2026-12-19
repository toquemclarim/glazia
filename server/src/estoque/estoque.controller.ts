import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import type { AuthContext } from '../auth/auth-context';
import { Permissao, SomenteDiretor } from '../auth/acesso.decorator';
import { CurrentAuth } from '../auth/current-auth.decorator';
import {
  ContagemEstoqueDto,
  DefinirMetodoEstoqueDto,
  LancarEstoqueInicialDto,
  SimularSaidaQueryDto,
} from './dto/estoque.dto';
import { EstoqueService } from './estoque.service';

@Controller('estoque')
export class EstoqueController {
  constructor(private readonly service: EstoqueService) {}

  @Permissao('custos:ver')
  @Get()
  listar(@CurrentAuth() auth: AuthContext) {
    return this.service.listar(auth);
  }

  /** Itens com saldo, para o formulário da venda. */
  @Permissao('custos:ver', 'vendas:editar')
  @Get('disponiveis')
  disponiveis(@CurrentAuth() auth: AuthContext) {
    return this.service.disponiveis(auth);
  }

  @Permissao('custos:ver', 'vendas:editar')
  @Get('simular')
  simular(
    @CurrentAuth() auth: AuthContext,
    @Query() query: SimularSaidaQueryDto,
  ) {
    return this.service.simular(
      auth,
      query.idCustoCatalogo,
      query.quantidade,
      query.idVenda,
    );
  }

  @Permissao('custos:ver')
  @Get('itens/:id')
  detalhe(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.service.detalheItem(auth, id);
  }

  @Permissao('custos:editar')
  @Post('inicial')
  estoqueInicial(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: LancarEstoqueInicialDto,
  ) {
    return this.service.lancarEstoqueInicial(auth, dto.itens);
  }

  @Permissao('custos:editar')
  @Post('contagem')
  contagem(@CurrentAuth() auth: AuthContext, @Body() dto: ContagemEstoqueDto) {
    return this.service.registrarContagem(
      auth,
      dto.idCustoCatalogo,
      dto.quantidadeContada,
    );
  }

  /** Configurado na página Conta. Vale daqui em diante. */
  @SomenteDiretor()
  @Patch('metodo')
  definirMetodo(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: DefinirMetodoEstoqueDto,
  ) {
    return this.service.definirMetodo(auth, dto.metodo);
  }
}
