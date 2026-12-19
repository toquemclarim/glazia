import { SetMetadata } from '@nestjs/common';
import type { Regra } from './permissoes';

export const ACESSO_KEY = 'glaziaAcesso';

/**
 * Toda rota autenticada declara quem pode usá-la. Rota sem declaração é
 * recusada pelo PermissaoGuard (nega por padrão).
 */
export type Acesso =
  | { tipo: 'permissao'; regras: readonly Regra[] }
  | { tipo: 'diretor' }
  | { tipo: 'platform' }
  | { tipo: 'autenticado' };

/**
 * Exige pelo menos uma das regras, ex.: @Permissao('vendas:ver') ou
 * @Permissao('clientes:ver', 'vendas:editar'). Só usuários de empresa.
 */
export const Permissao = (...regras: [Regra, ...Regra[]]) =>
  SetMetadata(ACESSO_KEY, { tipo: 'permissao', regras } satisfies Acesso);

/** Só o Diretor (ex.: editar a matriz de permissões). */
export const SomenteDiretor = () =>
  SetMetadata(ACESSO_KEY, { tipo: 'diretor' } satisfies Acesso);

/** Só o operador do console Ops. */
export const SomentePlatform = () =>
  SetMetadata(ACESSO_KEY, { tipo: 'platform' } satisfies Acesso);

/** Qualquer usuário autenticado (perfil, /me, preferências da conta). */
export const Autenticado = () =>
  SetMetadata(ACESSO_KEY, { tipo: 'autenticado' } satisfies Acesso);
