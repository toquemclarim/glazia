import type { Borders, CellValue, PaperSize, Worksheet, Workbook } from 'exceljs'
import type {
  ContaAReceberItem,
  CustoFixoItem,
  FluxoCaixaMensal,
  PainelSocios,
} from '../types'
import { rotuloTipoCor } from './coresVenda'
import { formatCurrency, formatDate, textoSemCodigoInterno } from './format'
import { rotuloComPeriodo } from './periodo'
import { temPosicaoCaixa, valorCaixaExibido } from './caixaPosicao'

type Planilha = Worksheet
type Pasta = Workbook

type Tom =
  | 'ink'
  | 'secao'
  | 'cabeca'
  | 'papel'
  | 'card'
  | 'ok'
  | 'bad'
  | 'warn'
  | 'bronze'
  | 'muted'
  | 'total'

type Alinhar = 'left' | 'center' | 'right'
type Borda = 'grade' | 'faixa' | 'cabeca' | 'total' | 'chamada' | 'nenhuma'

interface OpcoesCelula {
  valor?: CellValue
  tom?: Tom
  negrito?: boolean
  italico?: boolean
  tamanho?: number
  alinhar?: Alinhar
  quebrar?: boolean
  formato?: string
  indent?: number
  sublinhado?: boolean
  cor?: string
  borda?: Borda
  altura?: number
}

const COR = {
  ink: 'FF16120E',
  branco: 'FFFFFFFF',
  papel: 'FFF6F2EC',
  papelForte: 'FFE8E4DC',
  card: 'FFFFFDFA',
  linha: 'FFD6CCBE',
  bronze: 'FFA07850',
  bronzeForte: 'FF7A5834',
  bronzeSuave: 'FFE8DCCC',
  ok: 'FF1F7A55',
  okSuave: 'FFDEF0E6',
  okTexto: 'FF14573C',
  bad: 'FFB04438',
  badSuave: 'FFF8E4E0',
  badTexto: 'FF8A3328',
  warn: 'FFB8860B',
  warnSuave: 'FFF8EED4',
  warnTexto: 'FF7A5A08',
  muted: 'FF62584E',
  mutedSuave: 'FFF3F0EA',
} as const

const PALETA: Record<Tom, { fill: string; font: string }> = {
  ink: { fill: COR.ink, font: COR.branco },
  secao: { fill: COR.papelForte, font: COR.ink },
  cabeca: { fill: COR.ink, font: COR.branco },
  papel: { fill: COR.papel, font: COR.ink },
  card: { fill: COR.card, font: COR.ink },
  ok: { fill: COR.okSuave, font: COR.okTexto },
  bad: { fill: COR.badSuave, font: COR.badTexto },
  warn: { fill: COR.warnSuave, font: COR.warnTexto },
  bronze: { fill: COR.bronzeSuave, font: COR.bronzeForte },
  muted: { fill: COR.mutedSuave, font: COR.muted },
  total: { fill: COR.papelForte, font: COR.ink },
}

const FMT_BRL = '"R$" #,##0.00;"R$" -#,##0.00'
const FMT_PCT = '0.0%'
const FMT_INT = '#,##0'
const FMT_DATA = 'dd/mm/yyyy'
const FONTE = 'Calibri'
const MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

const LEGENDA: Array<{ rotulo: string; tom: Tom; texto: string }> = [
  {
    rotulo: 'Lucro',
    tom: 'ok',
    texto: 'Resultado positivo, valor recebido ou custos fixos cobertos.',
  },
  {
    rotulo: 'Prejuízo',
    tom: 'bad',
    texto: 'Resultado negativo, vencido, em atraso ou fixos descobertos.',
  },
  {
    rotulo: 'Em aberto',
    tom: 'warn',
    texto: 'Pendente, previsto ou ainda não recebido.',
  },
  {
    rotulo: 'Destaque',
    tom: 'bronze',
    texto: 'Melhor produto, cliente ou linha do período.',
  },
  {
    rotulo: 'Sem movimento',
    tom: 'muted',
    texto: 'Não houve lançamento neste recorte.',
  },
]

export interface OpcoesPlanilha {
  empresaNome?: string | null
}

interface Contexto {
  empresa: string
  periodo: string
  geradoEm: string
}

interface ItemRank {
  nome: string
  detalhe?: string | null
  receita: number
  custo: number
  lucro: number
  qtdVendas: number
}

interface LinhaBloco {
  conta: string
  valor: number | null
  percentual?: number | null
  leitura: string
  negrito?: boolean
  indent?: number
  tomLinha?: Tom
  tomValor?: Tom
}

export async function gerarPlanilhaAnalise(
  painel: PainelSocios,
  opcoes: OpcoesPlanilha = {},
): Promise<Uint8Array> {
  const Excel = await carregarExcel()
  const pasta = new Excel.Workbook()
  const ctx = contexto(painel, opcoes)

  pasta.creator = 'Glazia'
  pasta.lastModifiedBy = 'Glazia'
  pasta.created = new Date()
  pasta.modified = new Date()
  pasta.company = ctx.empresa
  pasta.title = `Análise financeira · ${ctx.periodo}`
  pasta.subject = 'Análise financeira do período'
  pasta.description = 'Resumo, produtos, clientes, custos fixos e caixa.'

  montarResumo(pasta, painel, ctx)
  montarRanking(pasta, {
    nomeAba: 'Produtos',
    corAba: 'FF16120E',
    titulo: 'Produtos',
    explicacao:
      'Lucro da venda: receita menos o custo lançado nela. Custos sem venda e custo fixo ficam na DRE e não entram neste ranking.',
    colunaNome: 'Produto',
    colunaDetalhe: 'Linha',
    itens: [...painel.rentabilidade.porProduto]
      .sort((a, b) => b.lucro - a.lucro || b.receita - a.receita)
      .map((item) => ({
        nome: item.produto,
        detalhe: item.linha,
        receita: item.receita,
        custo: item.custo,
        lucro: item.lucro,
        qtdVendas: item.qtdVendas,
      })),
    vazio: 'Sem movimento de produtos neste período.',
    ctx,
  })
  montarRanking(pasta, {
    nomeAba: 'Clientes',
    corAba: 'FF3E6B56',
    titulo: 'Clientes',
    explicacao:
      'O mesmo ranking da aba Produtos, agora por cliente. Venda sem cliente vinculado não entra nesta lista.',
    colunaNome: 'Cliente',
    itens: [...(painel.rentabilidade.porCliente ?? [])]
      .sort((a, b) => b.lucro - a.lucro || b.receita - a.receita)
      .map((item) => ({
        nome: item.cliente?.trim() || 'Sem nome',
        receita: item.receita,
        custo: item.custo,
        lucro: item.lucro,
        qtdVendas: item.qtdVendas,
      })),
    vazio: 'Sem vendas com cliente neste período.',
    ctx,
  })
  montarCustos(pasta, painel, ctx)
  montarCaixa(pasta, painel, ctx)

  const bruto = await pasta.xlsx.writeBuffer()
  return paraBytes(bruto)
}

async function carregarExcel(): Promise<typeof import('exceljs')> {
  const modulo = (await import('exceljs')) as typeof import('exceljs') & {
    default?: typeof import('exceljs')
  }
  if (typeof modulo.Workbook === 'function') return modulo
  if (modulo.default && typeof modulo.default.Workbook === 'function') {
    return modulo.default
  }
  throw new Error('Não foi possível carregar o gerador de planilha')
}

