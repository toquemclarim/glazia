import { Boxes, Check } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useApp } from '../context/AppContext'
import { definirMetodoEstoque } from '../services/api'
import type { MetodoEstoque } from '../types'
import { NOME_METODO } from '../utils/estoque'
import { GlaziaSpinner } from './ui/GlaziaSpinner'

/**
 * Pergunta do Diretor: com o mesmo material comprado por preços diferentes,
 * qual preço vale quando ele é usado numa venda. Vale daqui em diante.
 */
export function MetodoEstoqueCard() {
  const { usuario, atualizarUsuario } = useApp()
  const atual = usuario?.metodoEstoque ?? null
  const [escolha, setEscolha] = useState<MetodoEstoque | null>(atual)
  const [salvando, setSalvando] = useState(false)
  const [ok, setOk] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)

  const salvar = async (e: FormEvent) => {
    e.preventDefault()
    if (!escolha) return
    setSalvando(true)
    setErro(null)
    setOk(null)
    try {
      const r = await definirMetodoEstoque(escolha)
      atualizarUsuario({ metodoEstoque: r.metodo })
      setOk(r.mensagem)
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível salvar')
    } finally {
      setSalvando(false)
    }
  }

  const opcao = (
    metodo: MetodoEstoque,
    titulo: string,
    resumo: string,
    exemplo: string,
    pontos: string[],
  ) => (
    <button
      type="button"
      className="metodo-estoque-opcao"
      aria-pressed={escolha === metodo}
      onClick={() => {
        setEscolha(metodo)
        setOk(null)
      }}
    >
      <h4>{titulo}</h4>
      <p>{resumo}</p>
      <div className="metodo-estoque-exemplo">{exemplo}</div>
      <ul>
        {pontos.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
    </button>
  )

  return (
    <form className="conta-card glass fade-up" onSubmit={(e) => void salvar(e)}>
      <div className="conta-card-head">
        <span className="conta-card-icon">
          <Boxes size={18} />
        </span>
        <div>
          <h3>
            Comprou o mesmo material por preços diferentes. Qual preço o Glazia deve
            usar quando ele sair do estoque para uma venda?
          </h3>
          <p>
            Exemplo: você comprou 10 chapas a R$ 100 cada e, um mês depois, mais 10 a R$ 120
            cada. Agora uma venda usou 5 chapas. Quanto custaram essas 5?
          </p>
        </div>
      </div>

      <div className="metodo-estoque-opcoes" role="group" aria-label="Método do estoque">
        {opcao(
          'MEDIO',
          'Preço médio',
          'Mistura tudo o que está no estoque e usa a média.',
          'Média das 20 chapas: R$ 110 cada. As 5 chapas custam R$ 550.',
          [
            'O custo das vendas fica estável, sem saltos.',
            'Bom para quem compra o mesmo material sempre e guarda tudo junto.',
          ],
        )}
        {opcao(
          'PEPS',
          'Ordem de compra (PEPS)',
          'O que foi comprado primeiro é usado primeiro.',
          'As 5 chapas saem das de R$ 100: custam R$ 500. Quando as de R$ 100 acabarem, as próximas custam R$ 120.',
          [
            'Mostra o custo exato de cada compra.',
            'Bom para quem usa o material na ordem em que chegou.',
          ],
        )}
      </div>

      <p className="conta-meta">
        {atual
          ? `Hoje: ${NOME_METODO[atual]}. `
          : 'Ainda não escolhido: o Glazia está usando o preço médio. '}
        Você pode trocar quando quiser. A troca vale para os próximos usos do estoque: as
        vendas já lançadas não mudam. Na dúvida, fique com o preço médio.
      </p>

      {erro && <p className="lanc-error">{erro}</p>}
      {ok && (
        <p className="conta-ok">
          <Check size={16} /> {ok}
        </p>
      )}

      <button
        type="submit"
        className="btn btn-accent"
        disabled={!escolha || escolha === atual || salvando}
      >
        {salvando ? (
          <>
            <GlaziaSpinner size={16} /> Salvando…
          </>
        ) : (
          'Salvar escolha do estoque'
        )}
      </button>
    </form>
  )
}
