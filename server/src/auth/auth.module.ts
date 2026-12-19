import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { DespesasFixasModule } from '../despesas-fixas/despesas-fixas.module';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { ContaController } from './conta.controller';
import { EquipeController } from './equipe.controller';
import { EquipeService } from './equipe.service';
import { OnboardingController } from './onboarding.controller';
import { OnboardingService } from './onboarding.service';
import { PermissaoGuard } from './permissao.guard';
import { PermissoesService } from './permissoes.service';
import { SupabaseAuthService } from './supabase-auth.service';
import { UsuariosStore } from './usuarios.store';

@Module({
  imports: [DespesasFixasModule],
  controllers: [
    AuthController,
    ContaController,
    EquipeController,
    OnboardingController,
  ],
  providers: [
    AuthService,
    EquipeService,
    OnboardingService,
    PermissoesService,
    SupabaseAuthService,
    UsuariosStore,
    // Ordem importa: primeiro identifica o usuário, depois checa a permissão.
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: PermissaoGuard },
  ],
  exports: [AuthService, PermissoesService, SupabaseAuthService, UsuariosStore],
})
export class AuthModule {}
