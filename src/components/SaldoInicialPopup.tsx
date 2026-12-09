import { Loader2 } from 'lucide-react'
import { useState } from 'react'
import { useApp } from '../context/AppContext'
import { informarSaldoCaixaInicial } from '../services/api'

const CHAVE = 'glazia.saldoInicialAdiado'

export function limparAdiamentoSaldoInicial() {
  sessionStorage.removeItem(CHAVE)
}

function dataCurta(iso: string) {
  const [ano, mes, dia] = iso.split('-')
  return `${dia}/${mes}/${ano}`
}

function diaPorExtenso(iso: string) {
  const data = new Date(`${iso}T12:00:00Z`)
  return new Intl.DateTimeFormat('pt-BR', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(data)
}

function lerValor(texto: string): number | null {
  const limpo = texto.trim().replace(/\s/g, '')
  if (!limpo) return null
  const normalizado = limpo.includes(',')
    ? limpo.replace(/\./g, '').replace(',', '.')
    : limpo
  const valor = Number(normalizado)
  if (!Number.isFinite(valor)) return null
  return Math.round(valor * 100) / 100
}

export function SaldoInicialPopup() {
  const { usuario, atualizarUsuario } = useApp()
  const [adiado, setAdiado] = useState(
    () => sessionStorage.getItem(CHAVE) === '1',
  )
  const [texto, setTexto] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)

  const inicio = usuario?.analiseInicio
  const mostrar =
    usuario?.cargo === 'DIRETOR' &&
    Boolean(inicio) &&
    usuario.saldoCaixaInicial == null &&
    !adiado

  if (!mostrar || !inicio) return null

  const curta = dataCurta(inicio)

  async function confirmar() {
    const valor = lerValor(texto)
    if (valor == null) {
      setErro('Informe o valor que havia em caixa')
      return
    }
    setSalvando(true)
    setErro(null)
    try {
      const resposta = await informarSaldoCaixaInicial(valor)
      atualizarUsuario({ saldoCaixaInicial: resposta.saldoCaixaInicial })
      limparAdiamentoSaldoInicial()
    } catch (falha) {
      setErro(
        falha instanceof Error
          ? falha.message
          : 'Não foi possível guardar o saldo',
      )
      setSalvando(false)
    }
  }

  return (
    <div className="df-drawer-backdrop" role="presentation">
      <div
        className="df-confirm df-confirm-wide glass"
        role="dialog"
        aria-modal="true"
        aria-labelledby="saldo-inicial-titulo"
      >
        <h3 id="saldo-inicial-titulo">
          Sua análise começa em {diaPorExtenso(inicio)}
        </h3>
        <p>
          Como você pediu, o Glazia passa a calcular a empresa a partir de{' '}
          {curta}. Para o caixa fechar, informe quanto havia em dinheiro na
          abertura desse dia. Esse valor é o ponto de partida: ele soma às
          entradas e às saídas de novembro em diante. O lucro do mês continua
          sendo só o que foi vendido e gasto a partir dessa data.
        </p>
        <div className="field" style={{ marginBottom: '0.75rem' }}>
          <label htmlFor="saldo-caixa-inicial">Saldo de caixa em {curta}</label>
          <input
            id="saldo-caixa-inicial"
            inputMode="decimal"
            autoFocus
            value={texto}
            disabled={salvando}
            onChange={(event) => {
              setTexto(event.target.value)
              setErro(null)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void confirmar()
            }}
          />
          <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
            Banco mais dinheiro em mãos, antes das vendas e dos pagamentos de
            novembro.
          </p>
        </div>
        {erro && <p className="lanc-error">{erro}</p>}
        <div className="df-form-actions">
          <button
            type="button"
            className="btn btn-ghost"
            disabled={salvando}
            onClick={() => {
              sessionStorage.setItem(CHAVE, '1')
              setAdiado(true)
            }}
          >
            Informar depois
          </button>
          <button
            type="button"
            className="btn btn-accent"
            disabled={salvando}
            onClick={() => void confirmar()}
          >
            {salvando ? (
              <>
                <Loader2 className="spin" size={16} /> Guardando…
              </>
            ) : (
              'Usar este saldo'
            )}
          </button>
        </div>
      </div>
    </div>
  )
}
