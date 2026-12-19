import { Injectable } from '@nestjs/common';
import { DatabaseService, type Queryable } from '../database/database.service';

export type UsuarioAuthRow = {
  id_user: string;
  id_empresa: string;
  email: string;
  /** auth.users.id no Supabase Auth. */
  auth_user_id: string | null;
  nome_completo: string;
  cargo: 'ADM' | 'DIRETOR' | 'SOCIO' | 'VENDAS' | 'PLATFORM';
  data_nascimento: string | null;
  ativo: boolean;
  deve_trocar_senha: boolean;
  criado_em: string;
  alterado_em: string | null;
};

type RawUsuario = Omit<
  UsuarioAuthRow,
  'criado_em' | 'alterado_em' | 'deve_trocar_senha' | 'ativo'
> & {
  criado_em: Date | string;
  alterado_em: Date | string | null;
  deve_trocar_senha: boolean | null;
  ativo: boolean | null;
};

const CAMPOS = `
  id_user, id_empresa, email, auth_user_id::text AS auth_user_id, nome_completo, cargo,
  data_nascimento, ativo, COALESCE(deve_trocar_senha, FALSE) AS deve_trocar_senha,
  criado_em, alterado_em
`;

@Injectable()
export class UsuariosStore {
  constructor(private readonly db: DatabaseService) {}

  private get tabela() {
    return this.db.table('ctl_usuario');
  }

  async getEmpresaStatus(empresaId: string): Promise<string | null> {
    const info = await this.getEmpresaAssinatura(empresaId);
    return info?.statusAssinatura ?? null;
  }

  async getEmpresaPlano(empresaId: string): Promise<string | null> {
    const info = await this.getEmpresaAssinatura(empresaId);
    return info?.planoAssinatura ?? null;
  }

  async getEmpresaAssinatura(empresaId: string): Promise<{
    statusAssinatura: string;
    planoAssinatura: string | null;
    trialInicio: string | null;
    trialFim: string | null;
    nomeFantasia: string;
    diaInicioPeriodo: number;
    analiseInicio: string | null;
    saldoCaixaInicial: number | null;
    onboardingConcluidoEm: string | null;
    metodoEstoque: 'MEDIO' | 'PEPS' | null;
  } | null> {
    const [row] = await this.db.query<{
      status_assinatura: string;
      plano_assinatura: string | null;
      trial_inicio: Date | string | null;
      trial_fim: Date | string | null;
      nome_fantasia: string;
      dia_inicio_periodo: number | null;
      analise_inicio: string | null;
      saldo_caixa_inicial: number | null;
      onboarding_concluido_em: Date | string | null;
      metodo_estoque: string | null;
    }>(
      `
      SELECT
        status_assinatura,
        plano_assinatura,
        trial_inicio,
        trial_fim,
        nome_fantasia,
        dia_inicio_periodo,
        analise_inicio,
        saldo_caixa_inicial,
        onboarding_concluido_em,
        -- Tolerante: o /me não cai se a migration 0025 ainda não rodou.
        to_jsonb(e) ->> 'metodo_estoque' AS metodo_estoque
      FROM ${this.db.table('dim_empresa')} e
      WHERE id_empresa = @empresaId
      LIMIT 1
    `,
      { empresaId },
    );
    if (!row) return null;
    const dia = Number(row.dia_inicio_periodo);
    return {
      statusAssinatura: row.status_assinatura,
      planoAssinatura: row.plano_assinatura,
      trialInicio: row.trial_inicio
        ? row.trial_inicio instanceof Date
          ? row.trial_inicio.toISOString()
          : String(row.trial_inicio)
        : null,
      trialFim: row.trial_fim
        ? row.trial_fim instanceof Date
          ? row.trial_fim.toISOString()
          : String(row.trial_fim)
        : null,
      nomeFantasia: row.nome_fantasia,
      diaInicioPeriodo:
        Number.isInteger(dia) && dia >= 1 && dia <= 28 ? dia : 1,
      analiseInicio: row.analise_inicio
        ? String(row.analise_inicio).slice(0, 10)
        : null,
      saldoCaixaInicial:
        row.saldo_caixa_inicial == null
          ? null
          : Number(row.saldo_caixa_inicial),
      onboardingConcluidoEm: row.onboarding_concluido_em
        ? row.onboarding_concluido_em instanceof Date
          ? row.onboarding_concluido_em.toISOString()
          : String(row.onboarding_concluido_em)
        : null,
      metodoEstoque:
        row.metodo_estoque === 'MEDIO' || row.metodo_estoque === 'PEPS'
          ? row.metodo_estoque
          : null,
    };
  }

