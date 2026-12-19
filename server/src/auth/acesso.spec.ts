import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ACESSO_KEY } from './acesso.decorator';
import { IS_PUBLIC_KEY } from './public.decorator';

/** Toda rota precisa declarar quem acessa; o PermissaoGuard nega o resto. */
describe('declaração de acesso em todas as rotas', () => {
  const raiz = join(__dirname, '..');
  const arquivos: string[] = [];
  const varrer = (dir: string) => {
    for (const nome of readdirSync(dir)) {
      const p = join(dir, nome);
      if (statSync(p).isDirectory()) varrer(p);
      else if (nome.endsWith('.controller.ts')) arquivos.push(p);
    }
  };
  varrer(raiz);

  const rotas: { nome: string; ok: boolean }[] = [];
  for (const arq of arquivos) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require(arq) as Record<string, unknown>;
    for (const exp of Object.values(mod)) {
      if (typeof exp !== 'function' || !Reflect.getMetadata(PATH_METADATA, exp))
        continue;
      const proto = (exp as { prototype: Record<string, unknown> }).prototype;
      const classe: unknown =
        Reflect.getMetadata(ACESSO_KEY, exp) ??
        Reflect.getMetadata(IS_PUBLIC_KEY, exp);
      for (const metodo of Object.getOwnPropertyNames(proto)) {
        const fn = proto[metodo];
        if (metodo === 'constructor' || typeof fn !== 'function') continue;
        if (Reflect.getMetadata(METHOD_METADATA, fn) === undefined) continue;
        const ok = Boolean(
          classe ||
          Reflect.getMetadata(ACESSO_KEY, fn) ||
          Reflect.getMetadata(IS_PUBLIC_KEY, fn),
        );
        rotas.push({ nome: `${(exp as { name: string }).name}.${metodo}`, ok });
      }
    }
  }

  it('encontra as rotas', () => {
    expect(rotas.length).toBeGreaterThan(40);
  });

  it('nenhuma rota sem @Permissao/@SomenteDiretor/@SomentePlatform/@Autenticado/@Public', () => {
    expect(rotas.filter((r) => !r.ok).map((r) => r.nome)).toEqual([]);
  });
});
