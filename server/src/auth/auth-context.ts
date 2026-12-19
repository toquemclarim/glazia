export type Cargo = 'ADM' | 'DIRETOR' | 'SOCIO' | 'VENDAS' | 'PLATFORM';

/** Cargos que o Diretor pode criar na Equipe (nunca DIRETOR). */
export type CargoConvidavel = 'ADM' | 'SOCIO' | 'VENDAS';

export interface AuthContext {
  userId: string;
  email: string;
  empresaId: string;
  nomeCompleto: string;
  cargo: Cargo;
  dataNascimento: string | null;
}

export interface AuthenticatedRequest {
  auth: AuthContext;
  headers: Record<string, string | string[] | undefined>;
}
