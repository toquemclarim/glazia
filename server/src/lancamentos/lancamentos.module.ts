import { Module } from '@nestjs/common';
import { EstoqueModule } from '../estoque/estoque.module';
import { LancamentosController } from './lancamentos.controller';
import { LancamentosService } from './lancamentos.service';

@Module({
  imports: [EstoqueModule],
  controllers: [LancamentosController],
  providers: [LancamentosService],
})
export class LancamentosModule {}
