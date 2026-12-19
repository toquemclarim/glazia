import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import {
  diasRestantesTrial,
  empresaBloqueada,
  empresaOperacional,
  trialFimFrom,
  TRIAL_DIAS,
} from '../billing/subscription';
import { DatabaseService } from '../database/database.service';
import { DespesasFixasService } from '../despesas-fixas/despesas-fixas.service';
import type { AuthContext } from './auth-context';
import type { SignupDto } from './dto/signup.dto';
import { normalizarDiaInicio } from '../periodo/periodo';
import { PermissoesService } from './permissoes.service';
import { SupabaseAuthService } from './supabase-auth.service';
import { UsuariosStore, type UsuarioAuthRow } from './usuarios.store';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  /** Último acesso visto por este processo (mostrado no perfil). */
  private readonly lastLogins = new Map<string, string>();
  /** Empresas cujo início do teste já foi conferido por este processo. */
  private readonly trialConferido = new Set<string>();

  constructor(
    private readonly supabase: SupabaseAuthService,
    private readonly usuariosStore: UsuariosStore,
    private readonly db: DatabaseService,
    private readonly despesasFixas: DespesasFixasService,
    private readonly permissoes: PermissoesService,
  ) {}

  /**
   * Autocadastro público: empresa em Trial (14 dias) + Diretor.
   * O acesso é criado no Supabase Auth com a senha escolhida, mas só entra
   * depois de confirmar o e-mail. Os 14 dias contam do primeiro acesso.
   */
  async signup(dto: SignupDto) {
    if (dto.senha !== dto.confirmarSenha) {
      throw new BadRequestException('As senhas não coincidem');
    }
    if (!dto.aceitouTermos) {
      throw new BadRequestException('É necessário aceitar os Termos de Uso');
    }

    const emailLogin = dto.emailLogin.trim().toLowerCase();
    const emailContato = dto.emailContato.trim().toLowerCase();
    const telefone = dto.telefone.replace(/\D/g, '');
    const nomeDiretor = dto.nomeDiretor.trim();

    if (telefone.length < 10 || telefone.length > 11) {
      throw new BadRequestException('Telefone inválido');
    }

    const conflito = await this.usuariosStore.findByEmailAny(emailLogin);
    if (conflito) {
      throw new BadRequestException('Este e-mail de login já está em uso');
    }

    const empresaId = await this.criarIdEmpresa(dto.nomeFantasia);
    const authUserId = await this.supabase.criarAguardandoConfirmacao(
      emailLogin,
      dto.senha,
      nomeDiretor,
    );
    // Antes de gravar a empresa: se o e-mail não sai, não sobra nada pela metade.
    try {
      await this.supabase.enviarConfirmacaoCadastro(emailLogin);
    } catch (error) {
      await this.supabase.excluirSilencioso(authUserId);
      throw error;
    }

    let diretor: UsuarioAuthRow;
    try {
      const inicio = new Date();
      await this.db.query(
        `
        INSERT INTO ${this.db.table('dim_empresa')} (
          id_empresa, nome_fantasia, razao_social, cnpj, plano_assinatura,
          data_onboarding, status_assinatura, contato_nome, contato_email,
          contato_telefone, trial_inicio, trial_fim, dia_inicio_periodo,
          criado_em, alterado_em
        ) VALUES (
          @idEmpresa, @nome, @razao, @cnpj, 'TRIAL',
          CURRENT_DATE, 'trial', @contatoNome, @contatoEmail,
          @telefone, @trialInicio, @trialFim, @diaInicio, now(), NULL
        )
      `,
        {
          idEmpresa: empresaId,
          nome: dto.nomeFantasia.trim(),
          razao: dto.razaoSocial?.trim() || null,
          cnpj: dto.cnpj?.replace(/\D/g, '') || null,
          contatoNome: nomeDiretor,
          contatoEmail: emailContato,
          telefone,
          trialInicio: inicio.toISOString(),
          trialFim: trialFimFrom(inicio).toISOString(),
          diaInicio: normalizarDiaInicio(dto.diaInicioPeriodo),
        },
      );

      diretor = await this.usuariosStore.createUsuario({
        idUser: `user-${randomUUID()}`,
        empresaId,
        email: emailLogin,
        authUserId,
        nomeCompleto: nomeDiretor,
        cargo: 'DIRETOR',
        // A senha foi escolhida agora; não há senha temporária para trocar.
        deveTrocarSenha: false,
      });
    } catch (error) {
      await this.supabase.excluirSilencioso(authUserId);
      await this.db
        .query(
          `DELETE FROM ${this.db.table('dim_empresa')} WHERE id_empresa = @id`,
          { id: empresaId },
        )
        .catch(() => undefined);
      throw error;
    }

    try {
      await this.despesasFixas.seedTemplateVidracaria(
        this.toAuthContext(diretor),
      );
    } catch (error) {
      this.logger.warn(
        `Seed custos trial falhou (${empresaId}): ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }

    this.logger.log(
      `Signup trial: ${empresaId} · ${emailLogin} · ${TRIAL_DIAS} dias`,
    );

    return { ok: true, email: emailLogin, confirmacaoPendente: true };
  }

  /**
   * Token do Supabase → usuário do Glazia. Cargo, empresa e "ativo" vêm do
   * banco a cada requisição, então desativar alguém vale na hora.
   */
  async resolveAuthFromToken(token: string): Promise<AuthContext> {
    const { sub, email } = await this.supabase.verificarToken(token);
    let user = await this.usuariosStore.findByAuthUserId(sub);

    if (!user) {
      throw new UnauthorizedException(
        'Seu acesso ao Glazia não está ativo. Fale com o Diretor da sua empresa.',
      );
    }

    await this.iniciarTrialNoPrimeiroAcesso(user);
    await this.refreshEmpresaStatus(user);
    await this.assertPodeAutenticar(user);

    // Troca de e-mail é feita no Supabase (com confirmação); aqui só espelhamos.
    if (email && email.toLowerCase() !== user.email.toLowerCase()) {
      user = await this.sincronizarEmail(user, email.toLowerCase());
    }

    return this.toAuthContext(user);
  }

  /** Bloqueia rotas de negócio quando a empresa não está operacional. */
  async assertEmpresaOperacional(auth: AuthContext) {
    if (auth.cargo === 'PLATFORM') return;
    const status = await this.usuariosStore.expireTrialIfNeeded(auth.empresaId);
    if (!empresaOperacional(status)) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'EMPRESA_INATIVA',
        message:
          'O período de avaliação encerrou ou a empresa está inativa. Fale conosco pelo WhatsApp para ativar.',
      });
    }
  }

  async me(auth: AuthContext) {
    const user = await this.usuariosStore.findById(auth.userId);
    if (!user) {
      throw new UnauthorizedException('Sessão inválida ou usuário inativo');
    }
    await this.refreshEmpresaStatus(user);

    let ultimoLogin = this.lastLogins.get(user.id_user) ?? null;
    if (!ultimoLogin) {
      ultimoLogin = new Date().toISOString();
      this.lastLogins.set(user.id_user, ultimoLogin);
      void this.usuariosStore
        .touchUltimoLogin(user.id_user, ultimoLogin)
        .catch(() => undefined);
    }

    const [assinatura, permissoes] = await Promise.all([
      this.usuariosStore.getEmpresaAssinatura(user.id_empresa),
      this.permissoes.doUsuario(this.toAuthContext(user)),
    ]);
    const status = assinatura?.statusAssinatura ?? 'ativa';
    const trialFim = assinatura?.trialFim ?? null;

    return {
      id: user.id_user,
      idUser: user.id_user,
      email: user.email,
      nome: user.nome_completo,
      nomeCompleto: user.nome_completo,
      empresaId: user.id_empresa,
      cargo: user.cargo,
      dataNascimento: user.data_nascimento,
      ultimoLogin,
      plano: assinatura?.planoAssinatura ?? 'BASIC',
      /** Convidado que ainda não definiu a senha pelo link do e-mail. */
      deveTrocarSenha:
        user.cargo === 'PLATFORM' ? false : user.deve_trocar_senha,
      statusAssinatura: status,
      empresaNome: assinatura?.nomeFantasia ?? null,
      trialInicio: assinatura?.trialInicio ?? null,
      trialFim,
      trialDiasRestantes:
        status === 'trial' ? diasRestantesTrial(trialFim) : null,
      empresaBloqueada: empresaBloqueada(status),
      diaInicioPeriodo: assinatura?.diaInicioPeriodo ?? 1,
      analiseInicio: assinatura?.analiseInicio ?? null,
      saldoCaixaInicial: assinatura?.saldoCaixaInicial ?? null,
      /** Método do estoque escolhido pelo Diretor (null = ainda não escolheu; usa preço médio). */
      metodoEstoque: assinatura?.metodoEstoque ?? null,
      /** Diretor de empresa nova ainda não passou pelo assistente de primeiro acesso. */
      onboardingPendente:
        user.cargo === 'DIRETOR' &&
        assinatura != null &&
        assinatura.onboardingConcluidoEm == null,
      permissoes,
      podeConfigurarPermissoes: user.cargo === 'DIRETOR',
    };
  }

  /** O front chama depois de supabase.auth.updateUser({ password }). */
  async senhaDefinida(auth: AuthContext) {
    await this.usuariosStore.updateUser(auth.userId, {
      deve_trocar_senha: false,
    });
    return this.me(auth);
  }

  /** Preferência da empresa. Qualquer usuário autenticado pode alterar. */
  async alterarDiaInicioPeriodo(empresaId: string, diaInicioPeriodo: number) {
    const dia = normalizarDiaInicio(diaInicioPeriodo);
    if (dia !== diaInicioPeriodo) {
      throw new BadRequestException('Escolha um dia entre 1 e 28');
    }
    const [row] = await this.db.query<{ dia_inicio_periodo: number }>(
      `
      UPDATE ${this.db.table('dim_empresa')}
      SET dia_inicio_periodo = @dia,
          alterado_em = now()
      WHERE id_empresa = @empresaId
      RETURNING dia_inicio_periodo
    `,
      { empresaId, dia },
    );
    if (!row) {
      throw new BadRequestException('Empresa não encontrada');
    }
    return { diaInicioPeriodo: Number(row.dia_inicio_periodo) };
  }

  /** Permissão (caixa:editar) checada na rota. */
  async informarSaldoCaixaInicial(auth: AuthContext, saldo: number) {
    if (!Number.isFinite(saldo)) {
      throw new BadRequestException('Informe o saldo de caixa');
    }
    const valor = Math.round(saldo * 100) / 100;
    const [empresa] = await this.db.query<{ analise_inicio: string | null }>(
      `
      SELECT analise_inicio
      FROM ${this.db.table('dim_empresa')}
      WHERE id_empresa = @empresaId
      LIMIT 1
    `,
      { empresaId: auth.empresaId },
    );
    if (!empresa?.analise_inicio) {
      throw new BadRequestException(
        'Esta empresa não pede saldo inicial de caixa',
      );
    }
    await this.db.query(
      `
      UPDATE ${this.db.table('dim_empresa')}
      SET saldo_caixa_inicial = @valor,
          alterado_em = now()
      WHERE id_empresa = @empresaId
    `,
      { empresaId: auth.empresaId, valor },
    );
    return {
      saldoCaixaInicial: valor,
      analiseInicio: String(empresa.analise_inicio).slice(0, 10),
    };
  }

  private async sincronizarEmail(user: UsuarioAuthRow, email: string) {
    try {
      return await this.usuariosStore.updateUser(user.id_user, { email });
    } catch (error) {
      this.logger.warn(
        `Não foi possível espelhar o e-mail novo de ${user.id_user}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return user;
    }
  }

  /**
   * O teste de 14 dias começa quando o Diretor entra pela primeira vez (o
   * cadastro pode ficar dias esperando a confirmação do e-mail). Vale para
   * empresa em teste em que ninguém nunca entrou.
   */
  private async iniciarTrialNoPrimeiroAcesso(user: UsuarioAuthRow) {
    if (user.cargo !== 'DIRETOR' || this.trialConferido.has(user.id_empresa)) {
      return;
    }
    const inicio = new Date();
    await this.db.query(
      `
      UPDATE ${this.db.table('dim_empresa')} e
      SET trial_inicio = @inicio,
          trial_fim = @fim,
          alterado_em = now()
      WHERE e.id_empresa = @empresaId
        AND e.status_assinatura = 'trial'
        AND NOT EXISTS (
          SELECT 1 FROM ${this.db.table('dim_usuario')} u
          WHERE u.id_empresa = e.id_empresa
            AND u.ultimo_login IS NOT NULL
        )
    `,
      {
        empresaId: user.id_empresa,
        inicio: inicio.toISOString(),
        fim: trialFimFrom(inicio).toISOString(),
      },
    );
    this.trialConferido.add(user.id_empresa);
  }

  private async refreshEmpresaStatus(user: UsuarioAuthRow) {
    if (user.cargo === 'PLATFORM') return;
    await this.usuariosStore.expireTrialIfNeeded(user.id_empresa);
  }

  /** Sessão: suspensa/cancelada bloqueiam; inativa autentica (modal no FE). */
  private async assertPodeAutenticar(user: UsuarioAuthRow) {
    if (user.cargo === 'PLATFORM') return;
    const status = await this.usuariosStore.getEmpresaStatus(user.id_empresa);
    if (status === 'suspensa' || status === 'cancelada') {
      throw new UnauthorizedException(
        'Acesso suspenso para esta empresa. Fale com o suporte Glazia.',
      );
    }
  }

  private async criarIdEmpresa(nome: string) {
    const base = nome
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40);
    const slug = base
      ? `empresa-${base}`
      : `empresa-${randomUUID().slice(0, 8)}`;
    const existente = await this.db.query<{ id_empresa: string }>(
      `SELECT id_empresa FROM ${this.db.table('dim_empresa')} WHERE id_empresa = @id LIMIT 1`,
      { id: slug },
    );
    return existente.length > 0 ? `${slug}-${randomUUID().slice(0, 8)}` : slug;
  }

  private toAuthContext(user: UsuarioAuthRow): AuthContext {
    return {
      userId: user.id_user,
      email: user.email,
      empresaId: user.id_empresa,
      nomeCompleto: user.nome_completo,
      cargo: user.cargo,
      dataNascimento: user.data_nascimento,
    };
  }
}
