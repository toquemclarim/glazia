import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { ACESSO_KEY, type Acesso } from './acesso.decorator';
import type { AuthenticatedRequest } from './auth-context';
import type { RequestComPermissoes } from './permissoes-atuais.decorator';
import { atendeAlguma } from './permissoes';
import { PermissoesService } from './permissoes.service';
import { IS_PUBLIC_KEY } from './public.decorator';

/**
 * Roda depois do AuthGuard. Decide pelo @Permissao/@SomenteDiretor/
 * @SomentePlatform/@Autenticado da rota. Sem declaração = 403.
 */
@Injectable()
export class PermissaoGuard implements CanActivate {
  private readonly logger = new Logger(PermissaoGuard.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly permissoes: PermissoesService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const alvos = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, alvos)) {
      return true;
    }

    const request = context
      .switchToHttp()
      .getRequest<AuthenticatedRequest & FastifyRequest>();
    const auth = request.auth;
    if (!auth) {
      throw new ForbiddenException('Acesso negado');
    }

    const acesso = this.reflector.getAllAndOverride<Acesso | undefined>(
      ACESSO_KEY,
      alvos,
    );

    if (!acesso) {
      this.logger.error(
        `Rota sem declaração de acesso: ${context.getClass().name}.${context.getHandler().name}`,
      );
      throw new ForbiddenException('Acesso negado');
    }

    switch (acesso.tipo) {
      case 'autenticado':
        return true;
      case 'platform':
        if (auth.cargo === 'PLATFORM') return true;
        throw new ForbiddenException(
          'Acesso restrito ao painel da plataforma Glazia',
        );
      case 'diretor':
        if (auth.cargo === 'DIRETOR') return true;
        throw new ForbiddenException('Apenas o Diretor pode fazer isso');
      case 'permissao': {
        const mapa = await this.permissoes.doUsuario(auth);
        (request as RequestComPermissoes).permissoes = mapa;
        if (atendeAlguma(mapa, acesso.regras)) return true;
        throw new ForbiddenException({
          statusCode: 403,
          code: 'SEM_PERMISSAO',
          message: 'Seu cargo não tem permissão para esta ação',
          exige: acesso.regras,
        });
      }
    }
  }
}
