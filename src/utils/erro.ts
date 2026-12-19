/**
 * Mensagem de um erro para mostrar na tela. O cliente da API anexa
 * "[status url]" para depuração; isso não interessa a quem usa o app.
 */
export function mensagemErro(falha: unknown, padrao: string): string {
  if (!(falha instanceof Error) || !falha.message) return padrao
  return falha.message.replace(/\s*\[\d{3}\s[^\]]*\]\s*$/, '') || padrao
}
