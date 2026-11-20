import type { PainelSocios } from '../types'

function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}

export async function exportarPainelExcel(
  painel: PainelSocios,
  opcoes?: { empresaNome?: string | null },
) {
  const { blobPlanilha, gerarPlanilhaAnalise } = await import('./excelPainel')
  const bytes = await gerarPlanilhaAnalise(painel, opcoes)
  downloadBlob(`glazia-analise-${painel.mes}.xlsx`, blobPlanilha(bytes))
}

export async function exportarPainelPdf(
  painel: PainelSocios,
  opts?: { empresaNome?: string | null },
) {
  const { gerarRelatorioPdf } = await import('./pdfReport')
  await gerarRelatorioPdf(painel, opts)
}
