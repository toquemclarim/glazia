import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import type { Environment } from '../config/env';

/** Ban "permanente" do Supabase Auth (100 anos). */
const BAN_PERMANENTE = '876000h';

/**
 * Vai para user_metadata e fica disponível no template de convite do
 * Supabase como {{ .Data.nome }}, {{ .Data.empresa }} etc.
 */
export type DadosConvite = {
  nome: string;
  empresa?: string | null;
  /** Rótulo do cargo como aparece no app (Vendas, Sócio, ADM, Diretor). */
  cargo?: string | null;
  convidadoPor?: string | null;
};

export type TokenSupabase = {
  /** auth.users.id */
  sub: string;
  email: string | null;
};

/**
 * Supabase Auth cuida só da identidade (login, senha, convite, sessão).
 * Cargo e permissões vêm sempre do banco da API, nunca do token.
 */
@Injectable()
export class SupabaseAuthService {
  private readonly logger = new Logger(SupabaseAuthService.name);
  private readonly issuer: string;
  private readonly jwks: ReturnType<typeof createRemoteJWKSet>;
  private readonly auth: SupabaseClient['auth'];
  private readonly admin: SupabaseClient['auth']['admin'];
  private readonly redirectTo: string | undefined;
  /** Para onde o link de confirmação do autocadastro leva. */
  private readonly confirmacaoRedirectTo: string | undefined;

  constructor(config: ConfigService<Environment, true>) {
    const url = config.get('SUPABASE_URL', { infer: true });
    this.issuer = `${url}/auth/v1`;
    // jose guarda as chaves em cache e só busca de novo quando aparece um kid novo.
    this.jwks = createRemoteJWKSet(
      new URL(`${this.issuer}/.well-known/jwks.json`),
      { cooldownDuration: 30_000, cacheMaxAge: 10 * 60_000 },
    );
    this.auth = createClient(
      url,
      config.get('SUPABASE_SERVICE_ROLE_KEY', { infer: true }),
      { auth: { autoRefreshToken: false, persistSession: false } },
    ).auth;
    this.admin = this.auth.admin;
    this.redirectTo = config.get('AUTH_REDIRECT_URL', { infer: true });
    // Mesma origem da página do convite: /definir-senha → /conta-confirmada.
    this.confirmacaoRedirectTo = this.redirectTo
      ? new URL('/conta-confirmada', this.redirectTo).toString()
      : undefined;
  }

  /** Valida assinatura (JWKS), emissor, audiência e validade do access_token. */
  async verificarToken(token: string): Promise<TokenSupabase> {
    let payload: JWTPayload & { email?: unknown; role?: unknown };
    try {
      ({ payload } = await jwtVerify(token, this.jwks, {
        issuer: this.issuer,
        audience: 'authenticated',
        clockTolerance: 30,
      }));
    } catch (error) {
      const code = (error as { code?: string }).code ?? '';
      if (code === 'ERR_JWKS_TIMEOUT' || code === 'ERR_JOSE_GENERIC') {
        this.logger.error(`JWKS indisponível: ${(error as Error).message}`);
      }
      throw new UnauthorizedException('Sessão inválida ou expirada');
    }

    if (payload.role !== 'authenticated' || typeof payload.sub !== 'string') {
      throw new UnauthorizedException('Sessão inválida ou expirada');
    }

    return {
      sub: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : null,
    };
  }

  /** Cria o usuário no Auth e envia o e-mail de convite. Devolve o auth.users.id. */
  async convidar(email: string, dados: DadosConvite): Promise<string> {
    // Só campos preenchidos: o template testa {{ with .Data.empresa }}.
    const meta = Object.fromEntries(
      Object.entries(dados).filter(
        ([, v]) => typeof v === 'string' && v.trim(),
      ),
    );
    const { data, error } = await this.admin.inviteUserByEmail(email, {
      redirectTo: this.redirectTo,
      data: meta,
    });
    if (error || !data.user) {
      throw this.traduzirErro(error, 'enviar o convite');
    }
    return data.user.id;
  }

  /**
   * Autocadastro: cria o usuário com a senha escolhida, ainda sem e-mail
   * confirmado, e envia o e-mail "Confirm signup". Sem confirmar, o Supabase
   * recusa o login.
   */
  async criarAguardandoConfirmacao(email: string, senha: string, nome: string) {
    const { data, error } = await this.admin.createUser({
      email,
      password: senha,
      email_confirm: false,
      user_metadata: { nome },
    });
    if (error || !data.user) {
      throw this.traduzirErro(error, 'criar o acesso');
    }
    return data.user.id;
  }

  /**
   * Envia (ou reenvia) o e-mail de confirmação do cadastro. O createUser do
   * admin não envia nada; o /resend do tipo signup usa o template
   * "Confirm signup" e não depende do cadastro público estar ligado.
   */
  async enviarConfirmacaoCadastro(email: string) {
    const { error } = await this.auth.resend({
      type: 'signup',
      email,
      options: { emailRedirectTo: this.confirmacaoRedirectTo },
    });
    if (error) {
      throw this.traduzirErro(error, 'enviar o e-mail de confirmação');
    }
  }

  async bloquear(authUserId: string) {
    const { error } = await this.admin.updateUserById(authUserId, {
      ban_duration: BAN_PERMANENTE,
    });
    if (error) throw this.traduzirErro(error, 'bloquear o acesso');
  }

  async desbloquear(authUserId: string) {
    const { error } = await this.admin.updateUserById(authUserId, {
      ban_duration: 'none',
    });
    if (error) throw this.traduzirErro(error, 'liberar o acesso');
  }

  /** Desfaz um usuário criado quando o resto do cadastro falha. */
  async excluirSilencioso(authUserId: string) {
    try {
      const { error } = await this.admin.deleteUser(authUserId);
      if (error) throw error;
    } catch (error) {
      this.logger.error(
        `Não foi possível excluir o usuário ${authUserId} do Supabase Auth: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private traduzirErro(
    error: { message?: string; status?: number; code?: string } | null,
    acao: string,
  ) {
    const msg = error?.message ?? 'erro desconhecido';
    const code = error?.code ?? '';
    this.logger.warn(`Supabase Auth falhou ao ${acao}: ${code} ${msg}`);

    if (
      code === 'email_exists' ||
      code === 'user_already_exists' ||
      /already (been )?registered|already exists/i.test(msg)
    ) {
      return new BadRequestException(
        'Este e-mail já tem uma conta de acesso. Use outro e-mail ou fale com o suporte Glazia.',
      );
    }
    if (code === 'weak_password' || /password/i.test(msg)) {
      return new BadRequestException(
        'Senha fraca. Use pelo menos 8 caracteres, misturando letras e números.',
      );
    }
    if (code === 'over_email_send_rate_limit' || error?.status === 429) {
      return new ServiceUnavailableException(
        'Limite de envio de e-mails atingido. Tente de novo em alguns minutos.',
      );
    }
    return new ServiceUnavailableException(
      `Não foi possível ${acao} agora. Tente de novo em instantes.`,
    );
  }
}
