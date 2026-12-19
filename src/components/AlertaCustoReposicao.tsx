import { AlertTriangle } from 'lucide-react'

/** O cuidado com o custo de reposição: aparece onde a decisão de preço acontece. */
export function AlertaCustoReposicao({ compacto = false }: { compacto?: boolean }) {
  return (
    <div className="notice estoque-alerta" data-tone="warn" data-tour={compacto ? undefined : 'estoque-alerta'}>
      <AlertTriangle size={16} />
      <div>
        <strong>O custo do estoque é o que você pagou, não o que custaria comprar hoje.</strong>
        {compacto ? (
          <p>
            A margem da venda fica real. Mas, para definir o preço, pense no custo de
            reposição: se o material subiu, vender pelo custo antigo dá lucro no papel e
            falta dinheiro na hora de repor.
          </p>
        ) : (
          <p>
            Isso deixa a análise honesta: a margem da venda é real. Mas para definir preço
            de venda, pense no custo de reposição. Se a chapa subiu, vender pelo custo
            antigo pode dar lucro no papel e faltar dinheiro na hora de repor.
          </p>
        )}
      </div>
    </div>
  )
}
