import { Body, Controller, Get, Patch, Post } from '@nestjs/common';
import { Autenticado, Permissao } from './acesso.decorator';
import { AllowInactive } from './allow-inactive.decorator';
import type { AuthContext } from './auth-context';
import { AuthService } from './auth.service';
import { CurrentAuth } from './current-auth.decorator';
import { AlterarPeriodoDto, InformarSaldoCaixaDto } from './dto/conta.dto';

/**
 * Senha e e-mail são trocados pelo front no Supabase Auth
 * (supabase.auth.updateUser). O e-mail novo é espelhado no próximo request.
 */
@Controller('conta')
export class ContaController {
  constructor(private readonly authService: AuthService) {}

  @Autenticado()
  @AllowInactive()
  @Get('perfil')
  perfil(@CurrentAuth() auth: AuthContext) {
    return this.authService.me(auth);
  }

  /** Convidado definiu a senha pelo link: libera o uso normal. */
  @Autenticado()
  @AllowInactive()
  @Post('senha-definida')
  senhaDefinida(@CurrentAuth() auth: AuthContext) {
    return this.authService.senhaDefinida(auth);
  }

  @Autenticado()
  @Patch('periodo')
  alterarPeriodo(
    @CurrentAuth() auth: AuthContext,
    @Body() body: AlterarPeriodoDto,
  ) {
    return this.authService.alterarDiaInicioPeriodo(
      auth.empresaId,
      body.diaInicioPeriodo,
    );
  }

  @Permissao('caixa:editar')
  @Patch('saldo-inicial')
  informarSaldoInicial(
    @CurrentAuth() auth: AuthContext,
    @Body() body: InformarSaldoCaixaDto,
  ) {
    return this.authService.informarSaldoCaixaInicial(
      auth,
      body.saldoCaixaInicial,
    );
  }
}