function paraBytes(bruto: ArrayBuffer | Uint8Array): Uint8Array {
  if (bruto instanceof Uint8Array) {
    return new Uint8Array(bruto.buffer, bruto.byteOffset, bruto.byteLength)
  }
  return new Uint8Array(bruto)
}

export function blobPlanilha(bytes: Uint8Array): Blob {
  const copia = new Uint8Array(bytes.byteLength)
  copia.set(bytes)
  return new Blob([copia], { type: MIME })
}

function contexto(painel: PainelSocios, opcoes: OpcoesPlanilha): Contexto {
  const nome = rotuloComPeriodo(painel.mes, painel.periodo).split('·')[0].trim()
  const periodo = painel.periodo
    ? `${nome} · ${formatDate(painel.periodo.inicio)} a ${formatDate(painel.periodo.fim)}`
    : nome
  const geradoEm = new Date().toLocaleString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
  return {
    empresa: opcoes.empresaNome?.trim() || 'Sua vidraçaria',
    periodo,
    geradoEm,
  }
}

function montarResumo(pasta: Pasta, painel: PainelSocios, ctx: Contexto) {
  const sheet = pasta.addWorksheet('Resumo', {
    properties: { defaultRowHeight: 18 },
  })
  const larguras = [32, 18, 22, 36, 14, 30, 18, 40]
  preparar(sheet, {
    corAba: 'FF7A5834',
    larguras,
    congelar: 4,
    tituloImpressao: '1:4',
  })

  let linha = cabecalho(sheet, {
    titulo: 'Análise financeira',
    explicacao:
      'Comece por esta aba. Produtos e Clientes usam o mesmo ranking. Custos fixos lista o que vence no período. Caixa mostra o dinheiro e as contas a receber.',
    ctx,
    colunas: 8,
  })

  const situacao = painel.resultado.lucrativo
    ? { rotulo: 'Lucrativo', tom: 'ok' as const }
    : painel.resultado.deficitario
      ? { rotulo: 'Deficitário', tom: 'bad' as const }
      : { rotulo: 'No zero', tom: 'muted' as const }
  const caixa = situacaoCaixa(painel.fluxoCaixa)

  escrever(sheet, linha, 1, {
    valor: 'DRE',
    tom: 'secao',
    negrito: true,
    alinhar: 'center',
    borda: 'grade',
    altura: 22,
  })
  faixa(sheet, linha, 2, 4, {
    valor: situacao.rotulo,
    tom: situacao.tom,
    negrito: true,
    alinhar: 'center',
    borda: 'grade',
    altura: 22,
  })
  escrever(sheet, linha, 6, {
    valor: 'Caixa',
    tom: 'secao',
    negrito: true,
    alinhar: 'center',
    borda: 'grade',
    altura: 22,
  })
  faixa(sheet, linha, 7, 8, {
    valor: caixa.rotulo,
    tom: caixa.tom,
    negrito: true,
    alinhar: 'center',
    borda: 'grade',
    altura: 22,
  })
  linha += 1

  const leitura = textoLeitura(painel)
  faixa(sheet, linha, 1, 8, {
    valor: leitura,
    tom: 'papel',
    italico: true,
    quebrar: true,
    borda: 'chamada',
    altura: 34,
  })
  linha = pular(sheet, linha + 1)

  const dre = linhasDre(painel)
  const fluxo = linhasFluxo(painel.fluxoCaixa)
  const inicioBlocos = linha

  faixa(sheet, linha, 1, 4, {
    valor: 'Demonstrativo do resultado',
    tom: 'secao',
    negrito: true,
    tamanho: 12,
    borda: 'grade',
    altura: 22,
  })
  faixa(sheet, linha, 6, 8, {
    valor: 'Fluxo de caixa',
    tom: 'secao',
    negrito: true,
    tamanho: 12,
    borda: 'grade',
    altura: 22,
  })
  linha += 1

  escreverCabecalhos(sheet, linha, [
    { coluna: 1, titulo: 'Conta' },
    { coluna: 2, titulo: 'Valor', alinhar: 'right' },
    { coluna: 3, titulo: '% do faturamento', alinhar: 'right' },
    { coluna: 4, titulo: 'O que significa' },
    { coluna: 6, titulo: 'Conta' },
    { coluna: 7, titulo: 'Valor', alinhar: 'right' },
    { coluna: 8, titulo: 'O que significa' },
  ])
  const dreFim = escreverBloco(sheet, linha + 1, 1, true, dre)
  const fluxoFim = escreverBloco(sheet, linha + 1, 6, false, fluxo)
  linha = Math.max(dreFim, fluxoFim, inicioBlocos) + 1
  linha = pular(sheet, linha)

  faixa(sheet, linha, 1, 4, {
    valor: 'Metas do período',
    tom: 'secao',
    negrito: true,
    tamanho: 12,
    borda: 'grade',
    altura: 22,
  })
  linha += 1
  escreverCabecalhos(sheet, linha, [
    { coluna: 1, titulo: 'Referência' },
    { coluna: 2, titulo: 'Valor', alinhar: 'right' },
    { coluna: 3, titulo: 'Situação', alinhar: 'center' },
    { coluna: 4, titulo: 'O que significa' },
  ])
  linha += 1
  linha = escreverMetas(sheet, linha, painel)
  linha = pular(sheet, linha)

  faixa(sheet, linha, 1, 5, {
    valor: 'Lucro por linha',
    tom: 'secao',
    negrito: true,
    tamanho: 12,
    borda: 'grade',
    altura: 22,
  })
  linha += 1
  escreverCabecalhos(sheet, linha, [
    { coluna: 1, titulo: 'Linha' },
    { coluna: 2, titulo: 'Receita', alinhar: 'right' },
    { coluna: 3, titulo: 'Custo', alinhar: 'right' },
    { coluna: 4, titulo: 'Lucro', alinhar: 'right' },
    { coluna: 5, titulo: 'Margem', alinhar: 'right' },
  ])
  linha += 1
  linha = escreverLinhas(sheet, linha, painel)
  linha = pular(sheet, linha)

  const mix = painel.rentabilidade.mixPorSlot ?? []
  if (mix.length) {
    faixa(sheet, linha, 1, 4, {
      valor: 'Cores lançadas no período',
      tom: 'secao',
      negrito: true,
      tamanho: 12,
      borda: 'grade',
      altura: 22,
    })
    linha += 1
    faixa(sheet, linha, 1, 4, {
      valor:
        'Quantas peças usaram cada cor. O mesmo item pode aparecer em mais de uma cor, então esta lista não soma o faturamento.',
      tom: 'papel',
      italico: true,
      quebrar: true,
      borda: 'grade',
      altura: 30,
    })
    linha += 1
    escreverCabecalhos(sheet, linha, [
      { coluna: 1, titulo: 'Tipo' },
      { coluna: 2, titulo: 'Cor do material' },
      { coluna: 3, titulo: 'Itens', alinhar: 'center' },
      { coluna: 4, titulo: 'Peças', alinhar: 'center' },
    ])
    linha += 1
    mix.forEach((item, indice) => {
      const tom = indice % 2 === 0 ? 'card' : 'papel'
      escrever(sheet, linha, 1, {
        valor: rotuloTipoCor(item.slot),
        tom,
        negrito: true,
        borda: 'grade',
        altura: 20,
      })
      escrever(sheet, linha, 2, {
        valor: item.cor,
        tom,
        borda: 'grade',
      })
      escrever(sheet, linha, 3, {
        valor: item.qtdItens,
        tom,
        formato: FMT_INT,
        alinhar: 'center',
        borda: 'grade',
      })
      escrever(sheet, linha, 4, {
        valor: item.quantidade,
        tom,
        formato: FMT_INT,
        alinhar: 'center',
        borda: 'grade',
      })
      linha += 1
    })
    linha = pular(sheet, linha)
  }

  faixa(sheet, linha, 1, 8, {
    valor: 'O que olhar amanhã',
    tom: 'secao',
    negrito: true,
    tamanho: 12,
    borda: 'grade',
    altura: 22,
  })
  linha += 1
  frasesDoMes(painel).forEach((frase, indice) => {
    faixa(sheet, linha, 1, 8, {
      valor: `${indice + 1}.  ${frase}`,
      tom: 'card',
      quebrar: true,
      borda: 'chamada',
      altura: 24,
    })
    linha += 1
  })
  linha = pular(sheet, linha)
  legenda(sheet, linha, 8, 'As cores têm o mesmo significado em todas as abas.')
}

