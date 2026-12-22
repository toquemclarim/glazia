export type Cargo = 'ADM' | 'DIRETOR' | 'SOCIO' | 'VENDAS' | 'PLATFORM'

/** Cargos que o Diretor pode criar na Equipe. */
export type CargoConvidavel = 'ADM' | 'SOCIO' | 'VENDAS'

export type PlanoAssinatura = 'TRIAL' | 'BASIC' | 'STANDARD' | 'PRO'
export type StatusAssinatura =
  | 'ativa'
  | 'trial'
  | 'inativa'
  | 'suspensa'
  | 'cancelada'

export interface EmpresaPlatform {
  idEmpresa: string
  nomeFantasia: string
  cnpj: string | null
  plano: PlanoAssinatura | string
  status: StatusAssinatura
  dataOnboarding: string | null
  contatoNome: string | null
  contatoEmail: string | null
  contatoTelefone: string | null
  observacao: string | null
  usuariosTotal: number
  usuariosAtivos: number
  ultimoLogin: string | null
  criadoEm: string | null
  alteradoEm: string | null
}

export interface PlatformResumo {
  totalEmpresas: number
  ativas: number
  trial: number
  suspensas: number
  canceladas: number
  usuariosAtivos: number
}

export interface Usuario {
  id: string
  idUser: string
  nome: string
  nomeCompleto: string
  email: string
  empresaId: string
  cargo: Cargo
  dataNascimento: string | null
  ultimoLogin: string | null
  /** Plano da empresa (TRIAL | BASIC | STANDARD | PRO). */
  plano: PlanoAssinatura | string
  /** Convidado que ainda não definiu a senha pelo link do e-mail. */
  deveTrocarSenha?: boolean
  statusAssinatura?: StatusAssinatura | string
  empresaNome?: string | null
  trialInicio?: string | null
  trialFim?: string | null
  trialDiasRestantes?: number | null
  /** Empresa inativa/suspensa/cancelada — autentica, mas não opera. */
  empresaBloqueada?: boolean
  /** Dia em que o mês da análise começa (1 = calendário). Vale para a empresa. */
  diaInicioPeriodo?: number
  /** Primeiro dia visível. Nulo = histórico inteiro. */
  analiseInicio?: string | null
  /** Caixa na abertura de analiseInicio. Nulo = ainda não informado. */
  saldoCaixaInicial?: number | null
  /** Diretor de empresa nova que ainda não passou pelo assistente /configurar. */
  onboardingPendente?: boolean
  /** Como o estoque calcula o custo do material usado. Nulo = ainda não escolhido (usa preço médio). */
  metodoEstoque?: MetodoEstoque | null
  /** O que este usuário acessa em cada módulo, já com o plano aplicado. */
  permissoes?: MapaPermissoes
  /** Só o Diretor vê e muda a grade de permissões em Equipe. */
  podeConfigurarPermissoes?: boolean
}

export type ModuloPermissao =
  | 'vendas'
  | 'custos'
  | 'clientes'
  | 'custos_fixos'
  | 'caixa'
  | 'analise'
  | 'equipe'
  | 'exportar'

export type NivelPermissao = 'nenhum' | 'ver' | 'editar'

export type MapaPermissoes = Record<ModuloPermissao, NivelPermissao>

/** Por cargo configurável. Ao salvar, pode ir só o que mudou. */
export type MatrizPermissoes = Partial<
  Record<CargoConvidavel, Partial<MapaPermissoes>>
>

export interface MatrizPermissoesResposta {
  cargos: CargoConvidavel[]
  modulos: Array<{
    id: ModuloPermissao
    nome: string
    niveis: NivelPermissao[]
  }>
  matriz: Record<CargoConvidavel, MapaPermissoes>
  padrao: Record<CargoConvidavel, MapaPermissoes>
  planoPermiteExportar: boolean
}

export interface UsuarioEquipe {
  idUser: string
  email: string
  nomeCompleto: string
  cargo: Cargo
  dataNascimento: string | null
  ativo: boolean
  /** Convidado que ainda não abriu o e-mail e definiu a senha. */
  convitePendente?: boolean
  criadoEm: string
  alteradoEm: string | null
}

