import { Body, Controller, Get, Post } from '@nestjs/common';
import { Autenticado } from './acesso.decorator';
import type { AuthContext } from './auth-context';
import { AllowInactive } from './allow-inactive.decorator';
import { AuthService } from './auth.service';
import { CurrentAuth } from './current-auth.decorator';
import { SignupDto } from './dto/signup.dto';
import { Public } from './public.decorator';

/**
 * Login, logout, recuperação de senha e refresh são feitos pelo front direto
 * no Supabase Auth. A API só recebe o access_token como Bearer.
 */
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('signup')
  signup(@Body() body: SignupDto) {
    return this.authService.signup(body);
  }

  @Autenticado()
  @AllowInactive()
  @Get('me')
  me(@CurrentAuth() auth: AuthContext) {
    return this.authService.me(auth);
  }
}