function montarRanking(
  pasta: Pasta,
  opcoes: {
    nomeAba: string
    corAba: string
    titulo: string
    explicacao: string
    colunaNome: string
    colunaDetalhe?: string
    itens: ItemRank[]
    vazio: string
    ctx: Contexto
  },
) {
  const sheet = pasta.addWorksheet(opcoes.nomeAba, {
    properties: { defaultRowHeight: 18 },
  })
  const colunas: Array<{ titulo: string; largura: number; alinhar?: Alinhar }> =
    [
      { titulo: '#', largura: 5, alinhar: 'center' },
      { titulo: opcoes.colunaNome, largura: 34 },
    ]
  if (opcoes.colunaDetalhe) {
    colunas.push({ titulo: opcoes.colunaDetalhe, largura: 18 })
  }
  colunas.push(
    { titulo: 'Receita', largura: 16, alinhar: 'right' },
    { titulo: 'Custo', largura: 16, alinhar: 'right' },
    { titulo: 'Lucro', largura: 16, alinhar: 'right' },
    { titulo: 'Margem', largura: 12, alinhar: 'right' },
    { titulo: 'Vendas', largura: 12, alinhar: 'center' },
    { titulo: 'Parte da receita', largura: 18, alinhar: 'right' },
    { titulo: 'Leitura', largura: 36 },
  )

  const linhaCabeca = 4
  preparar(sheet, {
    corAba: opcoes.corAba,
    larguras: colunas.map((coluna) => coluna.largura),
    congelar: linhaCabeca,
    tituloImpressao: `1:${linhaCabeca}`,
  })
  cabecalho(sheet, {
    titulo: opcoes.titulo,
    explicacao: opcoes.explicacao,
    ctx: opcoes.ctx,
    colunas: colunas.length,
  })
  escreverCabecalhos(
    sheet,
    linhaCabeca,
    colunas.map((coluna, indice) => ({
      coluna: indice + 1,
      titulo: coluna.titulo,
      alinhar: coluna.alinhar,
    })),
  )

  const totalReceita = opcoes.itens.reduce((soma, item) => soma + item.receita, 0)
  let linha = linhaCabeca + 1

  if (!opcoes.itens.length) {
    faixa(sheet, linha, 1, colunas.length, {
      valor: opcoes.vazio,
      tom: 'muted',
      italico: true,
      alinhar: 'left',
      borda: 'grade',
      altura: 22,
    })
    linha += 1
  } else {
    opcoes.itens.forEach((item, indice) => {
      const base: Tom = indice % 2 === 0 ? 'card' : 'papel'
      const melhor = indice === 0
      const tomNome: Tom = melhor ? 'bronze' : base
      const tomLucro = tomDoValor(item.lucro)
      const margem = percentual(item.lucro, item.receita)
      const parte = percentual(item.receita, totalReceita)
      const valores: OpcoesCelula[] = [
        {
          valor: indice + 1,
          tom: tomNome,
          negrito: melhor,
          alinhar: 'center',
          formato: FMT_INT,
        },
        { valor: item.nome, tom: tomNome, negrito: true },
      ]
      if (opcoes.colunaDetalhe) {
        valores.push({
          valor: item.detalhe?.trim() || 'Sem linha',
          tom: tomNome,
        })
      }
      valores.push(
        {
          valor: item.receita,
          tom: base,
          formato: FMT_BRL,
          alinhar: 'right',
        },
        {
          valor: item.custo,
          tom: base,
          formato: FMT_BRL,
          alinhar: 'right',
        },
        {
          valor: item.lucro,
          tom: tomLucro,
          formato: FMT_BRL,
          alinhar: 'right',
          negrito: true,
        },
        margem == null
          ? { valor: '—', tom: 'muted', italico: true, alinhar: 'center' }
          : {
              valor: margem,
              tom: tomLucro,
              formato: FMT_PCT,
              alinhar: 'right',
            },
        {
          valor: item.qtdVendas,
          tom: base,
          formato: FMT_INT,
          alinhar: 'center',
        },
        parte == null
          ? { valor: '—', tom: 'muted', italico: true, alinhar: 'center' }
          : {
              valor: parte,
              tom: base,
              formato: FMT_PCT,
              alinhar: 'right',
            },
        { valor: leituraRank(indice, opcoes.itens.length, item.lucro), tom: base },
      )
      valores.forEach((celula, coluna) => {
        escrever(sheet, linha, coluna + 1, {
          ...celula,
          borda: 'grade',
          altura: 20,
        })
      })
      linha += 1
    })

    sheet.autoFilter = `A${linhaCabeca}:${letra(colunas.length)}${linha - 1}`

    const totalCusto = opcoes.itens.reduce((soma, item) => soma + item.custo, 0)
    const totalLucro = opcoes.itens.reduce((soma, item) => soma + item.lucro, 0)
    const totalVendas = opcoes.itens.reduce(
      (soma, item) => soma + item.qtdVendas,
      0,
    )
    const margemTotal = percentual(totalLucro, totalReceita)
    const totais: OpcoesCelula[] = [
      { valor: '', tom: 'total' },
      { valor: 'Total do período', tom: 'total', negrito: true },
    ]
    if (opcoes.colunaDetalhe) totais.push({ valor: '', tom: 'total' })
    totais.push(
      {
        valor: totalReceita,
        tom: 'total',
        formato: FMT_BRL,
        alinhar: 'right',
        negrito: true,
      },
      {
        valor: totalCusto,
        tom: 'total',
        formato: FMT_BRL,
        alinhar: 'right',
        negrito: true,
      },
      {
        valor: totalLucro,
        tom: 'total',
        formato: FMT_BRL,
        alinhar: 'right',
        negrito: true,
        cor: PALETA[tomDoValor(totalLucro)].font,
      },
      margemTotal == null
        ? { valor: '—', tom: 'total', alinhar: 'center' }
        : {
            valor: margemTotal,
            tom: 'total',
            formato: FMT_PCT,
            alinhar: 'right',
            negrito: true,
            cor: PALETA[tomDoValor(totalLucro)].font,
          },
      {
        valor: totalVendas,
        tom: 'total',
        formato: FMT_INT,
        alinhar: 'center',
        negrito: true,
      },
      {
        valor: totalReceita === 0 ? '—' : 1,
        tom: 'total',
        formato: totalReceita === 0 ? undefined : FMT_PCT,
        alinhar: 'right',
        negrito: true,
      },
      {
        valor: 'Soma do período inteiro. Filtrar a lista não altera esta linha.',
        tom: 'total',
        italico: true,
      },
    )
    totais.forEach((celula, coluna) => {
      escrever(sheet, linha, coluna + 1, {
        ...celula,
        borda: 'total',
        altura: 22,
      })
    })
    linha += 1
  }

  linha = pular(sheet, linha)
  legenda(
    sheet,
    linha,
    colunas.length,
    'Filtrar não recalcula o total: ele soma o período inteiro.',
  )
}