  /** Se o trial venceu, marca a empresa como inativa (dados preservados). */
  async expireTrialIfNeeded(empresaId: string): Promise<string | null> {
    const [row] = await this.db.query<{
      status_assinatura: string;
      trial_fim: Date | string | null;
    }>(
      `
      UPDATE ${this.db.table('dim_empresa')}
      SET status_assinatura = 'inativa',
          alterado_em = now()
      WHERE id_empresa = @empresaId
        AND status_assinatura = 'trial'
        AND trial_fim IS NOT NULL
        AND trial_fim <= now()
      RETURNING status_assinatura, trial_fim
    `,
      { empresaId },
    );
    if (row) return 'inativa';
    return this.getEmpresaStatus(empresaId);
  }

  async countActiveByEmpresa(empresaId: string): Promise<number> {
    const [row] = await this.db.query<{ total: string | number }>(
      `
      SELECT COUNT(*)::int AS total
      FROM ${this.tabela}
      WHERE id_empresa = @empresaId AND ativo = TRUE
    `,
      { empresaId },
    );
    return Number(row?.total ?? 0);
  }

  async touchUltimoLogin(idUser: string, quando: string): Promise<void> {
    await this.db.query(
      `
      UPDATE ${this.db.table('dim_usuario')}
      SET ultimo_login = @quando
      WHERE id_user = @idUser
    `,
      { idUser, quando },
    );
  }

  async listAll(): Promise<UsuarioAuthRow[]> {
    const rows = await this.db.query<RawUsuario>(`
      SELECT ${CAMPOS}
      FROM ${this.tabela}
      ORDER BY nome_completo
    `);
    return rows.map((r) => this.toRow(r));
  }

  async listByEmpresa(empresaId: string): Promise<UsuarioAuthRow[]> {
    const rows = await this.db.query<RawUsuario>(
      `
      SELECT ${CAMPOS}
      FROM ${this.tabela}
      WHERE id_empresa = @empresaId
      ORDER BY
        CASE WHEN ativo THEN 0 ELSE 1 END,
        nome_completo
    `,
      { empresaId },
    );
    return rows.map((r) => this.toRow(r));
  }

  async countActiveByCargo(
    empresaId: string,
    cargo: UsuarioAuthRow['cargo'],
  ): Promise<number> {
    const [{ total }] = await this.db.query<{ total: number }>(
      `
      SELECT COUNT(*) AS total
      FROM ${this.tabela}
      WHERE id_empresa = @empresaId
        AND cargo = @cargo
        AND ativo = TRUE
    `,
      { empresaId, cargo },
    );
    return Number(total);
  }

  /** Usuário ativo dono do token do Supabase Auth. */
  async findByAuthUserId(authUserId: string): Promise<UsuarioAuthRow | null> {
    const [row] = await this.db.query<RawUsuario>(
      `
      SELECT ${CAMPOS}
      FROM ${this.tabela}
      WHERE auth_user_id = @authUserId::uuid AND ativo = TRUE
      LIMIT 1
    `,
      { authUserId },
    );
    return row ? this.toRow(row) : null;
  }

  async findByEmail(email: string): Promise<UsuarioAuthRow | null> {
    const [row] = await this.db.query<RawUsuario>(
      `
      SELECT ${CAMPOS}
      FROM ${this.tabela}
      WHERE LOWER(email) = LOWER(@email) AND ativo = TRUE
      LIMIT 1
    `,
      { email },
    );
    return row ? this.toRow(row) : null;
  }

