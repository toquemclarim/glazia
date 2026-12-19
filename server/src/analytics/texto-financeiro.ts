/** Remove códigos internos (vnd_, ctl_, etc.) de textos exibidos na UI. */
export function textoAmigavelFinanceiro(
  descricao: string | null,
  opts: { temVenda: boolean; cliente: string | null },
): string | null {
  if (!descricao?.trim()) {
    if (opts.cliente) return `Recebimento — ${opts.cliente}`;
    return opts.temVenda ? 'Recebimento de venda' : null;
  }

  const texto = descricao
    .replace(
      /\bRecebimento previsto da venda\s+\S+/gi,
      'Recebimento previsto de venda',
    )
    .replace(/\bVenda\s+(vnd_|vit_|flx_)[a-zA-Z0-9]+/gi, 'Venda')
    .replace(/\b(vnd_|vit_|flx_|ctl_|custo_cat_|pc_)[a-zA-Z0-9_-]+/gi, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/[\s·/|,;:.–—-]+$/g, '')
    .trim();

  if (!texto || /^(venda|recebimento|recebimento previsto)$/i.test(texto)) {
    if (opts.cliente) return `Recebimento — ${opts.cliente}`;
    return opts.temVenda ? 'Recebimento de venda' : null;
  }

  return texto;
}
