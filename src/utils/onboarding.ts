/** Para onde o assistente de primeiro acesso leva depois de concluído. */
export const ROTA_APOS_ONBOARDING = '/despesas?guia=1'

let concluidoNestaSessao = false

export function marcarOnboardingConcluido() {
  concluidoNestaSessao = true
}

/**
 * O router aplica a navegação como transição: a atualização do usuário
 * renderiza antes, e /configurar precisa saber para onde mandar.
 */
export function onboardingAcabouDeConcluir() {
  return concluidoNestaSessao
}