export interface ResultadoMensal {
  mes: string
  faturamento: number
  custosVariaveis: number
  /** Parte dos variáveis ligada a vendas. */
  custosVariaveisVenda?: number
  /** Parte dos variáveis de estoque (sem venda). */
  custosVariaveisEstoque?: number
  custosFixos: number
  margemContribuicao: number
  margemPercentual: number
  lucroOperacional: number
  lucrativo: boolean
  deficitario: boolean
  /** Lista compacta de custos de estoque do mês (Análise). */
  custosEstoqueMes?: CustoEstoqueResumo[]
}

export interface CustoEstoqueResumo {
  idCusto: string
  dataCusto: string
  tipoCusto: string | null
  linha: string | null
  descricao: string
  observacao?: string | null
  quantidade: number
  valorUnitario: number
  valor: number
  idCustoCatalogo?: number
  rotulo?: string
  associadoAVenda?: boolean
  idVenda?: string | null
  cliente?: string | null
  dataVenda?: string | null
  /** null = despesa do mês; COMPRA_ESTOQUE = foi para o estoque; PERDA_ESTOQUE = falta na contagem. */
  natureza?: NaturezaCusto | null
}

export type NaturezaCusto = 'COMPRA_ESTOQUE' | 'CONSUMO_ESTOQUE' | 'PERDA_ESTOQUE'

export interface CustoEstoqueDetalhe extends CustoEstoqueResumo {
  associadoAVenda: boolean
  idVenda: string | null
}

export interface AtualizarCustoEstoquePayload {
  quantidade: number
  valorUnitario: number
  valor?: number
  descricao?: string
  dataCusto?: string
  observacao?: string
}

export interface ItemRentabilidade {
  produto: string
  linha: string | null
  receita: number
  custo: number
  lucro: number
  quantidade?: number
  qtdVendas: number
}

export interface ItemRentabilidadeCliente {
  idCliente: string
  cliente: string
  receita: number
  custo: number
  lucro: number
  qtdVendas: number
}

export interface MixCorSlot {
  slot: 'PERFIL' | 'VIDRO' | 'ACESSORIO'
  cor: string
  receita: number
  quantidade: number
  qtdItens: number
}

export interface MixCorTipo {
  tipo: 'PERFIL' | 'VIDRO' | 'ACESSORIO'
  receita: number
  quantidade: number
  qtdItens: number
}

export interface Rentabilidade {
  mes: string
  porProduto: ItemRentabilidade[]
  porLinha: Array<{
    linha: string
    receita: number
    custo: number
    lucro: number
  }>
  porCliente?: ItemRentabilidadeCliente[]
  mixPorTipo?: MixCorTipo[]
  mixPorSlot?: MixCorSlot[]
  maisRentavel: ItemRentabilidade | null
  menosRentavel: ItemRentabilidade | null
}

export interface CustoFixoItem {
  categoria: string | null
  subcategoria: string | null
  /** Nome do cadastro do custo fixo. */
  descricao?: string | null
  idDespesaFixa?: string | null
  dataVencimento: string
  dataPagamento: string | null
  valorPrevisto: number
  valorRealizado: number | null
  /** Juros, multa ou taxas pagos acima do valor padrão (0 = nenhum). */
  valorAcrescimo?: number
  status: string
  tipo: string
}

export interface CustosFixos {
  mes: string
  totalPrevisto: number
  totalMensalVigente?: number
  vigentes?: Array<{
    id: string
    descricao: string
    valorMensal: number
  }>
  itens: CustoFixoItem[]
}

export interface VisaoMes {
  ehProjecao: boolean
  mes: string
  entradasPrevistas: number
  entradasRecebidas?: number
  custosFixosVigentes: number
  metaFaturamento: number | null
  pontoEquilibrio: number | null
  margemPercentualBase: number
  cobreCustosFixos: boolean
  cobreCustosFixosRecebido?: boolean
  sobraOuFalta: number
  sobraOuFaltaRecebido?: number
  saldoCaixaPrevisto?: number
  saldoCaixaRealizado?: number
  regraMeta: string
  leitura?: string
}

