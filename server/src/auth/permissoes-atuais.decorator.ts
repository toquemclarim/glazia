import {
  createParamDecorator,
  ForbiddenException,
  type ExecutionContext,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import type { AuthenticatedRequest } from './auth-context';
import type { MapaPermissoes } from './permissoes';

/** O PermissaoGuard guarda aqui o mapa que ele já calculou para a rota. */
export type RequestComPermissoes = AuthenticatedRequest & {
  permissoes?: MapaPermissoes;
};

/**
 * Mapa de permissões do usuário na rota atual. Só existe em rotas com
 * @Permissao (é o guard que calcula); em outra rota, falha fechado.
 */
export const PermissoesAtuais = createParamDecorator(
  (_data: unknown, context: ExecutionContext): MapaPermissoes => {
    const request = context
      .switchToHttp()
      .getRequest<RequestComPermissoes & FastifyRequest>();
    if (!request.permissoes) {
      throw new ForbiddenException('Acesso negado');
    }
    return request.permissoes;
  },
);
