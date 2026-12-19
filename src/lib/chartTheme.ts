import { useEffect, useState } from 'react'

/**
 * Tema dos gráficos (Recharts), lido dos tokens CSS — muda com o tema.
 * Regras (skill dataviz): grade hairline sólida, eixos recessivos, barras
 * ≤ 24px com ponta arredondada de 4px, uma cor por papel:
 *   receita/positivo → --chart-1 · custos → --chart-2 · negativo → --neg
 */
export type ChartTheme = {
  grid: string
  axis: string
  receita: string
  custo: string
  positivo: string
  negativo: string
  surface: string
}

function ler(nome: string, fallback: string) {
  if (typeof window === 'undefined') return fallback
  const v = getComputedStyle(document.documentElement).getPropertyValue(nome).trim()
  return v || fallback
}

function lerTema(): ChartTheme {
  return {
    grid: ler('--chart-grid', 'rgba(128,128,128,0.15)'),
    axis: ler('--chart-axis', '#8a8279'),
    receita: ler('--chart-1', '#b38a55'),
    custo: ler('--chart-2', '#76644f'),
    positivo: ler('--pos', '#34ad79'),
    negativo: ler('--neg', '#d66b58'),
    surface: ler('--surface-base', '#100e0c'),
  }
}

/**
 * O ThemeProvider grava data-theme num efeito, depois do render: observar o
 * atributo garante que os tokens lidos já são os do tema novo.
 */
export function useChartTheme(): ChartTheme {
  const [tema, setTema] = useState(lerTema)
  useEffect(() => {
    const observer = new MutationObserver(() => setTema(lerTema()))
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    })
    setTema(lerTema())
    return () => observer.disconnect()
  }, [])
  return tema
}

const brlCompacto = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  notation: 'compact',
  maximumFractionDigits: 1,
})

const brlInteiro = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  maximumFractionDigits: 0,
})

/** Rótulo de eixo: inteiro abaixo de 10 mil, compacto a partir daí. */
export function formatEixoBRL(valor: number): string {
  if (Math.abs(valor) < 10_000) return brlInteiro.format(valor)
  return brlCompacto.format(valor)
}

/** Props comuns de eixo: sem linha, sem marcação, texto recessivo. */
export function eixo(theme: ChartTheme, fontSize = 11) {
  return {
    tick: { fill: theme.axis, fontSize },
    axisLine: false,
    tickLine: false,
  } as const
}

export const BAR_MAX = 24
export const BAR_RADIUS_V: [number, number, number, number] = [4, 4, 0, 0]
export const BAR_RADIUS_H: [number, number, number, number] = [0, 4, 4, 0]
