import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  entitlementsFor,
  podeAdicionarUsuario,
} from '../billing/plan.entitlements';
import type { AuthContext } from './auth-context';
import type { ConvidarUsuarioEquipeDto } from './dto/equipe.dto';
import { rotuloCargo } from './permissoes';
import { SupabaseAuthService } from './supabase-auth.service';
import { UsuariosStore, type UsuarioAuthRow } from './usuarios.store';

export type UsuarioEquipePublico = {
  idUser: string;
  email: string;
  nomeCompleto: string;
  cargo: UsuarioAuthRow['cargo'];
  dataNascimento: string | null;
  ativo: boolean;
  /** Convidado que ainda não definiu a senha. */
  convitePendente: boolean;
  criadoEm: string;
  alteradoEm: string | null;
};

@Injectable()
export class EquipeService {
  constructor(
    private readonly usuariosStore: UsuariosStore,
    private readonly supabase: SupabaseAuthService,
  ) {}

  async listar(auth: AuthContext): Promise<UsuarioEquipePublico[]> {
    const rows = await this.usuariosStore.listByEmpresa(auth.empresaId);
    return rows.map((row) => this.toPublico(row));
  }

  /** Cria o acesso no Supabase Auth e envia o e-mail de convite. */
  async convidar(
    auth: AuthContext,
    dto: ConvidarUsuarioEquipeDto,
  ): Promise<{ usuario: UsuarioEquipePublico; conviteEnviadoPara: string }> {
    await this.assertLimiteUsuarios(auth.empresaId);

    const email = dto.email.trim().toLowerCase();
    const conflito = await this.usuariosStore.findByEmailAny(email);
    if (conflito) {
      throw new BadRequestException('Este e-mail já está em uso');
    }

    const nome = dto.nomeCompleto.trim();
    const authUserId = await this.supabase.convidar(
      email,
      await this.dadosConvite(auth, nome, dto.cargo),
    );

    let row: UsuarioAuthRow;
    try {
      row = await this.usuariosStore.createUsuario({
        idUser: `user-${randomUUID()}`,
        empresaId: auth.empresaId,
        email,
        authUserId,
        nomeCompleto: nome,
        cargo: dto.cargo,
        dataNascimento: dto.dataNascimento ?? null,
        deveTrocarSenha: true,
      });
    } catch (error) {
      await this.supabase.excluirSilencioso(authUserId);
      throw error;
    }

    return { usuario: this.toPublico(row), conviteEnviadoPara: email };
  }

  /** Reenvia o convite de quem ainda não definiu a senha. */
  async reenviarConvite(auth: AuthContext, idUser: string) {
    const target = await this.buscarNaEmpresa(auth, idUser);
    if (!target.ativo) {
      throw new BadRequestException('Reative o usuário antes de reenviar');
    }
    if (!target.deve_trocar_senha) {
      throw new BadRequestException(
        'Este usuário já definiu a senha. Se esqueceu, use "Esqueci a senha" na tela de login.',
      );
    }
    await this.supabase.convidar(
      target.email,
      await this.dadosConvite(auth, target.nome_completo, target.cargo),
    );
    return { conviteEnviadoPara: target.email };
  }

  async alterarAtivo(
    auth: AuthContext,
    idUser: string,
    ativo: boolean,
  ): Promise<UsuarioEquipePublico> {
    if (idUser === auth.userId && !ativo) {
      throw new BadRequestException('Você não pode desativar a própria conta');
    }

    const target = await this.buscarNaEmpresa(auth, idUser);

    if (target.cargo === 'DIRETOR' && auth.cargo !== 'DIRETOR') {
      throw new ForbiddenException(
        'Apenas o Diretor pode ativar ou desativar outro Diretor',
      );
    }

    if (!ativo && target.cargo === 'DIRETOR' && target.ativo) {
      const ativos = await this.usuariosStore.countActiveByCargo(
        auth.empresaId,
        'DIRETOR',
      );
      if (ativos <= 1) {
        throw new BadRequestException(
          'Não é possível desativar o único Diretor ativo da empresa',
        );
      }
    }

    if (target.ativo === ativo) {
      return this.toPublico(target);
    }

    if (ativo) {
      await this.assertLimiteUsuarios(auth.empresaId);
    }

    // Auth primeiro: se falhar, nada muda no banco. O banco também já barra
    // o usuário inativo em toda requisição, o ban corta o refresh da sessão.
    if (target.auth_user_id) {
      if (ativo) {
        await this.supabase.desbloquear(target.auth_user_id);
      } else {
        await this.supabase.bloquear(target.auth_user_id);
      }
    }

    const updated = await this.usuariosStore.setAtivo(idUser, ativo);
    return this.toPublico(updated);
  }

  private async dadosConvite(
    auth: AuthContext,
    nome: string,
    cargo: UsuarioAuthRow['cargo'],
  ) {
    const empresa = await this.usuariosStore.getEmpresaAssinatura(
      auth.empresaId,
    );
    return {
      nome,
      empresa: empresa?.nomeFantasia,
      cargo: rotuloCargo(cargo),
      convidadoPor: auth.nomeCompleto,
    };
  }

  private async buscarNaEmpresa(auth: AuthContext, idUser: string) {
    const target = await this.usuariosStore.findByIdAny(idUser);
    if (!target || target.id_empresa !== auth.empresaId) {
      throw new NotFoundException('Usuário não encontrado nesta empresa');
    }
    return target;
  }

  private async assertLimiteUsuarios(empresaId: string) {
    const plano = await this.usuariosStore.getEmpresaPlano(empresaId);
    const ativos = await this.usuariosStore.countActiveByEmpresa(empresaId);
    if (!podeAdicionarUsuario(plano, ativos)) {
      const { label, maxUsuarios } = entitlementsFor(plano);
      throw new ForbiddenException(
        `Plano ${label} permite no máximo ${maxUsuarios} usuário(s) ativo(s). Faça upgrade para adicionar mais.`,
      );
    }
  }

  private toPublico(row: UsuarioAuthRow): UsuarioEquipePublico {
    return {
      idUser: row.id_user,
      email: row.email,
      nomeCompleto: row.nome_completo,
      cargo: row.cargo,
      dataNascimento: row.data_nascimento,
      ativo: row.ativo,
      convitePendente: row.deve_trocar_senha,
      criadoEm: row.criado_em,
      alteradoEm: row.alterado_em,
    };
  }
}