  /** Inclui inativos — útil para checar conflito de e-mail no cadastro. */
  async findByEmailAny(email: string): Promise<UsuarioAuthRow | null> {
    const [row] = await this.db.query<RawUsuario>(
      `
      SELECT ${CAMPOS}
      FROM ${this.tabela}
      WHERE LOWER(email) = LOWER(@email)
      LIMIT 1
    `,
      { email },
    );
    return row ? this.toRow(row) : null;
  }

  async findById(idUser: string): Promise<UsuarioAuthRow | null> {
    const [row] = await this.db.query<RawUsuario>(
      `
      SELECT ${CAMPOS}
      FROM ${this.tabela}
      WHERE id_user = @idUser AND ativo = TRUE
      LIMIT 1
    `,
      { idUser },
    );
    return row ? this.toRow(row) : null;
  }

  async findByIdAny(idUser: string): Promise<UsuarioAuthRow | null> {
    const [row] = await this.db.query<RawUsuario>(
      `
      SELECT ${CAMPOS}
      FROM ${this.tabela}
      WHERE id_user = @idUser
      LIMIT 1
    `,
      { idUser },
    );
    return row ? this.toRow(row) : null;
  }

  async createUsuario(input: {
    idUser: string;
    empresaId: string;
    email: string;
    authUserId: string;
    nomeCompleto: string;
    cargo: UsuarioAuthRow['cargo'];
    dataNascimento?: string | null;
    /** TRUE para convidados: ainda precisam definir a senha pelo link. */
    deveTrocarSenha: boolean;
  }): Promise<UsuarioAuthRow> {
    const agora = new Date().toISOString();
    const row: UsuarioAuthRow = {
      id_user: input.idUser,
      id_empresa: input.empresaId,
      email: input.email,
      auth_user_id: input.authUserId,
      nome_completo: input.nomeCompleto,
      cargo: input.cargo,
      data_nascimento: input.dataNascimento ?? null,
      ativo: true,
      deve_trocar_senha: input.deveTrocarSenha,
      criado_em: agora,
      alterado_em: null,
    };

    await this.db.transaction(async (tx) => {
      await this.ensureEmpresa(tx, row.id_empresa);
      await this.upsertUsuario(tx, row);
      await this.syncDimUsuario(tx, row);
    });

    return row;
  }

  async setAtivo(idUser: string, ativo: boolean): Promise<UsuarioAuthRow> {
    return this.db.transaction(async (tx) => {
      const [atualizado] = await tx.query<RawUsuario>(
        `
        UPDATE ${this.tabela}
        SET ativo = @ativo,
            alterado_em = now()
        WHERE id_user = @idUser
        RETURNING ${CAMPOS}
      `,
        { idUser, ativo },
      );

      if (!atualizado) {
        throw new Error('Usuário não encontrado');
      }

      const row = this.toRow(atualizado);
      await this.syncDimUsuario(tx, row);
      return row;
    });
  }

  async updateUser(
    idUser: string,
    patch: Partial<
      Pick<
        UsuarioAuthRow,
        'email' | 'nome_completo' | 'alterado_em' | 'deve_trocar_senha'
      >
    >,
  ): Promise<UsuarioAuthRow> {
    return this.db.transaction(async (tx) => {
      const [atualizado] = await tx.query<RawUsuario>(
        `
        UPDATE ${this.tabela}
        SET email = COALESCE(@email, email),
            nome_completo = COALESCE(@nomeCompleto, nome_completo),
            deve_trocar_senha = CASE
              WHEN @deveTrocarSenha::boolean IS NOT NULL THEN @deveTrocarSenha
              ELSE deve_trocar_senha
            END,
            alterado_em = now()
        WHERE id_user = @idUser
        RETURNING ${CAMPOS}
      `,
        {
          idUser,
          email: patch.email ?? null,
          nomeCompleto: patch.nome_completo ?? null,
          deveTrocarSenha:
            patch.deve_trocar_senha === undefined
              ? null
              : patch.deve_trocar_senha,
        },
      );

      if (!atualizado) {
        throw new Error('Usuário não encontrado');
      }

      const row = this.toRow(atualizado);
      await this.syncDimUsuario(tx, row);
      return row;
    });
  }

