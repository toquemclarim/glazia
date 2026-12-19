import { BadRequestException, Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { entitlementsFor } from '../billing/plan.entitlements';
import type { AuthContext } from './auth-context';
import {
  CARGOS_CONFIGURAVEIS,
  MODULOS,
  MODULOS_INFO,
  PADRAO,
  isCargoConfiguravel,
  isModulo,
  isNivel,
  montarMatriz,
  nivelValidoParaModulo,
  resolverPermissoes,
  type LinhaPermissao,
  type MapaPermissoes,
  type MatrizPermissoes,
} from './permissoes';

/** Por quanto tempo a matriz e o plano de uma empresa ficam em memória. */
const CACHE_MS = 30_000;

type Entrada = {
  matriz: MatrizPermissoes;
  plano: string | null;
  expira: number;
};

@Injectable()
export class PermissoesService {
  private readonly cache = new Map<string, Entrada>();

  constructor(private readonly db: DatabaseService) {}

  private get tabela() {
    return this.db.table('cfg_permissao');
  }

  /** Permissões efetivas do usuário (cargo + matriz da empresa + plano). */
  async doUsuario(auth: AuthContext): Promise<MapaPermissoes> {
    if (auth.cargo === 'PLATFORM') {
      return resolverPermissoes('PLATFORM', PADRAO, null);
    }
    const { matriz, plano } = await this.carregar(auth.empresaId);
    return resolverPermissoes(auth.cargo, matriz, plano);
  }

  /** Grade cargo × módulo para a tela de Equipe. */
  async obterMatriz(empresaId: string) {
    const { matriz, plano } = await this.carregar(empresaId, true);
    return {
      cargos: CARGOS_CONFIGURAVEIS,
      modulos: MODULOS.map((id) => ({
        id,
        nome: MODULOS_INFO[id].nome,
        niveis: MODULOS_INFO[id].niveis,
      })),
      matriz,
      padrao: PADRAO,
      planoPermiteExportar: entitlementsFor(plano).export,
    };
  }

  /**
   * Salva as células enviadas. Células iguais ao padrão não são gravadas:
   * assim continuam acompanhando o padrão se ele mudar no futuro.
   */
  async salvarMatriz(auth: AuthContext, entrada: unknown) {
    const celulas = this.validar(entrada);

    await this.db.transaction(async (tx) => {
      for (const c of celulas) {
        if (PADRAO[c.cargo][c.modulo] === c.nivel) {
          await tx.query(
            `
            DELETE FROM ${this.tabela}
            WHERE id_empresa = @empresaId AND cargo = @cargo AND modulo = @modulo
          `,
            { empresaId: auth.empresaId, cargo: c.cargo, modulo: c.modulo },
          );
        } else {
          await tx.query(
            `
            INSERT INTO ${this.tabela}
              (id_empresa, cargo, modulo, nivel, alterado_em, alterado_por)
            VALUES (@empresaId, @cargo, @modulo, @nivel, now(), @por)
            ON CONFLICT (id_empresa, cargo, modulo) DO UPDATE SET
              nivel = EXCLUDED.nivel,
              alterado_em = now(),
              alterado_por = EXCLUDED.alterado_por
          `,
            {
              empresaId: auth.empresaId,
              cargo: c.cargo,
              modulo: c.modulo,
              nivel: c.nivel,
              por: auth.userId,
            },
          );
        }
      }
    });

    this.cache.delete(auth.empresaId);
    return this.obterMatriz(auth.empresaId);
  }

  async restaurarPadrao(auth: AuthContext) {
    await this.db.query(
      `DELETE FROM ${this.tabela} WHERE id_empresa = @empresaId`,
      { empresaId: auth.empresaId },
    );
    this.cache.delete(auth.empresaId);
    return this.obterMatriz(auth.empresaId);
  }

  /** Chamado quando o plano da empresa muda (console Ops). */
  invalidar(empresaId: string) {
    this.cache.delete(empresaId);
  }

  private async carregar(
    empresaId: string,
    semCache = false,
  ): Promise<{ matriz: MatrizPermissoes; plano: string | null }> {
    const agora = Date.now();
    const atual = this.cache.get(empresaId);
    if (!semCache && atual && atual.expira > agora) {
      return atual;
    }

    const [linhas, empresa] = await Promise.all([
      this.db.query<LinhaPermissao>(
        `
        SELECT cargo, modulo, nivel
        FROM ${this.tabela}
        WHERE id_empresa = @empresaId
      `,
        { empresaId },
      ),
      this.db.query<{ plano_assinatura: string | null }>(
        `
        SELECT plano_assinatura
        FROM ${this.db.table('dim_empresa')}
        WHERE id_empresa = @empresaId
        LIMIT 1
      `,
        { empresaId },
      ),
    ]);

    const entrada: Entrada = {
      matriz: montarMatriz(linhas),
      plano: empresa[0]?.plano_assinatura ?? null,
      expira: agora + CACHE_MS,
    };
    this.cache.set(empresaId, entrada);
    return entrada;
  }

  /** Aceita { matriz: { ADM: { vendas: 'ver', ... }, ... } }, parcial. */
  private validar(entrada: unknown) {
    const matriz =
      entrada && typeof entrada === 'object'
        ? (entrada as { matriz?: unknown }).matriz
        : undefined;
    if (!matriz || typeof matriz !== 'object' || Array.isArray(matriz)) {
      throw new BadRequestException('Envie a matriz de permissões');
    }

    const celulas: {
      cargo: (typeof CARGOS_CONFIGURAVEIS)[number];
      modulo: (typeof MODULOS)[number];
      nivel: MapaPermissoes[keyof MapaPermissoes];
    }[] = [];

    for (const [cargo, modulos] of Object.entries(matriz)) {
      if (cargo === 'DIRETOR') {
        throw new BadRequestException(
          'O Diretor sempre tem acesso total e não entra na matriz',
        );
      }
      if (!isCargoConfiguravel(cargo)) {
        throw new BadRequestException(`Cargo inválido: ${cargo}`);
      }
      if (!modulos || typeof modulos !== 'object' || Array.isArray(modulos)) {
        throw new BadRequestException(`Permissões inválidas para ${cargo}`);
      }
      for (const [modulo, nivel] of Object.entries(modulos)) {
        if (!isModulo(modulo)) {
          throw new BadRequestException(`Módulo inválido: ${modulo}`);
        }
        if (!isNivel(nivel) || !nivelValidoParaModulo(modulo, nivel)) {
          throw new BadRequestException(
            `Nível inválido para ${cargo} em ${modulo}`,
          );
        }
        celulas.push({ cargo, modulo, nivel });
      }
    }

    if (!celulas.length) {
      throw new BadRequestException('Nenhuma permissão enviada');
    }
    return celulas;
  }
}