function montarCustos(pasta: Pasta, painel: PainelSocios, ctx: Contexto) {
  const sheet = pasta.addWorksheet('Custos fixos', {
    properties: { defaultRowHeight: 18 },
  })
  const colunas = [
    { titulo: 'Descrição', largura: 30 },
    { titulo: 'Categoria', largura: 22 },
    { titulo: 'Subcategoria', largura: 28 },
    { titulo: 'Vencimento', largura: 16, alinhar: 'center' as const },
    { titulo: 'Previsto', largura: 16, alinhar: 'right' as const },
    { titulo: 'Realizado', largura: 16, alinhar: 'right' as const },
    { titulo: 'Status', largura: 16, alinhar: 'center' as const },
    { titulo: 'Leitura', largura: 42 },
  ]
  const linhaCabeca = 4
  const totalDre =
    painel.custosFixos.totalMensalVigente ?? painel.resultado.custosFixos
  preparar(sheet, {
    corAba: 'FF8A5A2B',
    larguras: colunas.map((coluna) => coluna.largura),
    congelar: linhaCabeca,
    tituloImpressao: `1:${linhaCabeca}`,
  })
  cabecalho(sheet, {
    titulo: 'Custos fixos',
    explicacao: `O demonstrativo usa ${formatCurrency(totalDre)} de custos fixos vigentes no período. A lista abaixo mostra as parcelas que vencem nele.`,
    ctx,
    colunas: colunas.length,
  })
  escreverCabecalhos(
    sheet,
    linhaCabeca,
    colunas.map((coluna, indice) => ({
      coluna: indice + 1,
      titulo: coluna.titulo,
      alinhar: coluna.alinhar,
    })),
  )

  const itens = [...painel.custosFixos.itens].sort((a, b) =>
    a.dataVencimento.localeCompare(b.dataVencimento),
  )
  let linha = linhaCabeca + 1
  if (!itens.length) {
    faixa(sheet, linha, 1, colunas.length, {
      valor: 'Nenhuma parcela vence neste período.',
      tom: 'muted',
      italico: true,
      borda: 'grade',
      altura: 22,
    })
    linha += 1
  } else {
    itens.forEach((item, indice) => {
      linha = escreverCusto(sheet, linha, item, indice % 2 === 0 ? 'card' : 'papel')
    })
    sheet.autoFilter = `A${linhaCabeca}:${letra(colunas.length)}${linha - 1}`
    const previsto = itens.reduce((soma, item) => soma + item.valorPrevisto, 0)
    const pagos = itens
      .map((item) => item.valorRealizado)
      .filter((valor): valor is number => valor != null)
    const realizado = pagos.length
      ? pagos.reduce((soma, valor) => soma + valor, 0)
      : null
    const totais: OpcoesCelula[] = [
      { valor: 'Total das parcelas', tom: 'total', negrito: true },
      { valor: '', tom: 'total' },
      { valor: '', tom: 'total' },
      { valor: '', tom: 'total' },
      {
        valor: previsto,
        tom: 'total',
        formato: FMT_BRL,
        alinhar: 'right',
        negrito: true,
      },
      realizado == null
        ? { valor: '—', tom: 'total', alinhar: 'center', italico: true }
        : {
            valor: realizado,
            tom: 'total',
            formato: FMT_BRL,
            alinhar: 'right',
            negrito: true,
          },
      { valor: '', tom: 'total' },
      {
        valor: 'Soma das parcelas desta lista. O traço significa que ainda não foi pago.',
        tom: 'total',
        italico: true,
      },
    ]
    totais.forEach((celula, coluna) => {
      escrever(sheet, linha, coluna + 1, {
        ...celula,
        borda: 'total',
        altura: 22,
      })
    })
    linha += 1
  }

  linha = pular(sheet, linha)
  legenda(
    sheet,
    linha,
    colunas.length,
    'O traço na coluna Realizado significa que o pagamento ainda não foi lançado.',
  )
}

function montarCaixa(pasta: Pasta, painel: PainelSocios, ctx: Contexto) {
  const sheet = pasta.addWorksheet('Caixa', {
    properties: { defaultRowHeight: 18 },
  })
  const larguras = [28, 18, 36, 16, 16, 16, 16, 36]
  preparar(sheet, {
    corAba: 'FF4A5560',
    larguras,
    congelar: 3,
    tituloImpressao: '1:3',
  })
  let linha = cabecalho(sheet, {
    titulo: 'Caixa',
    explicacao:
      'DRE é o que foi vendido. Caixa é o dinheiro que entrou e saiu — pode ser de vendas de outros meses. Receber uma conta não muda o lucro.',
    ctx,
    colunas: 8,
  })

  faixa(sheet, linha, 1, 3, {
    valor: 'Resumo do fluxo',
    tom: 'secao',
    negrito: true,
    tamanho: 12,
    borda: 'grade',
    altura: 22,
  })
  linha += 1
  escreverCabecalhos(sheet, linha, [
    { coluna: 1, titulo: 'Conta' },
    { coluna: 2, titulo: 'Valor', alinhar: 'right' },
    { coluna: 3, titulo: 'O que significa' },
  ])
  linha = escreverBloco(sheet, linha + 1, 1, false, linhasFluxo(painel.fluxoCaixa))
  linha = pular(sheet, linha)

  const receber = painel.contasAReceber
  faixa(sheet, linha, 1, 3, {
    valor: 'Contas a receber',
    tom: 'secao',
    negrito: true,
    tamanho: 12,
    borda: 'grade',
    altura: 22,
  })
  linha += 1
  const previsto = receber?.totalPrevisto ?? 0
  const recebido = receber?.totalRecebido ?? 0
  const aberto = receber?.totalEmAberto ?? 0
  const resumoReceber: LinhaBloco[] = [
    {
      conta: 'Previsto no período',
      valor: previsto,
      leitura: 'O que deveria entrar, pelas contas deste período',
    },
    {
      conta: 'Já recebido',
      valor: recebido,
      leitura: 'O que o cliente já pagou',
      tomValor: 'ok',
    },
    {
      conta: 'Em aberto',
      valor: aberto,
      leitura: aberto > 0 ? 'Ainda falta receber' : 'Nada pendente neste período',
      negrito: true,
      tomLinha: aberto > 0 ? 'warn' : 'ok',
    },
  ]
  linha = escreverBloco(sheet, linha, 1, false, resumoReceber)
  linha = pular(sheet, linha)

  const colunas = [
    { titulo: 'Vencimento', alinhar: 'center' as const },
    { titulo: 'Cliente' },
    { titulo: 'Descrição' },
    { titulo: 'Previsto', alinhar: 'right' as const },
    { titulo: 'Recebido', alinhar: 'right' as const },
    { titulo: 'Status', alinhar: 'center' as const },
    { titulo: 'Pago em', alinhar: 'center' as const },
    { titulo: 'Leitura' },
  ]
  const linhaCabeca = linha
  escreverCabecalhos(
    sheet,
    linha,
    colunas.map((coluna, indice) => ({
      coluna: indice + 1,
      titulo: coluna.titulo,
      alinhar: coluna.alinhar,
    })),
  )
  linha += 1

  const itens = [...(receber?.itens ?? [])].sort((a, b) =>
    a.dataVencimento.localeCompare(b.dataVencimento),
  )
  if (!itens.length) {
    faixa(sheet, linha, 1, colunas.length, {
      valor: 'Nenhuma conta a receber neste período.',
      tom: 'muted',
      italico: true,
      borda: 'grade',
      altura: 22,
    })
    linha += 1
  } else {
    itens.forEach((item, indice) => {
      linha = escreverRecebimento(
        sheet,
        linha,
        item,
        indice % 2 === 0 ? 'card' : 'papel',
      )
    })
    sheet.autoFilter = `A${linhaCabeca}:${letra(colunas.length)}${linha - 1}`
    const totais: OpcoesCelula[] = [
      { valor: 'Total do período', tom: 'total', negrito: true },
      { valor: '', tom: 'total' },
      { valor: '', tom: 'total' },
      {
        valor: previsto,
        tom: 'total',
        formato: FMT_BRL,
        alinhar: 'right',
        negrito: true,
      },
      {
        valor: recebido,
        tom: 'total',
        formato: FMT_BRL,
        alinhar: 'right',
        negrito: true,
        cor: PALETA.ok.font,
      },
      {
        valor: aberto > 0 ? 'Em aberto' : 'Nada pendente',
        tom: aberto > 0 ? 'warn' : 'ok',
        negrito: true,
        alinhar: 'center',
      },
      { valor: '', tom: 'total' },
      {
        valor: `Em aberto: ${formatCurrency(aberto)}. Este total é o do painel e não muda ao filtrar.`,
        tom: 'total',
        italico: true,
      },
    ]
    totais.forEach((celula, coluna) => {
      escrever(sheet, linha, coluna + 1, {
        ...celula,
        borda: 'total',
        altura: 22,
      })
    })
    linha += 1
  }

  linha = pular(sheet, linha)
  legenda(
    sheet,
    linha,
    colunas.length,
    'Recebido entra no caixa. O lucro da DRE permanece o mesmo.',
  )
}