export interface FluxoCaixaMensal {
  mes: string
  entradasPrevistas: number
  entradasRecebidas: number
  saidasPrevistas: number
  saidasPagas: number
  saldoPrevisto: number
  saldoRealizado: number
  caixaPositivoPrevisto: boolean
  caixaPositivoRealizado: boolean
  /** Primeiro dia visível, quando a empresa tem corte. */
  analiseInicio?: string | null
  /** Dinheiro informado na abertura do corte. Nulo = ainda não informado. */
  saldoCaixaInicial?: number | null
  /** Posição no início do mês selecionado. */
  saldoInicioMes?: number | null
  /** Saldo inicial + movimento visível até o fim do mês selecionado. */
  posicaoCaixa?: number | null
}

export interface ContaAReceberItem {
  idTransacao: string
  dataVencimento: string
  dataPagamento: string | null
  valorPrevisto: number
  valorRealizado: number | null
  status: string
  recebido: boolean
  descricao: string | null
  /** Só para vínculo interno — não exibir na UI. */
  idVenda: string | null
  dataVenda?: string | null
  cliente: string | null
}

export interface ContasAReceber {
  mes: string
  itens: ContaAReceberItem[]
  totalPrevisto: number
  totalRecebido: number
  totalEmAberto: number
}

export interface ContaAVencer {
  dataVencimento: string
  valorPrevisto: number
  status: string
  tipoMovimentacao: string
  tipoConta: string
  categoria: string | null
  subcategoria: string | null
}

export interface ContaAPagarItem {
  idTransacao: string
  dataVencimento: string
  valorPrevisto: number
  status: string
  tipoMovimentacao: string
  tipoConta: string
  categoria: string | null
  subcategoria: string | null
  descricao: string | null
  vencida: boolean
}

export interface ContasAPagar {
  hoje: string
  horizonteDias: number
  itens: ContaAPagarItem[]
  vencidas: ContaAPagarItem[]
  proximas: ContaAPagarItem[]
  total: number
  totalVencido: number
  totalProximo: number
}

export interface ProjecaoMetas {
  mesReferencia: string
  mesProjecao: string
  entradasPrevistas: number
  custosFixosPrevistos: number
  cobreCustosFixos: boolean
  sobraOuFalta: number
  margemPercentualBase: number
  pontoEquilibrioFaturamento: number | null
  metaConfortavelFaturamento: number | null
  regraMeta: string
}

export interface PeriodoComercial {
  /** Primeiro dia incluído (YYYY-MM-DD). */
  inicio: string
  /** Último dia incluído (YYYY-MM-DD). */
  fim: string
  diaInicio: number
  /** YYYY-MM do período comercial que contém hoje. */
  mesAtual: string
}

export interface PainelSocios {
  mes: string
  periodo?: PeriodoComercial
  resultado: ResultadoMensal
  rentabilidade: Rentabilidade
  custosFixos: CustosFixos
  projecao: ProjecaoMetas
  visaoMes?: VisaoMes
  fluxoCaixa?: FluxoCaixaMensal
  contasAReceber?: ContasAReceber
}

export interface QuantidadeProdutoResponse {
  mes: string
  filtro: string
  totalPecas?: number
  totalVendas: number
  observacao: string
  itens: Array<{
    produto: string
    linha?: string
    quantidade?: number
    quantidadeVendas: number
    faturamento: number
  }>
}

export interface CatalogoLinhaItem {
  linha: string
  quantidadeSkus: number
  corPrincipal: 'PERFIL' | 'VIDRO' | 'PERGUNTAR'
}

export interface CatalogoCorItem {
  codigo: string
  nome: string
}

/* —— Catálogo (dt_catalogo) —— */
export interface CatalogoProdutoItem {
  idProduto: number
  idProdutoAnalytics: string
  linha: string
  produto: string
  cor: string
  categoria: string
  descricao: string | null
  unidadeVenda: string
  rotulo: string
}

export interface CatalogoCustoItem {
  idCusto: number
  idProdutoCatalogo: number | null
  tipoCusto: string
  descricao: string
  linha: string | null
  produto: string | null
  cor: string | null
  espessura: string | null
  tipoVidro: string | null
  unidadeCusto: string
  rotulo: string
}

export interface VendaResumo {
  idVenda: string
  dataVenda: string
  valorTotal: number
  status: string
  observacao: string | null
  qtdItens: number
  resumo: string | null
  cliente?: string | null
  rotulo: string
}

export interface CustoDaVenda {
  idCusto: string
  descricao: string
  dataCusto: string
  observacao: string | null
  quantidade: number
  valorUnitario: number
  valor: number
}

