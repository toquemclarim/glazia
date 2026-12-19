import { Body, Controller, Get, Param, Patch, Post, Put } from '@nestjs/common';
import { Permissao, SomenteDiretor } from './acesso.decorator';
import type { AuthContext } from './auth-context';
import { CurrentAuth } from './current-auth.decorator';
import {
  AlterarAtivoUsuarioDto,
  ConvidarUsuarioEquipeDto,
} from './dto/equipe.dto';
import { EquipeService } from './equipe.service';
import { PermissoesService } from './permissoes.service';

@Controller('equipe')
export class EquipeController {
  constructor(
    private readonly equipeService: EquipeService,
    private readonly permissoes: PermissoesService,
  ) {}

  @Permissao('equipe:ver')
  @Get('usuarios')
  listar(@CurrentAuth() auth: AuthContext) {
    return this.equipeService.listar(auth);
  }

  @Permissao('equipe:editar')
  @Post('usuarios')
  convidar(
    @CurrentAuth() auth: AuthContext,
    @Body() body: ConvidarUsuarioEquipeDto,
  ) {
    return this.equipeService.convidar(auth, body);
  }

  @Permissao('equipe:editar')
  @Post('usuarios/:idUser/reenviar-convite')
  reenviarConvite(
    @CurrentAuth() auth: AuthContext,
    @Param('idUser') idUser: string,
  ) {
    return this.equipeService.reenviarConvite(auth, idUser);
  }

  @Permissao('equipe:editar')
  @Patch('usuarios/:idUser/ativo')
  alterarAtivo(
    @CurrentAuth() auth: AuthContext,
    @Param('idUser') idUser: string,
    @Body() body: AlterarAtivoUsuarioDto,
  ) {
    return this.equipeService.alterarAtivo(auth, idUser, body.ativo);
  }

  /** Grade cargo × módulo. Só o Diretor vê e altera, mesmo com equipe:editar. */
  @SomenteDiretor()
  @Get('permissoes')
  obterPermissoes(@CurrentAuth() auth: AuthContext) {
    return this.permissoes.obterMatriz(auth.empresaId);
  }

  /**
   * Corpo: { matriz: { ADM: { vendas: 'editar', ... }, SOCIO: {...} } }.
   * Pode ser parcial; validado no service (módulos e níveis variam).
   */
  @SomenteDiretor()
  @Put('permissoes')
  salvarPermissoes(@CurrentAuth() auth: AuthContext, @Body() body: unknown) {
    return this.permissoes.salvarMatriz(auth, body);
  }

  @SomenteDiretor()
  @Post('permissoes/restaurar-padrao')
  restaurarPadrao(@CurrentAuth() auth: AuthContext) {
    return this.permissoes.restaurarPadrao(auth);
  }
}
