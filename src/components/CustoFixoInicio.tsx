import { AlertTriangle, CalendarClock, CheckCircle2, Clock, Info } from 'lucide-react'
import { formatCurrency, formatMonthLabel } from '../utils/format'
import { mesComercialDaData, rotuloPeriodo } from '../utils/periodo'
import {
  diasDeAtraso,
  regraFechamento,
  type InicioModo,
  type RespostaMes,
} from '../utils/custoFixoPassado'

function dataBr(iso: string) {
  return iso.slice(0, 10).split('-').reverse().join('/')
}

function amanha(hoje: string) {
  const [y, m, d] = hoje.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10)
}

/** Nome curto do mês financeiro: "Novembro 2026". */
function nomeMes(mes: string) {
  return rotuloPeriodo(mes, 1)
}

/** Só o nome do mês, minúsculo: "novembro". */
function soMes(mes: string) {
  return formatMonthLabel(mes).split(' ')[0]
}

type Props = {
  modo: InicioModo
  mes: string
  dataFutura: string
  /** Meses que podem ser o início, mais recente primeiro. */
  meses: string[]
  /** Vencimentos que já passaram desde o início escolhido. */
  vencimentos: string[]
  respostas: Record<string, RespostaMes>
  descricao: string
  valor: number
  diaInicio: number
  analiseInicio: string | null
  hoje: string
  /** Sem caixa:editar só dá para deixar pendente. */
  podePagar: boolean
  /**
   * Conta do primeiro mês que fica de fora da lista: venceu antes do início
   * dos registros, ou antes do começo do mês financeiro escolhido.
   */
  contaForaDaLista?: { vencimento: string; motivo: 'registros' | 'mes' } | null
  desabilitado: boolean
  onModo: (modo: InicioModo) => void
  onMes: (mes: string) => void
  onDataFutura: (data: string) => void
  onResposta: (vencimento: string, resposta: RespostaMes) => void
}