function cabecalho(
  sheet: Planilha,
  opcoes: {
    titulo: string
    explicacao: string
    ctx: Contexto
    colunas: number
  },
): number {
  faixa(sheet, 1, 1, opcoes.colunas, {
    valor: opcoes.titulo,
    tom: 'ink',
    negrito: true,
    tamanho: 20,
    borda: 'faixa',
    altura: 34,
  })
  faixa(sheet, 2, 1, opcoes.colunas, {
    valor: `${opcoes.ctx.empresa}   ·   ${opcoes.ctx.periodo}   ·   Gerado em ${opcoes.ctx.geradoEm}`,
    tom: 'secao',
    tamanho: 11,
    borda: 'grade',
    altura: 20,
  })
  faixa(sheet, 3, 1, opcoes.colunas, {
    valor: opcoes.explicacao,
    tom: 'papel',
    italico: true,
    quebrar: true,
    borda: 'grade',
    altura: 32,
  })
  return 4
}

function escreverCabecalhos(
  sheet: Planilha,
  linha: number,
  colunas: Array<{ coluna: number; titulo: string; alinhar?: Alinhar }>,
) {
  colunas.forEach((coluna) => {
    escrever(sheet, linha, coluna.coluna, {
      valor: coluna.titulo,
      tom: 'cabeca',
      negrito: true,
      tamanho: 10,
      alinhar: coluna.alinhar ?? 'left',
      borda: 'cabeca',
      altura: 22,
    })
  })
}

function escreverBloco(
  sheet: Planilha,
  linhaInicial: number,
  coluna: number,
  comPercentual: boolean,
  linhas: LinhaBloco[],
): number {
  let linha = linhaInicial
  linhas.forEach((item) => {
    const tomBase = item.tomLinha ?? 'card'
    const tomNumero =
      item.tomLinha ??
      item.tomValor ??
      (item.valor == null ? 'muted' : 'card')
    escrever(sheet, linha, coluna, {
      valor: item.conta,
      tom: tomBase,
      negrito: item.negrito,
      indent: item.indent,
      borda: 'grade',
      altura: item.leitura.length > 52 ? 30 : 20,
      quebrar: true,
    })
    escreverValor(sheet, linha, coluna + 1, item.valor, {
      tom: tomNumero,
      negrito: item.negrito,
      borda: 'grade',
    })
    let leituraColuna = coluna + 2
    if (comPercentual) {
      escreverPercentual(sheet, linha, coluna + 2, item.percentual ?? null, {
        tom: item.tomLinha ?? (item.percentual == null ? 'muted' : tomNumero),
        negrito: item.negrito,
        borda: 'grade',
      })
      leituraColuna = coluna + 3
    }
    escrever(sheet, linha, leituraColuna, {
      valor: item.leitura,
      tom: tomBase,
      italico: true,
      quebrar: true,
      borda: 'grade',
    })
    linha += 1
  })
  return linha
}

function escreverMetas(sheet: Planilha, linha: number, painel: PainelSocios): number {
  const projecao = painel.projecao
  const visao = painel.visaoMes
  const cobre = projecao.cobreCustosFixos
  const linhas: Array<{
    conta: string
    valor: number | null
    situacao?: { rotulo: string; tom: Tom }
    leitura: string
    tomValor?: Tom
  }> = [
    {
      conta: 'Ponto de equilíbrio',
      valor: visao?.pontoEquilibrio ?? null,
      leitura: 'Faturamento mínimo para zerar o período exibido',
    },
    {
      conta: 'Meta confortável',
      valor: visao?.metaFaturamento ?? null,
      leitura:
        visao?.regraMeta || 'Custo fixo do período mais 20% de lucro desejado',
    },
    {
      conta: 'Cobre os custos fixos?',
      valor: null,
      situacao: {
        rotulo: cobre ? 'Sim' : 'Não',
        tom: cobre ? 'ok' : 'bad',
      },
      leitura: cobre
        ? 'As entradas previstas cobrem os fixos'
        : 'As entradas previstas ainda não cobrem os fixos',
    },
    {
      conta: 'Sobra ou falta',
      valor: projecao.sobraOuFalta,
      tomValor: tomDoValor(projecao.sobraOuFalta),
      leitura:
        projecao.sobraOuFalta >= 0
          ? 'Sobra depois dos custos fixos previstos'
          : 'Falta para cobrir os custos fixos previstos',
    },
    {
      conta: 'Entradas previstas',
      valor: projecao.entradasPrevistas,
      leitura: 'Próximo ciclo, pelo que já está lançado',
    },
    {
      conta: 'Custos fixos previstos',
      valor: projecao.custosFixosPrevistos,
      leitura: 'O que a operação precisa cobrir no próximo ciclo',
    },
  ]

  linhas.forEach((item) => {
    const alto = item.leitura.length > 48
    escrever(sheet, linha, 1, {
      valor: item.conta,
      tom: 'card',
      negrito: true,
      borda: 'grade',
      altura: alto ? 30 : 20,
    })
    if (item.situacao && item.valor == null) {
      escrever(sheet, linha, 2, {
        valor: '—',
        tom: 'muted',
        italico: true,
        alinhar: 'center',
        borda: 'grade',
      })
    } else {
      escreverValor(sheet, linha, 2, item.valor, {
        tom: item.tomValor ?? 'card',
        negrito: true,
        borda: 'grade',
      })
    }
    escrever(sheet, linha, 3, {
      valor: item.situacao?.rotulo ?? '',
      tom: item.situacao?.tom ?? 'card',
      negrito: Boolean(item.situacao),
      alinhar: 'center',
      borda: 'grade',
    })
    escrever(sheet, linha, 4, {
      valor: item.leitura,
      tom: 'card',
      italico: true,
      quebrar: true,
      borda: 'grade',
    })
    linha += 1
  })
  return linha
}