  /** O tenant é a raiz de todas as FKs; sem ele nada mais pode existir. */
  private async ensureEmpresa(tx: Queryable, empresaId: string) {
    await tx.query(
      `
      INSERT INTO ${this.db.table('dim_empresa')} (id_empresa, nome_fantasia, data_onboarding)
      VALUES (@empresaId, @nome, CURRENT_DATE)
      ON CONFLICT (id_empresa) DO NOTHING
    `,
      { empresaId, nome: 'Glazia' },
    );
  }

  private async upsertUsuario(tx: Queryable, user: UsuarioAuthRow) {
    await tx.query(
      `
      INSERT INTO ${this.tabela}
        (id_user, id_empresa, email, auth_user_id, nome_completo, cargo,
         data_nascimento, ativo, deve_trocar_senha, criado_em, alterado_em)
      VALUES
        (@idUser, @idEmpresa, @email, @authUserId::uuid, @nomeCompleto, @cargo,
         @dataNascimento, @ativo, @deveTrocarSenha, @criadoEm, @alteradoEm)
      ON CONFLICT (id_user) DO UPDATE SET
        email = EXCLUDED.email,
        auth_user_id = EXCLUDED.auth_user_id,
        nome_completo = EXCLUDED.nome_completo,
        cargo = EXCLUDED.cargo,
        data_nascimento = EXCLUDED.data_nascimento,
        ativo = EXCLUDED.ativo,
        deve_trocar_senha = EXCLUDED.deve_trocar_senha,
        alterado_em = now()
    `,
      {
        idUser: user.id_user,
        idEmpresa: user.id_empresa,
        email: user.email,
        authUserId: user.auth_user_id,
        nomeCompleto: user.nome_completo,
        cargo: user.cargo,
        dataNascimento: user.data_nascimento,
        ativo: user.ativo,
        deveTrocarSenha: user.deve_trocar_senha,
        criadoEm: user.criado_em,
        alteradoEm: user.alterado_em,
      },
    );
  }

  /** dim_usuario é a face analítica do login e nunca recebe a senha. */
  private async syncDimUsuario(tx: Queryable, user: UsuarioAuthRow) {
    await tx.query(
      `
      INSERT INTO ${this.db.table('dim_usuario')}
        (id_user, id_empresa, cargo, nome_completo, email, data_nascimento, ativo)
      VALUES
        (@idUser, @idEmpresa, @cargo, @nomeCompleto, @email, @dataNascimento, @ativo)
      ON CONFLICT (id_user) DO UPDATE SET
        id_empresa = EXCLUDED.id_empresa,
        cargo = EXCLUDED.cargo,
        nome_completo = EXCLUDED.nome_completo,
        email = EXCLUDED.email,
        data_nascimento = EXCLUDED.data_nascimento,
        ativo = EXCLUDED.ativo
    `,
      {
        idUser: user.id_user,
        idEmpresa: user.id_empresa,
        cargo: user.cargo,
        nomeCompleto: user.nome_completo,
        email: user.email,
        dataNascimento: user.data_nascimento,
        ativo: user.ativo,
      },
    );
  }

  private toRow(raw: RawUsuario): UsuarioAuthRow {
    return {
      ...raw,
      ativo: Boolean(raw.ativo),
      deve_trocar_senha: Boolean(raw.deve_trocar_senha),
      criado_em: this.asIso(raw.criado_em) ?? new Date().toISOString(),
      alterado_em: this.asIso(raw.alterado_em),
    };
  }

  private asIso(value: Date | string | null): string | null {
    if (!value) return null;
    return value instanceof Date ? value.toISOString() : value;
  }
}
