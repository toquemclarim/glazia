import { entitlementsFor } from '../billing/plan.entitlements';
import type { Cargo } from './auth-context';

/**
 * Módulos que o Diretor configura por cargo (Equipe → Permissões).
 *
 * - vendas: lista/detalhe (ver) e lançar/editar/excluir venda (editar).
 * - custos: custos operacionais e de estoque.
 * - clientes: cadastro de clientes.
 * - custos_fixos: cadastro de despesas fixas.
 * - caixa: fluxo de caixa, contas a pagar/receber e próximos vencimentos (ver);
 *   marcar pago/recebido e saldo inicial (editar).
 * - analise: análise financeira, painel de sócios e calendário de vendas.
 * - equipe: lista da equipe (ver); convidar e ativar/desativar (editar).
 * - exportar: exportar PDF/Excel. Também depende do plano.
 */
export const MODULOS = [
  'vendas',
  'custos',
  'clientes',
  'custos_fixos',
  'caixa',
  'analise',
  'equipe',
  'exportar',
] as const;
export type Modulo = (typeof MODULOS)[number];

export const NIVEIS = ['nenhum', 'ver', 'editar'] as const;
export type Nivel = (typeof NIVEIS)[number];

/** Cargos que entram na matriz. DIRETOR tem sempre tudo; PLATFORM fica fora. */
export const CARGOS_CONFIGURAVEIS = ['ADM', 'SOCIO', 'VENDAS'] as const;
export type CargoConfiguravel = (typeof CARGOS_CONFIGURAVEIS)[number];

export type MapaPermissoes = Record<Modulo, Nivel>;
export type MatrizPermissoes = Record<CargoConfiguravel, MapaPermissoes>;

/** Regra exigida por uma rota, no formato "modulo:nivel". */
export type Regra = `${Modulo}:${Exclude<Nivel, 'nenhum'>}`;

export const MODULOS_INFO: Record<
  Modulo,
  { nome: string; niveis: readonly Nivel[] }
> = {
  vendas: { nome: 'Vendas', niveis: NIVEIS },
  custos: { nome: 'Custos', niveis: NIVEIS },
  clientes: { nome: 'Clientes', niveis: NIVEIS },
  custos_fixos: { nome: 'Custos fixos', niveis: NIVEIS },
  caixa: { nome: 'Caixa', niveis: NIVEIS },
  // Módulos só de leitura: "ver" é o nível máximo.
  analise: { nome: 'Análise', niveis: ['nenhum', 'ver'] },
  exportar: { nome: 'Exportar', niveis: ['nenhum', 'ver'] },
  equipe: { nome: 'Equipe', niveis: NIVEIS },
};

const RANK: Record<Nivel, number> = { nenhum: 0, ver: 1, editar: 2 };

function mapa(
  base: Nivel,
  overrides: Partial<MapaPermissoes> = {},
): MapaPermissoes {
  const out = {} as MapaPermissoes;
  for (const m of MODULOS) {
    out[m] = overrides[m] ?? limitarAoModulo(m, base);
  }
  return out;
}

/**
 * Padrão de toda empresa: reproduz as regras que existiam em roles.ts
 * (assertOperador, assertConsultaVendas, assertAnalista, assertDiretoria,
 * assertGestaoEquipe). Exportar não dependia de cargo, só do plano.
 */
export const PADRAO: MatrizPermissoes = {
  ADM: mapa('nenhum', {
    vendas: 'editar',
    custos: 'editar',
    clientes: 'editar',
    exportar: 'ver',
  }),
  VENDAS: mapa('nenhum', {
    vendas: 'editar',
    custos: 'editar',
    clientes: 'editar',
    exportar: 'ver',
  }),
  SOCIO: mapa('nenhum', {
    vendas: 'ver',
    caixa: 'ver',
    analise: 'ver',
    exportar: 'ver',
  }),
};

/** Nomes dos cargos como aparecem no app (src/pages/Equipe.tsx). */
export function rotuloCargo(cargo: Cargo): string {
  const rotulos: Record<Cargo, string> = {
    ADM: 'ADM',
    DIRETOR: 'Diretor',
    SOCIO: 'Sócio',
    VENDAS: 'Vendas',
    PLATFORM: 'Operação Glazia',
  };
  return rotulos[cargo];
}

export function permissoesTotais(): MapaPermissoes {
  return mapa('editar');
}

export function permissoesVazias(): MapaPermissoes {
  return mapa('nenhum');
}

export function isModulo(value: unknown): value is Modulo {
  return (MODULOS as readonly unknown[]).includes(value);
}

export function isNivel(value: unknown): value is Nivel {
  return (NIVEIS as readonly unknown[]).includes(value);
}

export function isCargoConfiguravel(
  value: unknown,
): value is CargoConfiguravel {
  return (CARGOS_CONFIGURAVEIS as readonly unknown[]).includes(value);
}

export function nivelValidoParaModulo(modulo: Modulo, nivel: Nivel): boolean {
  return MODULOS_INFO[modulo].niveis.includes(nivel);
}

function limitarAoModulo(modulo: Modulo, nivel: Nivel): Nivel {
  const niveis = MODULOS_INFO[modulo].niveis;
  return niveis.includes(nivel) ? nivel : niveis[niveis.length - 1];
}

export function nivelAtende(atual: Nivel, exigido: Nivel): boolean {
  return RANK[atual] >= RANK[exigido];
}

/** true se o mapa atende a pelo menos uma das regras. */
export function atendeAlguma(
  permissoes: MapaPermissoes,
  regras: readonly Regra[],
): boolean {
  return regras.some((regra) => {
    const [modulo, nivel] = regra.split(':') as [Modulo, Nivel];
    return nivelAtende(permissoes[modulo], nivel);
  });
}

export type LinhaPermissao = {
  cargo: string;
  modulo: string;
  nivel: string;
};

/** Padrão + o que o Diretor salvou. Linhas inválidas são ignoradas. */
export function montarMatriz(
  linhas: readonly LinhaPermissao[],
): MatrizPermissoes {
  const matriz = {
    ADM: { ...PADRAO.ADM },
    SOCIO: { ...PADRAO.SOCIO },
    VENDAS: { ...PADRAO.VENDAS },
  };
  for (const l of linhas) {
    if (
      isCargoConfiguravel(l.cargo) &&
      isModulo(l.modulo) &&
      isNivel(l.nivel) &&
      nivelValidoParaModulo(l.modulo, l.nivel)
    ) {
      matriz[l.cargo][l.modulo] = l.nivel;
    }
  }
  return matriz;
}

/**
 * Permissões efetivas de um usuário: cargo (Diretor = tudo) e depois o plano
 * (exportar só nos planos que incluem exportação).
 */
export function resolverPermissoes(
  cargo: Cargo,
  matriz: MatrizPermissoes,
  plano: string | null | undefined,
): MapaPermissoes {
  let efetivo: MapaPermissoes;
  if (cargo === 'DIRETOR') {
    efetivo = permissoesTotais();
  } else if (isCargoConfiguravel(cargo)) {
    efetivo = { ...matriz[cargo] };
  } else {
    // PLATFORM e qualquer valor inesperado não acessam módulos de empresa.
    return permissoesVazias();
  }

  if (!entitlementsFor(plano).export) {
    efetivo.exportar = 'nenhum';
  }
  return efetivo;
}