function escreverLinhas(sheet: Planilha, linha: number, painel: PainelSocios): number {
  const linhas = [...(painel.rentabilidade.porLinha ?? [])].sort(
    (a, b) => b.lucro - a.lucro || b.receita - a.receita,
  )
  if (!linhas.length) {
    faixa(sheet, linha, 1, 5, {
      valor: 'Sem linhas com movimento neste período.',
      tom: 'muted',
      italico: true,
      borda: 'grade',
      altura: 22,
    })
    return linha + 1
  }
  linhas.forEach((item, indice) => {
    const base: Tom = indice % 2 === 0 ? 'card' : 'papel'
    const tomNome: Tom = indice === 0 ? 'bronze' : base
    const tomLucro = tomDoValor(item.lucro)
    escrever(sheet, linha, 1, {
      valor: item.linha?.trim() || 'Sem linha',
      tom: tomNome,
      negrito: true,
      borda: 'grade',
      altura: 20,
    })
    escrever(sheet, linha, 2, {
      valor: item.receita,
      tom: base,
      formato: FMT_BRL,
      alinhar: 'right',
      borda: 'grade',
    })
    escrever(sheet, linha, 3, {
      valor: item.custo,
      tom: base,
      formato: FMT_BRL,
      alinhar: 'right',
      borda: 'grade',
    })
    escrever(sheet, linha, 4, {
      valor: item.lucro,
      tom: tomLucro,
      formato: FMT_BRL,
      alinhar: 'right',
      negrito: true,
      borda: 'grade',
    })
    escreverPercentual(sheet, linha, 5, percentual(item.lucro, item.receita), {
      tom: tomLucro,
      borda: 'grade',
    })
    linha += 1
  })
  return linha
}

function escreverCusto(
  sheet: Planilha,
  linha: number,
  item: CustoFixoItem,
  base: Tom,
): number {
  const status = lerStatus(item.status)
  // O nome do cadastro distingue parcelas iguais de custos diferentes.
  escrever(sheet, linha, 1, {
    valor: item.descricao?.trim() || '—',
    tom: base,
    negrito: true,
    borda: 'grade',
    altura: 20,
  })
  escrever(sheet, linha, 2, {
    valor: item.categoria?.trim() || 'Sem categoria',
    tom: base,
    borda: 'grade',
  })
  escrever(sheet, linha, 3, {
    valor: item.subcategoria?.trim() || '—',
    tom: base,
    borda: 'grade',
  })
  escreverData(sheet, linha, 4, item.dataVencimento, { tom: base, borda: 'grade' })
  escrever(sheet, linha, 5, {
    valor: item.valorPrevisto,
    tom: base,
    formato: FMT_BRL,
    alinhar: 'right',
    borda: 'grade',
  })
  escreverValor(sheet, linha, 6, item.valorRealizado, {
    tom: item.valorRealizado == null ? 'muted' : 'ok',
    borda: 'grade',
  })
  escrever(sheet, linha, 7, {
    valor: status.rotulo,
    tom: status.tom,
    negrito: true,
    alinhar: 'center',
    borda: 'grade',
  })
  escrever(sheet, linha, 8, {
    valor: status.leitura,
    tom: base,
    borda: 'grade',
  })
  return linha + 1
}

function escreverRecebimento(
  sheet: Planilha,
  linha: number,
  item: ContaAReceberItem,
  base: Tom,
): number {
  const status = lerRecebimento(item)
  const descricao = textoSemCodigoInterno(item.descricao) || '—'
  escreverData(sheet, linha, 1, item.dataVencimento, { tom: base, borda: 'grade' })
  escrever(sheet, linha, 2, {
    valor: item.cliente?.trim() || 'Sem cliente',
    tom: base,
    negrito: true,
    borda: 'grade',
    altura: 20,
  })
  escrever(sheet, linha, 3, {
    valor: descricao,
    tom: base,
    quebrar: true,
    borda: 'grade',
  })
  escrever(sheet, linha, 4, {
    valor: item.valorPrevisto,
    tom: base,
    formato: FMT_BRL,
    alinhar: 'right',
    borda: 'grade',
  })
  const recebidoValor = item.recebido
    ? (item.valorRealizado ?? item.valorPrevisto)
    : null
  escreverValor(sheet, linha, 5, recebidoValor, {
    tom: item.recebido ? 'ok' : 'muted',
    borda: 'grade',
  })
  escrever(sheet, linha, 6, {
    valor: status.rotulo,
    tom: status.tom,
    negrito: true,
    alinhar: 'center',
    borda: 'grade',
  })
  escreverData(sheet, linha, 7, item.dataPagamento, {
    tom: item.dataPagamento ? base : 'muted',
    borda: 'grade',
  })
  escrever(sheet, linha, 8, {
    valor: status.leitura,
    tom: base,
    borda: 'grade',
  })
  return linha + 1
}

function legenda(sheet: Planilha, linha: number, colunas: number, nota: string) {
  faixa(sheet, linha, 1, colunas, {
    valor: 'Como ler as cores',
    tom: 'secao',
    negrito: true,
    tamanho: 12,
    borda: 'grade',
    altura: 22,
  })
  linha += 1
  faixa(sheet, linha, 1, colunas, {
    valor:
      'A cor da aba só ajuda a encontrar a folha. Dentro da planilha, cada cor abaixo significa uma coisa só.',
    tom: 'papel',
    italico: true,
    quebrar: true,
    borda: 'grade',
    altura: 22,
  })
  linha += 1
  LEGENDA.forEach((item) => {
    escrever(sheet, linha, 1, {
      valor: item.rotulo,
      tom: item.tom,
      negrito: true,
      alinhar: 'center',
      borda: 'grade',
      altura: 20,
    })
    faixa(sheet, linha, 2, colunas, {
      valor: item.texto,
      tom: 'card',
      borda: 'grade',
      altura: 20,
    })
    linha += 1
  })
  faixa(sheet, linha, 1, colunas, {
    valor: nota,
    tom: 'papel',
    italico: true,
    quebrar: true,
    borda: 'grade',
    altura: 22,
  })
}

function linhasDre(painel: PainelSocios): LinhaBloco[] {
  const resultado = painel.resultado
  const fat = resultado.faturamento
  const linhas: LinhaBloco[] = [
    {
      conta: 'Faturamento',
      valor: resultado.faturamento,
      percentual: fat !== 0 ? 1 : null,
      leitura: 'Vendas do período, pela data da venda',
      negrito: true,
    },
    {
      conta: '(−) Custos variáveis',
      valor: resultado.custosVariaveis,
      percentual: percentual(resultado.custosVariaveis, fat),
      leitura: 'Custos das vendas e custos sem venda',
    },
  ]
  const venda = resultado.custosVariaveisVenda
  const estoque = resultado.custosVariaveisEstoque
  if ((venda ?? 0) !== 0 || (estoque ?? 0) !== 0) {
    if (venda != null) {
      linhas.push({
        conta: 'Ligados a vendas',
        valor: venda,
        percentual: percentual(venda, fat),
        leitura: 'Parte dos variáveis ligada a uma venda',
        indent: 1,
      })
    }
    if (estoque != null) {
      linhas.push({
        conta: 'Sem venda (despesas e perdas)',
        valor: estoque,
        percentual: percentual(estoque, fat),
        leitura: 'Compras e custos sem venda atrelada',
        indent: 1,
      })
    }
  }
  linhas.push(
    {
      conta: '(=) Margem de contribuição',
      valor: resultado.margemContribuicao,
      percentual: percentual(resultado.margemContribuicao, fat),
      leitura: 'Faturamento − custos variáveis',
      negrito: true,
      tomLinha: tomDoValor(resultado.margemContribuicao),
    },
    {
      conta: '(−) Custos fixos',
      valor: resultado.custosFixos,
      percentual: percentual(resultado.custosFixos, fat),
      leitura: 'O que pesa todo mês, mesmo sem vender',
    },
    {
      conta: '(=) Lucro operacional',
      valor: resultado.lucroOperacional,
      percentual: percentual(resultado.lucroOperacional, fat),
      leitura: 'Margem de contribuição − custos fixos',
      negrito: true,
      tomLinha: tomDoValor(resultado.lucroOperacional),
    },
  )
  return linhas
}

