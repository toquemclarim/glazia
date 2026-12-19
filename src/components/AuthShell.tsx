import { Moon, Sun } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTheme } from '../context/ThemeContext'
import { BrandLogo } from './BrandLogo'
import { GlaziaMark } from './brand/GlaziaMark'

const DESTAQUES = [
  'Resultado do mês (DRE) e fluxo de caixa, lado a lado',
  'Margem de cada venda e de cada item',
  'Custos fixos e contas a receber em dia',
]

/**
 * Moldura das telas de acesso (entrar, criar conta, definir senha, Ops).
 * Telas largas: painel da marca à esquerda, formulário à direita.
 * Telas estreitas: só o cartão, com a logo no topo.
 */
export function AuthShell({
  children,
  wide = false,
  badge,
  title = 'Controle financeiro para esquadrias & vidraçaria',
  highlights = DESTAQUES,
}: {
  children: ReactNode
  /** Cartão mais largo, para formulários longos (criar conta). */
  wide?: boolean
  /** Selo ao lado da logo (ex.: ambiente Platform). */
  badge?: ReactNode
  /** Frase do painel da marca. */
  title?: ReactNode
  /** Lista curta abaixo da frase. */
  highlights?: readonly string[]
}) {
  const { theme, toggle } = useTheme()

  return (
    <div className="auth-shell">
      <aside className="auth-brand">
        <div className="auth-brand-top">
          <BrandLogo variant="full" size="nav" />
          {badge}
        </div>
        <div className="auth-brand-body">
          <GlaziaMark size={96} motion="assemble" className="auth-brand-mark" />
          <h2 className="auth-brand-title">{title}</h2>
          <ul className="auth-brand-list">
            {highlights.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      </aside>

      <main className="auth-main">
        <button
          type="button"
          className="btn-icon quiet auth-theme"
          onClick={toggle}
          aria-label="Alternar tema"
          title="Alternar tema"
        >
          {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
        </button>
        <div className={`auth-card${wide ? ' wide' : ''}`}>
          <div className="auth-card-logo">
            <BrandLogo variant="full" size="auth" />
            {badge}
          </div>
          {children}
        </div>
      </main>
    </div>
  )
}
