import {
  CARGOS_CONFIGURAVEIS,
  MODULOS,
  PADRAO,
  atendeAlguma,
  montarMatriz,
  resolverPermissoes,
} from './permissoes';

/**
 * O padrão precisa reproduzir as regras de cargo que existiam antes
 * (roles.ts): assertOperador, assertConsultaVendas, assertAnalista,
 * assertDiretoria e assertGestaoEquipe.
 */
describe('permissões padrão = regras antigas de cargo', () => {
  const pode = (
    cargo: 'ADM' | 'DIRETOR' | 'SOCIO' | 'VENDAS' | 'PLATFORM',
    regra: Parameters<typeof atendeAlguma>[1][number],
  ) => atendeAlguma(resolverPermissoes(cargo, PADRAO, 'PRO'), [regra]);

  it.each([
    // assertOperador: ADM, DIRETOR, VENDAS
    ['vendas:editar', ['ADM', 'DIRETOR', 'VENDAS']],
    ['custos:editar', ['ADM', 'DIRETOR', 'VENDAS']],
    ['custos:ver', ['ADM', 'DIRETOR', 'VENDAS']],
    ['clientes:editar', ['ADM', 'DIRETOR', 'VENDAS']],
    // assertConsultaVendas: + SOCIO
    ['vendas:ver', ['ADM', 'DIRETOR', 'VENDAS', 'SOCIO']],
    // assertAnalista: DIRETOR, SOCIO
    ['analise:ver', ['DIRETOR', 'SOCIO']],
    ['caixa:ver', ['DIRETOR', 'SOCIO']],
    // assertDiretoria / assertGestaoEquipe: só DIRETOR
    ['custos_fixos:ver', ['DIRETOR']],
    ['custos_fixos:editar', ['DIRETOR']],
    ['caixa:editar', ['DIRETOR']],
    ['equipe:ver', ['DIRETOR']],
    ['equipe:editar', ['DIRETOR']],
  ] as const)('%s → %j', (regra, permitidos) => {
    for (const cargo of [
      'ADM',
      'DIRETOR',
      'SOCIO',
      'VENDAS',
      'PLATFORM',
    ] as const) {
      expect([cargo, pode(cargo, regra)]).toEqual([
        cargo,
        (permitidos as readonly string[]).includes(cargo),
      ]);
    }
  });

  it('PLATFORM não acessa nenhum módulo de empresa', () => {
    const mapa = resolverPermissoes('PLATFORM', PADRAO, 'PRO');
    expect(Object.values(mapa).every((n) => n === 'nenhum')).toBe(true);
  });

  it('exportar segue o plano: BASIC nunca exporta, nem o Diretor', () => {
    expect(resolverPermissoes('DIRETOR', PADRAO, 'BASIC').exportar).toBe(
      'nenhum',
    );
    expect(resolverPermissoes('SOCIO', PADRAO, 'BASIC').exportar).toBe(
      'nenhum',
    );
    expect(resolverPermissoes('DIRETOR', PADRAO, 'PRO').exportar).toBe('ver');
    expect(resolverPermissoes('SOCIO', PADRAO, 'STANDARD').exportar).toBe(
      'ver',
    );
  });

  it('padrão cobre todos os módulos de todos os cargos configuráveis', () => {
    for (const cargo of CARGOS_CONFIGURAVEIS) {
      expect(Object.keys(PADRAO[cargo]).sort()).toEqual([...MODULOS].sort());
    }
  });
});

describe('montarMatriz', () => {
  it('aplica o que o Diretor salvou por cima do padrão', () => {
    const m = montarMatriz([
      { cargo: 'SOCIO', modulo: 'caixa', nivel: 'nenhum' },
      { cargo: 'ADM', modulo: 'custos_fixos', nivel: 'editar' },
    ]);
    expect(m.SOCIO.caixa).toBe('nenhum');
    expect(m.ADM.custos_fixos).toBe('editar');
    expect(m.VENDAS).toEqual(PADRAO.VENDAS);
  });

  it('ignora linhas inválidas (DIRETOR, módulo desconhecido, editar em análise)', () => {
    const m = montarMatriz([
      { cargo: 'DIRETOR', modulo: 'vendas', nivel: 'nenhum' },
      { cargo: 'ADM', modulo: 'xpto', nivel: 'editar' },
      { cargo: 'ADM', modulo: 'analise', nivel: 'editar' },
    ]);
    expect(m).toEqual(PADRAO);
  });

  it('não altera o objeto PADRAO', () => {
    const antes = JSON.stringify(PADRAO);
    montarMatriz([{ cargo: 'ADM', modulo: 'vendas', nivel: 'nenhum' }]);
    expect(JSON.stringify(PADRAO)).toBe(antes);
  });

  it('Diretor sempre tem tudo, mesmo com a matriz zerada', () => {
    const zerada = montarMatriz(
      CARGOS_CONFIGURAVEIS.flatMap((cargo) =>
        MODULOS.map((modulo) => ({ cargo, modulo, nivel: 'nenhum' })),
      ),
    );
    const d = resolverPermissoes('DIRETOR', zerada, 'PRO');
    expect(d.vendas).toBe('editar');
    expect(d.equipe).toBe('editar');
    expect(d.analise).toBe('ver');
  });
});