export interface VendaGastoDetalhe {
  idCustoCatalogo: number
  descricao: string
  tipoCusto: string | null
  linha: string | null
  valor: number
  quantidade: number
  valorUnitario: number
  /** ESTOQUE = saiu do estoque; COMPRA = comprado para a venda. */
  origem?: 'COMPRA' | 'ESTOQUE'
}

export interface VendaItemDetalhe {
  idVendaItem: string
  idProdutoCatalogo: number
  linha: string
  produto: string
  cor: string
  tipoCorPrincipal?: 'PERFIL' | 'VIDRO' | 'ACESSORIO'
  corPerfil?: string | null
  corVidro?: string | null
  corAcessorio?: string | null
  unidadeVenda: string
  quantidade: number
  valorUnitario: number
  faturamento?: number
  gastosTotal?: number
  lucro?: number
  margemPercentual?: number
  temGastosLancados?: boolean
  gastos: VendaGastoDetalhe[]
}

export interface VendaDetalhe {
  idVenda: string
  idCliente: string | null
  cliente: string | null
  dataVenda: string
  dataPrevisaoRecebimento: string
  dataPagamento?: string | null
  mesRecebimento?: string | null
  observacao: string | null
  valorTotal: number
  valorRecebido?: number
  valorPendente?: number
  recebimentoParcial?: boolean
  status: string
  jaRecebido: boolean
  totais?: {
    faturamento: number
    gastos: number
    lucro: number
    margemPercentual: number
    temGastosLancados: boolean
  }
  itens: VendaItemDetalhe[]
  custosDaVenda?: CustoDaVenda[]
}

export interface CalendarioVendas {
  mes: string
  dias: Array<{
    data: string
    quantidade: number
    faturamento: number
  }>
}

export interface GastoLancamentoPayload {
  idCustoCatalogo: number
  descricao: string
  tipoCusto?: string
  espessura?: string | null
  linha?: string | null
  /** COMPRA (padrão) = comprado para a venda; ESTOQUE = saiu do estoque. */
  origem?: 'COMPRA' | 'ESTOQUE'
  /** Na origem ESTOQUE o valor é calculado pelo estoque. */
  valor?: number
  quantidade: number
  valorUnitario?: number
  /** ESTOQUE sem saldo suficiente: preço pago por unidade no que faltou (sai do caixa). */
  valorUnitarioFaltante?: number
}

export interface ItemVendaPayload {
  idProdutoCatalogo: number
  linha: string
  produto: string
  cor: string
  tipoCorPrincipal?: 'PERFIL' | 'VIDRO' | 'ACESSORIO'
  corPerfil?: string | null
  corVidro?: string | null
  corAcessorio?: string | null
  unidadeVenda?: string
  quantidade: number
  valorUnitario: number
  gastos?: GastoLancamentoPayload[]
}

export interface Cliente {
  id: string
  matricula: string
  tipoPessoa: 'PF' | 'PJ'
  nome: string
  nomeCompleto: string | null
  razaoSocial: string | null
  nomeFantasia?: string | null
  cpf?: string | null
  cnpj?: string | null
  rg?: string | null
  inscricaoEstadual?: string | null
  inscricaoMunicipal?: string | null
  email?: string | null
  telefone?: string | null
  celular?: string | null
  cep?: string | null
  logradouro?: string | null
  numero?: string | null
  complemento?: string | null
  bairro?: string | null
  cidade?: string | null
  uf?: string | null
  contatoNome?: string | null
  observacao?: string | null
  dataCadastro?: string | null
  ativo?: boolean
}

export interface CriarClientePayload {
  tipoPessoa: 'PF' | 'PJ'
  nome: string
  nomeCompleto?: string | null
  razaoSocial?: string | null
  nomeFantasia?: string | null
  cpf?: string | null
  cnpj?: string | null
  rg?: string | null
  inscricaoEstadual?: string | null
  inscricaoMunicipal?: string | null
  email?: string | null
  telefone?: string | null
  celular?: string | null
  cep?: string | null
  logradouro?: string | null
  numero?: string | null
  complemento?: string | null
  bairro?: string | null
  cidade?: string | null
  uf?: string | null
  contatoNome?: string | null
  observacao?: string | null
}

export type AtualizarClientePayload = CriarClientePayload