export function CustoFixoInicio({
  modo,
  mes,
  dataFutura,
  meses,
  vencimentos,
  respostas,
  descricao,
  valor,
  diaInicio,
  analiseInicio,
  hoje,
  podePagar,
  contaForaDaLista,
  desabilitado,
  onModo,
  onMes,
  onDataFutura,
  onResposta,
}: Props) {
  const nome = descricao.trim() || 'este custo'
  const primeiroMes = meses[meses.length - 1]
  const mesAtual = mesComercialDaData(hoje, diaInicio)

  const resposta = (v: string): RespostaMes => respostas[v] ?? { pago: null, data: v }
  const faltam = vencimentos.filter((v) => resposta(v).pago == null).length
  const pagos = vencimentos.filter((v) => resposta(v).pago === true)
  const pendentes = vencimentos.filter((v) => resposta(v).pago === false).length
  const atrasados = pagos.filter((v) => diasDeAtraso(v, resposta(v).data) > 0).length

  /** Conta da lista que vence num mês do calendário e é do mês financeiro anterior. */
  const exemploFechamento = vencimentos.find(
    (v) => v.slice(0, 7) !== mesComercialDaData(v, diaInicio),
  )

  const marcarTodos = (pago: boolean) => {
    for (const v of vencimentos) onResposta(v, { pago, data: resposta(v).data || v })
  }

  return (
    <div className="df-inicio">
      <fieldset className="df-passo" disabled={desabilitado}>
        <legend>
          <span className="df-passo-num">1</span> Quando este custo começou?
        </legend>
        <div className="corte-mes" role="radiogroup" aria-label="Início do custo">
          <label className={`corte-mes-opcao${modo === 'agora' ? ' ativa' : ''}`}>
            <input
              type="radio"
              name="df-inicio-modo"
              checked={modo === 'agora'}
              onChange={() => onModo('agora')}
            />
            <span>
              <strong>Começou agora</strong>
              <span>
                Entra no fluxo de caixa a partir de hoje ({dataBr(hoje)}). Nenhum mês
                passado é lançado.
              </span>
            </span>
          </label>

          {meses.length > 0 && (
            <label className={`corte-mes-opcao${modo === 'passado' ? ' ativa' : ''}`}>
              <input
                type="radio"
                name="df-inicio-modo"
                checked={modo === 'passado'}
                onChange={() => onModo('passado')}
              />
              <span>
                <strong>Começou num mês que já passou</strong>
                <span>
                  O mais antigo possível é {nomeMes(primeiroMes)}, o primeiro
                  mês registrado no sistema. Depois você diz, mês a mês, o que já foi
                  pago.
                </span>
                {modo === 'passado' && (
                  <select
                    className="df-inicio-mes"
                    aria-label="Mês em que o custo começou"
                    value={mes}
                    onChange={(e) => onMes(e.target.value)}
                  >
                    {meses.map((m) => (
                      <option key={m} value={m}>
                        {rotuloPeriodo(m, diaInicio)}
                        {m === mesAtual ? ' (este mês)' : ''}
                      </option>
                    ))}
                  </select>
                )}
              </span>
            </label>
          )}

          <label className={`corte-mes-opcao${modo === 'futuro' ? ' ativa' : ''}`}>
            <input
              type="radio"
              name="df-inicio-modo"
              checked={modo === 'futuro'}
              onChange={() => onModo('futuro')}
            />
            <span>
              <strong>Vai começar numa data futura</strong>
              <span>As parcelas só entram no fluxo a partir dessa data.</span>
              {modo === 'futuro' && (
                <input
                  type="date"
                  className="df-inicio-mes"
                  aria-label="Data em que o custo começa"
                  min={amanha(hoje)}
                  value={dataFutura}
                  onChange={(e) => onDataFutura(e.target.value)}
                  required
                />
              )}
            </span>
          </label>
        </div>
      </fieldset>

      {modo === 'passado' && (
        <fieldset className="df-passo" disabled={desabilitado}>
          <legend>
            <span className="df-passo-num">2</span> Os meses que já passaram
          </legend>

          {vencimentos.length === 0 ? (
            <p className="notice" role="status">
              <Info size={16} aria-hidden="true" />
              <span>
                Nenhum vencimento de {nome} passou ainda desde{' '}
                {rotuloPeriodo(mes, diaInicio)}. Não há nada a informar: as parcelas
                entram como previstas.
              </span>
            </p>
          ) : (
            <>
              <p className="notice">
                <Info size={16} aria-hidden="true" />
                <span>
                  Para cada mês, diga se a conta <strong>já foi paga</strong> ou se{' '}
                  <strong>está pendente</strong>.
                  {podePagar && (
                    <>
                      {' '}
                      Se foi paga, informe o dia: o dinheiro sai do caixa nesse dia e
                      conta no mês financeiro desse dia (seu fechamento vai{' '}
                      {regraFechamento(diaInicio)}).
                    </>
                  )}{' '}
                  Pendente fica em atraso até você marcar como paga.
                </span>
              </p>

              {exemploFechamento && (
                <p className="notice" data-tone="warn">
                  <CalendarClock size={16} aria-hidden="true" />
                  <span>
                    <strong>Atenção ao fechamento do mês.</strong> Seu mês financeiro vai{' '}
                    {regraFechamento(diaInicio)}. Por isso a conta que vence em{' '}
                    <strong>{dataBr(exemploFechamento)}</strong> pertence ao mês financeiro
                    de <strong>{soMes(mesComercialDaData(exemploFechamento, diaInicio))}</strong>,
                    não ao de {soMes(exemploFechamento.slice(0, 7))}. Responda pela{' '}
                    <strong>data de vencimento</strong> de cada conta.
                  </span>
                </p>
              )}

              {!podePagar && (
                <p className="notice" data-tone="warn">
                  <Info size={16} aria-hidden="true" />
                  <span>
                    Seu cargo não pode lançar pagamentos no caixa. Os meses que já
                    passaram só podem ficar pendentes; quem tem acesso ao caixa marca
                    como pago depois.
                  </span>
                </p>
              )}

              <div className="df-passado-atalhos">
                <span>Atalhos:</span>
                {podePagar && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => marcarTodos(true)}
                  >
                    Todos pagos
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => marcarTodos(false)}
                >
                  Todos pendentes
                </button>
              </div>

              {contaForaDaLista && (
                <p className="notice">
                  <Info size={16} aria-hidden="true" />
                  <span>
                    A conta que venceu em <strong>{dataBr(contaForaDaLista.vencimento)}</strong>{' '}
                    não aparece na lista:{' '}
                    {contaForaDaLista.motivo === 'registros' && analiseInicio
                      ? `ela é anterior a ${dataBr(analiseInicio)}, quando começam os registros do sistema.`
                      : 'ela pertence ao mês financeiro anterior ao que você escolheu.'}{' '}
                    Se você pagou essa conta, não marque o pagamento em outra linha.
                  </span>
                </p>
              )}

              <ul className="df-passado-lista">
                {vencimentos.map((v) => {
                  const r = resposta(v)
                  const mesConta = mesComercialDaData(v, diaInicio)
                  const mesPagamento = r.data ? mesComercialDaData(r.data, diaInicio) : null
                  const atraso = r.pago && r.data ? diasDeAtraso(v, r.data) : 0
                  const adiantado = r.pago && r.data ? diasDeAtraso(r.data, v) : 0
                  // Venceu num mês do calendário, mas é do mês financeiro anterior.
                  const mesCalendarioDiferente = v.slice(0, 7) !== mesConta
                  const dataValida =
                    Boolean(r.data) &&
                    r.data <= hoje &&
                    (!analiseInicio || r.data >= analiseInicio)
                  return (
                    <li
                      key={v}
                      className={`df-passado-item${r.pago == null ? ' sem-resposta' : ''}`}
                    >
                      <div className="df-passado-head">
                        <strong>Conta que venceu em {dataBr(v)}</strong>
                        <span>{formatCurrency(valor)}</span>
                      </div>
                      <p className="df-passado-mes">
                        Mês financeiro: <strong>{rotuloPeriodo(mesConta, diaInicio)}</strong>
                        {mesCalendarioDiferente &&
                          ` (vence em ${soMes(v.slice(0, 7))}, mas pelo seu fechamento ainda é de ${soMes(mesConta)})`}
                      </p>

                      <div
                        className="df-passado-opcoes"
                        role="radiogroup"
                        aria-label={`Situação da conta que venceu em ${dataBr(v)}`}
                      >
                        {podePagar && (
                          <label className={r.pago === true ? 'ativa pos' : ''}>
                            <input
                              type="radio"
                              name={`df-passado-${v}`}
                              checked={r.pago === true}
                              onChange={() => onResposta(v, { pago: true, data: r.data || v })}
                            />
                            <CheckCircle2 size={14} aria-hidden="true" /> Já foi pago
                          </label>
                        )}
                        <label className={r.pago === false ? 'ativa warn' : ''}>
                          <input
                            type="radio"
                            name={`df-passado-${v}`}
                            checked={r.pago === false}
                            onChange={() => onResposta(v, { pago: false, data: r.data || v })}
                          />
                          <Clock size={14} aria-hidden="true" /> Está pendente
                        </label>
                      </div>

                      {r.pago === true && (
                        <div className="field df-passado-data">
                          <label htmlFor={`df-pago-${v}`}>Pago em</label>
                          <input
                            id={`df-pago-${v}`}
                            type="date"
                            value={r.data}
                            min={analiseInicio ?? undefined}
                            max={hoje}
                            onChange={(e) => onResposta(v, { pago: true, data: e.target.value })}
                            required
                          />
                        </div>
                      )}

                      <p className="df-passado-efeito">
                        {r.pago == null && 'Escolha uma das opções acima.'}
                        {r.pago === false &&
                          `Fica em atraso desde ${dataBr(v)} e aparece nos próximos vencimentos até ser paga.`}
                        {r.pago === true && !dataValida &&
                          (r.data && r.data > hoje
                            ? 'A data do pagamento não pode ser futura.'
                            : r.data && analiseInicio && r.data < analiseInicio
                              ? `A data não pode ser antes de ${dataBr(analiseInicio)}, quando começam os registros.`
                              : 'Informe o dia em que foi pago.')}
                        {r.pago === true && dataValida && mesPagamento && (
                          <>
                            {atraso > 0 && (
                              <>
                                <strong>
                                  Pago com {atraso} {atraso === 1 ? 'dia' : 'dias'} de atraso.
                                </strong>{' '}
                                Na linha do tempo do caixa aparece como “Pagamento
                                atrasado de {nome}”.{' '}
                              </>
                            )}
                            {adiantado > 0 && (
                              <>
                                Pago {adiantado} {adiantado === 1 ? 'dia' : 'dias'} antes do
                                vencimento.{' '}
                              </>
                            )}
                            {mesPagamento === mesConta
                              ? `Sai do caixa em ${dataBr(r.data)} e conta no financeiro de ${nomeMes(mesPagamento)}.`
                              : `Esta conta é do mês financeiro de ${nomeMes(mesConta)}, mas o dinheiro saiu em ${dataBr(r.data)}: a saída conta no financeiro de ${nomeMes(mesPagamento)}.`}
                          </>
                        )}
                      </p>
                      {r.pago === true && dataValida && adiantado >= 15 && (
                        <p className="df-passado-alerta" role="alert">
                          <AlertTriangle size={14} aria-hidden="true" />
                          <span>
                            Confira: {dataBr(r.data)} é {adiantado} dias antes do vencimento
                            desta conta ({dataBr(v)}). Se nesse dia você pagou uma conta
                            anterior, e não esta, marque esta como <strong>pendente</strong>.
                          </span>
                        </p>
                      )}
                    </li>
                  )
                })}
              </ul>
            </>
          )}
        </fieldset>
      )}

      {modo === 'passado' && vencimentos.length > 0 && (
        <div
          className="notice df-passado-resumo"
          data-tone={faltam ? 'warn' : 'pos'}
          role="status"
        >
          <CalendarClock size={16} aria-hidden="true" />
          <span>
            {faltam ? (
              <>
                Falta responder <strong>{faltam}</strong>{' '}
                {faltam === 1 ? 'mês' : 'meses'} para poder incluir.
              </>
            ) : (
              <>
                <strong>Ao incluir:</strong>{' '}
                {pagos.length > 0 &&
                  `${pagos.length} ${pagos.length === 1 ? 'mês entra' : 'meses entram'} no caixa como ${pagos.length === 1 ? 'pago' : 'pagos'}${atrasados ? ` (${atrasados} com atraso)` : ''}. `}
                {pendentes > 0 &&
                  `${pendentes} ${pendentes === 1 ? 'mês fica pendente' : 'meses ficam pendentes'}, em atraso. `}
                Os próximos vencimentos ficam previstos no fluxo de caixa.
              </>
            )}
          </span>
        </div>
      )}
    </div>
  )
}