function linhasFluxo(fluxo: FluxoCaixaMensal | undefined): LinhaBloco[] {
  if (!fluxo) {
    return [
      {
        conta: 'Sem dados de caixa',
        valor: null,
        leitura: 'Ainda não há fluxo lançado neste período',
        tomLinha: 'muted',
      },
    ]
  }
  return [
    ...(temPosicaoCaixa(fluxo)
      ? [
          {
            conta: 'Saldo no início do mês',
            valor: fluxo.saldoInicioMes ?? 0,
            leitura: 'Ponto de partida mais o movimento dos meses anteriores visíveis',
          },
        ]
      : []),
    {
      conta: 'Entradas previstas',
      valor: fluxo.entradasPrevistas,
      leitura: 'O que deveria entrar no caixa neste período',
    },
    {
      conta: 'Entradas recebidas',
      valor: fluxo.entradasRecebidas,
      leitura: 'O que o cliente já pagou',
      tomValor: 'ok',
    },
    {
      conta: 'Saídas previstas',
      valor: fluxo.saidasPrevistas,
      leitura: 'Contas que vencem no período',
    },
    {
      conta: 'Saídas pagas',
      valor: fluxo.saidasPagas,
      leitura: 'O que já saiu do caixa',
    },
    {
      conta: 'Saldo previsto',
      valor: fluxo.saldoPrevisto,
      leitura: 'Entradas previstas − saídas previstas',
      tomValor: tomDoValor(fluxo.saldoPrevisto),
    },
    {
      conta: temPosicaoCaixa(fluxo) ? 'Posição de caixa' : 'Saldo realizado',
      valor: temPosicaoCaixa(fluxo)
        ? valorCaixaExibido(fluxo)
        : fluxo.saldoRealizado,
      leitura: temPosicaoCaixa(fluxo)
        ? 'Saldo inicial mais entradas recebidas menos saídas pagas desde o início da análise'
        : 'Dinheiro que de fato sobrou ou faltou',
      negrito: true,
      tomLinha: tomDoValor(
        temPosicaoCaixa(fluxo) ? valorCaixaExibido(fluxo) : fluxo.saldoRealizado,
      ),
    },
  ]
}

function textoLeitura(painel: PainelSocios): string {
  const partes: string[] = []
  if (painel.visaoMes?.ehProjecao) {
    partes.push(
      'Este recorte ainda é projeção: os números fecham com o que já foi lançado.',
    )
  }
  partes.push(
    painel.visaoMes?.leitura ||
      'DRE é o que foi vendido no período. Caixa é o dinheiro que entrou e saiu — pode ser de vendas de outros meses.',
  )
  return partes.join(' ')
}

function frasesDoMes(painel: PainelSocios): string[] {
  const linhas = [...(painel.rentabilidade.porLinha ?? [])].sort(
    (a, b) => b.lucro - a.lucro,
  )
  const top = linhas[0]
  const pior = painel.rentabilidade.menosRentavel
  const aberto = painel.contasAReceber?.totalEmAberto ?? 0
  const linha = !top
    ? 'Ainda sem linhas com movimento neste período.'
    : top.lucro > 0
      ? `Linha que mais lucrou: ${top.linha} (${formatCurrency(top.lucro)}). Priorize esse mix.`
      : `Nenhuma linha lucrou. A menos ruim foi ${top.linha}, com prejuízo de ${formatCurrency(Math.abs(top.lucro))}.`
  const produto = !pior
    ? 'Sem alerta de produto fraco neste recorte.'
    : pior.lucro < 0
      ? `Atenção: ${pior.produto} fechou no prejuízo de ${formatCurrency(Math.abs(pior.lucro))}. Revise preço ou desperdício.`
      : 'Nenhum produto fechou no prejuízo neste recorte.'
  const contas =
    aberto > 0
      ? `Contas a receber em aberto: ${formatCurrency(aberto)}. Vale cobrar quem está perto do vencimento.`
      : 'Nenhuma conta a receber em aberto neste período.'
  return [linha, produto, contas]
}

function situacaoCaixa(fluxo: FluxoCaixaMensal | undefined): {
  rotulo: string
  tom: Tom
} {
  if (!fluxo) return { rotulo: 'Sem lançamento', tom: 'muted' }
  if (temPosicaoCaixa(fluxo)) {
    return valorCaixaExibido(fluxo) >= 0
      ? { rotulo: 'No azul', tom: 'ok' }
      : { rotulo: 'Apertado', tom: 'bad' }
  }
  if (fluxo.caixaPositivoRealizado) return { rotulo: 'No azul', tom: 'ok' }
  if (fluxo.caixaPositivoPrevisto) return { rotulo: 'Previsto no azul', tom: 'warn' }
  return { rotulo: 'Apertado', tom: 'bad' }
}

function lerStatus(status: string): { rotulo: string; tom: Tom; leitura: string } {
  const chave = status.trim().toUpperCase()
  if (['PAGO', 'REALIZADO', 'RECEBIDO', 'QUITADO'].includes(chave)) {
    return { rotulo: 'Pago', tom: 'ok', leitura: 'Já saiu do caixa' }
  }
  if (['VENCIDO', 'ATRASADO'].includes(chave)) {
    return {
      rotulo: 'Vencido',
      tom: 'bad',
      leitura: 'Passou do vencimento e ainda não foi pago',
    }
  }
  if (['CANCELADO', 'CANCELADA'].includes(chave)) {
    return { rotulo: 'Cancelado', tom: 'muted', leitura: 'Não entra no fechamento' }
  }
  if (['PREVISTO', 'PENDENTE', 'ABERTO', 'EM ABERTO', ''].includes(chave)) {
    return { rotulo: 'Em aberto', tom: 'warn', leitura: 'Ainda não foi pago' }
  }
  return { rotulo: status || '—', tom: 'muted', leitura: status || 'Sem status' }
}

function lerRecebimento(item: ContaAReceberItem): {
  rotulo: string
  tom: Tom
  leitura: string
} {
  if (item.recebido) {
    return {
      rotulo: 'Recebido',
      tom: 'ok',
      leitura: 'Entrou no caixa. A DRE não muda.',
    }
  }
  if (emAtraso(item.dataVencimento)) {
    return {
      rotulo: 'Em atraso',
      tom: 'bad',
      leitura: 'Venceu e ainda não entrou',
    }
  }
  return {
    rotulo: 'Em aberto',
    tom: 'warn',
    leitura: 'Ainda não entrou no caixa',
  }
}