export interface CriarVendaPayload {
  itens: ItemVendaPayload[]
  /** Obrigatória quando ainda resta saldo. Dispensada se o pagamento quita 100%. */
  dataPrevisaoRecebimento?: string
  dataVenda?: string
  /** Dia em que o valor já pago entrou no caixa. Não pode ser futura. */
  dataRecebimento?: string
  observacao?: string
  /** Matrícula de 8 dígitos do cliente. */
  idCliente: string
  /** Sinal pago no ato do fechamento. Sem sinal = 100% a receber. */
  houveSinal?: boolean
  valorSinal?: number
}

export interface CriarCustoPayload {
  idCustoCatalogo: number
  descricao: string
  tipoCusto?: string
  espessura?: string | null
  linha?: string | null
  valor: number
  quantidade: number
  valorUnitario: number
  associadoAVenda: boolean
  /** Sem venda e item de material: true = vai para o estoque; false = despesa do mês. */
  paraEstoque?: boolean
  idVenda?: string
  dataCusto?: string
  observacao?: string
}

/* —— Estoque —— */

/** MEDIO = preço médio; PEPS = primeiro que entra, primeiro que sai. */
export type MetodoEstoque = 'MEDIO' | 'PEPS'

export interface EstoqueItem {
  idCustoCatalogo: number
  descricao: string
  tipoCusto: string | null
  linha: string | null
  espessura: string | null
  unidade: string
  quantidade: number
  valor: number
  precoMedio: number
  precoProximoPeps: number
  /** Preço por unidade que o próximo uso vai considerar, pelo método da empresa. */
  precoDaProximaSaida: number
  lotesComSaldo: number
  ultimaEntrada: string
}

export interface EstoqueResumo {
  metodo: MetodoEstoque
  metodoEscolhido: boolean
  temEstoqueInicial: boolean
  valorTotal: number
  itensComSaldo: number
  itens: EstoqueItem[]
}

export interface EstoqueHistoricoLinha {
  id: string
  data: string
  tipo: 'COMPRA' | 'ESTOQUE_INICIAL' | 'USO_EM_VENDA' | 'PERDA'
  quantidade: number
  valor: number
  precoUnitario: number
  saldoQuantidade: number | null
  cliente: string | null
  metodo: MetodoEstoque | null
}

export interface EstoqueDisponivel {
  idCustoCatalogo: number
  descricao: string
  tipoCusto: string | null
  linha: string | null
  espessura: string | null
  unidade: string
  quantidade: number
  precoDaProximaSaida: number
}

export interface SimulacaoEstoque {
  metodo: MetodoEstoque
  disponivel: number
  quantidade: number
  valor: number
  faltam: number
  precoUnitario: number
  /** Edição da venda com o mesmo uso de antes: o custo da época se mantém. */
  mantemCustoAnterior: boolean
}

export interface ContagemEstoqueResultado {
  situacao: 'CONFERE' | 'SOBRA' | 'PERDA'
  diferenca: number
  valorPerda: number
  mensagem: string
}

export interface DespesaFixaCadastro {
  id: string
  descricao: string
  categoriaId: string
  categoriaLabel: string
  categoria: string
  subcategoria: string | null
  valorMensal: number
  diaVencimento: number
  dataInicio: string
  dataFim: string | null
  semTermino: boolean
  observacao: string | null
  ativo: boolean
  proximaParcela?: {
    idTransacao: string
    dataVencimento: string | null
    status: string | null
    /** Valor padrão gravado na parcela. */
    valor?: number | null
  } | null
  parcelaMesAtualPaga?: boolean
  parcelaMesAtualId?: string | null
  qtdPagamentos?: number
  ultimoPagamento?: string | null
  pagoHoje?: boolean
  ultimaParcelaPagaHoje?: {
    idTransacao: string
    dataVencimento: string | null
    dataPagamento: string | null
  } | null
}

export interface ProximoVencimento {
  idTransacao: string
  idDespesaFixa: string
  descricao: string
  dataVencimento: string
  valor: number
  status: string
  diaVencimento: number
  vencida?: boolean
}

export interface HistoricoPagamentoItem {
  id: string
  dataPagamento: string
  competencia: string
  /** Total pago, com juros/multa/taxas quando houve. */
  valorPago: number
  /** Valor padrão da parcela, sem acréscimo. */
  valorPadrao?: number
  /** Juros, multa ou taxas pagos acima do valor padrão (0 = nenhum). */
  valorAcrescimo?: number
  idUsuario: string | null
  observacao: string | null
  criadoEm: string
}

