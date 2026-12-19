import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Acesso } from './acesso.decorator';
import { PermissaoGuard } from './permissao.guard';
import { PADRAO, resolverPermissoes } from './permissoes';
import type { PermissoesService } from './permissoes.service';

describe('PermissaoGuard', () => {
  const reflector = { getAllAndOverride: jest.fn() } as unknown as Reflector;
  const permissoes = {
    doUsuario: jest.fn(
      (auth: { cargo: 'ADM' | 'DIRETOR' | 'SOCIO' | 'VENDAS' | 'PLATFORM' }) =>
        Promise.resolve(resolverPermissoes(auth.cargo, PADRAO, 'PRO')),
    ),
  } as unknown as PermissoesService;
  const guard = new PermissaoGuard(reflector, permissoes);

  const ctx = (cargo: string | null) =>
    ({
      getHandler: () => function rota() {},
      getClass: () => class Teste {},
      switchToHttp: () => ({
        getRequest: () =>
          cargo ? { auth: { cargo, empresaId: 'e1', userId: 'u1' } } : {},
      }),
    }) as never;

  const declarar = (publico: boolean, acesso?: Acesso) =>
    (reflector.getAllAndOverride as jest.Mock).mockImplementation(
      (key: string) => (key === 'isPublic' ? publico : acesso),
    );

  beforeEach(() => jest.clearAllMocks());

  it('rota pública passa sem usuário', async () => {
    declarar(true);
    await expect(guard.canActivate(ctx(null))).resolves.toBe(true);
  });

  it('nega rota sem declaração de acesso', async () => {
    declarar(false, undefined);
    await expect(guard.canActivate(ctx('DIRETOR'))).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('aplica a matriz: SOCIO vê vendas mas não edita', async () => {
    declarar(false, { tipo: 'permissao', regras: ['vendas:ver'] });
    await expect(guard.canActivate(ctx('SOCIO'))).resolves.toBe(true);
    declarar(false, { tipo: 'permissao', regras: ['vendas:editar'] });
    await expect(guard.canActivate(ctx('SOCIO'))).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('aceita qualquer uma das regras', async () => {
    declarar(false, {
      tipo: 'permissao',
      regras: ['clientes:ver', 'vendas:editar'],
    });
    await expect(guard.canActivate(ctx('VENDAS'))).resolves.toBe(true);
  });

  it('@SomenteDiretor e @SomentePlatform', async () => {
    declarar(false, { tipo: 'diretor' });
    await expect(guard.canActivate(ctx('DIRETOR'))).resolves.toBe(true);
    await expect(guard.canActivate(ctx('ADM'))).rejects.toThrow(
      ForbiddenException,
    );
    declarar(false, { tipo: 'platform' });
    await expect(guard.canActivate(ctx('PLATFORM'))).resolves.toBe(true);
    await expect(guard.canActivate(ctx('DIRETOR'))).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('PLATFORM não passa por rota de módulo de empresa', async () => {
    declarar(false, { tipo: 'permissao', regras: ['vendas:ver'] });
    await expect(guard.canActivate(ctx('PLATFORM'))).rejects.toThrow(
      ForbiddenException,
    );
  });
});