function emAtraso(iso: string): boolean {
  const hoje = new Date()
  const hojeIso = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`
  return iso.slice(0, 10) < hojeIso
}

function leituraRank(indice: number, total: number, lucro: number): string {
  const partes: string[] = []
  if (total === 1) partes.push('Único no período')
  else if (indice === 0) partes.push('Melhor do período')
  if (lucro > 0) partes.push('Lucro')
  else if (lucro < 0) partes.push('Prejuízo')
  else partes.push('No zero')
  return partes.join(' · ')
}

function tomDoValor(valor: number): Tom {
  if (valor > 0) return 'ok'
  if (valor < 0) return 'bad'
  return 'muted'
}

function percentual(parte: number, total: number): number | null {
  if (!Number.isFinite(parte) || !Number.isFinite(total) || total === 0) return null
  return parte / total
}

function preparar(
  sheet: Planilha,
  opcoes: {
    corAba: string
    larguras: number[]
    congelar?: number
    tituloImpressao?: string
  },
) {
  sheet.properties.tabColor = { argb: opcoes.corAba }
  sheet.properties.defaultRowHeight = 18
  opcoes.larguras.forEach((largura, indice) => {
    sheet.getColumn(indice + 1).width = largura
  })
  sheet.pageSetup = {
    paperSize: 9 as PaperSize,
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 12,
    horizontalCentered: true,
    showGridLines: false,
    margins: {
      left: 0.45,
      right: 0.45,
      top: 0.55,
      bottom: 0.55,
      header: 0.25,
      footer: 0.25,
    },
  }
  if (opcoes.tituloImpressao) {
    sheet.pageSetup.printTitlesRow = opcoes.tituloImpressao
  }
  sheet.headerFooter = {
    oddFooter: '&8&LGlazia  ·  Análise financeira&C&P de &N',
    evenFooter: '&8&LGlazia  ·  Análise financeira&C&P de &N',
  }
  const congelar = opcoes.congelar ?? 0
  sheet.views = [
    congelar > 0
      ? {
          state: 'frozen',
          ySplit: congelar,
          xSplit: 0,
          topLeftCell: `A${congelar + 1}`,
          showGridLines: false,
          zoomScale: 110,
          activeCell: 'A1',
        }
      : {
          state: 'normal',
          showGridLines: false,
          zoomScale: 110,
          activeCell: 'A1',
        },
  ]
}

function faixa(
  sheet: Planilha,
  linha: number,
  inicio: number,
  fim: number,
  opcoes: OpcoesCelula,
) {
  for (let coluna = inicio; coluna <= fim; coluna += 1) {
    escrever(sheet, linha, coluna, {
      ...opcoes,
      valor: coluna === inicio ? opcoes.valor : '',
    })
  }
  if (fim > inicio) sheet.mergeCells(linha, inicio, linha, fim)
}

function escrever(sheet: Planilha, linha: number, coluna: number, opcoes: OpcoesCelula) {
  const celula = sheet.getCell(linha, coluna)
  const tom = PALETA[opcoes.tom ?? 'card']
  if (opcoes.valor !== undefined) celula.value = opcoes.valor
  celula.font = {
    name: FONTE,
    size: opcoes.tamanho ?? 11,
    bold: opcoes.negrito ?? false,
    italic: opcoes.italico ?? false,
    underline: opcoes.sublinhado ?? false,
    color: { argb: opcoes.cor ?? tom.font },
  }
  celula.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: tom.fill },
  }
  celula.alignment = {
    vertical: 'middle',
    horizontal: opcoes.alinhar ?? 'left',
    wrapText: opcoes.quebrar ?? false,
    indent: opcoes.indent ?? 0,
  }
  if (
    opcoes.formato &&
    (typeof opcoes.valor === 'number' || opcoes.valor instanceof Date)
  ) {
    celula.numFmt = opcoes.formato
  }
  const borda = bordaDe(opcoes.borda)
  if (borda) celula.border = borda
  if (opcoes.altura) {
    const row = sheet.getRow(linha)
    if ((row.height ?? 0) < opcoes.altura) row.height = opcoes.altura
  }
  return celula
}

function escreverValor(
  sheet: Planilha,
  linha: number,
  coluna: number,
  valor: number | null,
  opcoes: OpcoesCelula,
) {
  if (valor == null || !Number.isFinite(valor)) {
    escrever(sheet, linha, coluna, {
      ...opcoes,
      valor: '—',
      tom: 'muted',
      italico: true,
      alinhar: 'center',
      formato: undefined,
    })
    return
  }
  escrever(sheet, linha, coluna, {
    ...opcoes,
    valor,
    formato: FMT_BRL,
    alinhar: 'right',
  })
}

function escreverPercentual(
  sheet: Planilha,
  linha: number,
  coluna: number,
  valor: number | null,
  opcoes: OpcoesCelula,
) {
  if (valor == null || !Number.isFinite(valor)) {
    escrever(sheet, linha, coluna, {
      ...opcoes,
      valor: '—',
      tom: 'muted',
      italico: true,
      alinhar: 'center',
      formato: undefined,
    })
    return
  }
  escrever(sheet, linha, coluna, {
    ...opcoes,
    valor,
    formato: FMT_PCT,
    alinhar: 'right',
  })
}

function escreverData(
  sheet: Planilha,
  linha: number,
  coluna: number,
  iso: string | null | undefined,
  opcoes: OpcoesCelula,
) {
  const data = iso ? dataMeioDia(iso) : null
  if (!data) {
    escrever(sheet, linha, coluna, {
      ...opcoes,
      valor: '—',
      tom: 'muted',
      italico: true,
      alinhar: 'center',
      formato: undefined,
    })
    return
  }
  escrever(sheet, linha, coluna, {
    ...opcoes,
    valor: data,
    formato: FMT_DATA,
    alinhar: 'center',
  })
}

function dataMeioDia(iso: string): Date | null {
  const [ano, mes, dia] = iso.slice(0, 10).split('-').map(Number)
  if (!ano || !mes || !dia) return null
  return new Date(Date.UTC(ano, mes - 1, dia, 12, 0, 0))
}

function bordaDe(tipo: Borda | undefined): Partial<Borders> | undefined {
  if (!tipo || tipo === 'nenhuma') return undefined
  const fina = { style: 'thin' as const, color: { argb: COR.linha } }
  if (tipo === 'grade') {
    return { top: fina, left: fina, bottom: fina, right: fina }
  }
  if (tipo === 'faixa') {
    return {
      top: { style: 'thin', color: { argb: COR.ink } },
      left: { style: 'thin', color: { argb: COR.ink } },
      right: { style: 'thin', color: { argb: COR.ink } },
      bottom: { style: 'medium', color: { argb: COR.bronze } },
    }
  }
  if (tipo === 'cabeca') {
    return {
      top: { style: 'thin', color: { argb: COR.ink } },
      left: { style: 'thin', color: { argb: COR.ink } },
      right: { style: 'thin', color: { argb: COR.ink } },
      bottom: { style: 'medium', color: { argb: COR.bronze } },
    }
  }
  if (tipo === 'total') {
    return {
      top: { style: 'medium', color: { argb: COR.bronze } },
      bottom: { style: 'medium', color: { argb: COR.bronze } },
      left: fina,
      right: fina,
    }
  }
  return {
    left: { style: 'medium', color: { argb: COR.bronze } },
    top: fina,
    bottom: fina,
    right: fina,
  }
}

function pular(sheet: Planilha, linha: number): number {
  sheet.getRow(linha).height = 10
  return linha + 1
}

function letra(coluna: number): string {
  let n = coluna
  let texto = ''
  while (n > 0) {
    const resto = (n - 1) % 26
    texto = String.fromCharCode(65 + resto) + texto
    n = Math.floor((n - 1) / 26)
  }
  return texto
}
