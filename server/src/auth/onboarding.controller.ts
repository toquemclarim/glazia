import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { SomenteDiretor } from './acesso.decorator';
import type { AuthContext } from './auth-context';
import { CurrentAuth } from './current-auth.decorator';
import { SalvarOnboardingDto } from './dto/conta.dto';
import { OnboardingService } from './onboarding.service';

/** Assistente de primeiro acesso: só o Diretor da empresa. */
@SomenteDiretor()
@Controller('conta/onboarding')
export class OnboardingController {
  constructor(private readonly onboarding: OnboardingService) {}

  /** Passos 1–3: fechamento, início dos registros e capital nessa data. */
  @HttpCode(200)
  @Post()
  salvar(@CurrentAuth() auth: AuthContext, @Body() body: SalvarOnboardingDto) {
    return this.onboarding.salvar(auth, body);
  }

  @HttpCode(200)
  @Post('concluir')
  concluir(@CurrentAuth() auth: AuthContext) {
    return this.onboarding.concluir(auth);
  }
}