export interface CriarDespesaFixaPayload {
  descricao: string
  categoriaId: string
  valorMensal: number
  diaVencimento: number
  dataInicio: string
  semTermino: boolean
  dataFim?: string
  observacao?: string
  /** Lança como pagas as parcelas desde o início dos registros até ontem. */
  retroativoPago?: boolean
  /**
   * O custo começou num mês que já passou: uma resposta para cada vencimento
   * do início até ontem (nunca antes do início dos registros).
   */
  parcelasPassadas?: ParcelaPassadaPayload[]
}

/** Vencimento que já passou: pago (com o dia) ou pendente. */
export interface ParcelaPassadaPayload {
  vencimento: string
  pago: boolean
  dataPagamento?: string
}

export interface AtualizarDespesaFixaPayload {
  descricao?: string
  categoriaId?: string
  valorMensal?: number
  diaVencimento?: number
  dataInicio?: string
  semTermino?: boolean
  dataFim?: string | null
  observacao?: string | null
  retroativoPago?: boolean
  /**
   * Resposta à pergunta da API quando o dia de vencimento muda e a parcela do
   * período já venceu sem ser paga: true = passa para o dia novo.
   */
  parcelaAtualNoNovoDia?: boolean
}

/** 409 ESCOLHER_VENCIMENTO_PARCELA: as duas datas possíveis da parcela do período. */
export interface EscolhaVencimentoParcela {
  vencimentoAtual: string
  vencimentoNovo: string
  valor: number
}

/** @deprecated Mantido só para telas legadas em migração */
export type TipoMovimento = 'entrada' | 'saida'
export type LinhaProduto = string
export type Produto = string
export type CategoriaDespesa = string

export interface Lancamento {
  id: string
  tipo: TipoMovimento
  linha: LinhaProduto
  produto: Produto
  cliente: string
  descricao: string
  valor: number
  material?: string
  data: string
}

export interface DespesaFixa {
  id: string
  categoria: CategoriaDespesa
  descricao: string
  valor: number
  dataInicio: string
  dataFim?: string
}

/* —— Linha do tempo do caixa —— */

export type CategoriaCaixa =
  | 'RECEBIMENTO_VENDA'
  | 'OUTRA_ENTRADA'
  | 'CUSTO_VARIAVEL'
  | 'COMPRA_ESTOQUE'
  | 'DESPESA_FIXA'
  | 'OUTRA_SAIDA'

export interface EventoCaixa {
  id: string
  /** Dia em que o dinheiro entrou ou saiu (YYYY-MM-DD). */
  data: string
  direcao: 'ENTRADA' | 'SAIDA'
  /** Sempre positivo. */
  valor: number
  /** Com sinal: + entrada, − saída. */
  delta: number
  categoria: CategoriaCaixa
  categoriaRotulo: string
  titulo: string
  observacao: string | null
  cliente: string | null
  lancadoPor: string | null
  /** Quando o fato foi registrado no sistema (ISO). */
  lancadoEm: string | null
  detalhes: { rotulo: string; valor: string }[]
  origem: { tipo: 'VENDA' | 'CUSTO' | 'DESPESA_FIXA' | 'OUTRO'; id: string | null }
  saldoAntes: number
  saldoDepois: number
}

export interface PontoSerieCaixa {
  data: string
  entradas: number
  saidas: number
  liquido: number
  /** Saldo no fim do dia. */
  saldo: number
  qtd: number
}

export interface LinhaTempoCaixa {
  hoje: string
  /** Primeiro dia da linha do tempo (início da análise). */
  inicio: string
  analiseInicio: string | null
  saldoInicial: number
  saldoInicialInformado: boolean
  serie: PontoSerieCaixa[]
  janela: {
    de: string
    ate: string
    saldoAbertura: number
    saldoFechamento: number
    entradas: number
    saidas: number
    variacao: number
  }
  porCategoria: {
    categoria: CategoriaCaixa
    rotulo: string
    direcao: 'ENTRADA' | 'SAIDA'
    total: number
    qtd: number
  }[]
  eventos: EventoCaixa[]
  truncado: boolean
}
