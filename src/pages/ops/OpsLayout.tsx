import { Building2, LogOut, Moon, Sun } from 'lucide-react'
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { BrandLogo } from '../../components/BrandLogo'
import { useApp } from '../../context/AppContext'
import { useTheme } from '../../context/ThemeContext'

export function OpsLayout({ children }: { children: ReactNode }) {
  const { usuario, logout } = useApp()
  const { theme, toggle } = useTheme()
  const navigate = useNavigate()

  return (
    <div className="ops-shell">
      <aside className="ops-rail">
        <div className="ops-rail-brand">
          <BrandLogo variant="full" size="ops" />
          <span className="env-badge">Platform</span>
        </div>

        <nav className="ops-rail-nav" aria-label="Ops">
          <span className="ops-rail-group">Operação</span>
          <button type="button" className="ops-rail-item active" aria-current="page">
            <Building2 size={16} />
            Empresas
          </button>
        </nav>

        <div className="ops-rail-foot">
          <div className="ops-rail-user">
            <div className="ops-rail-avatar" aria-hidden="true">
              {usuario?.nome?.charAt(0).toUpperCase() ?? 'O'}
            </div>
            <div className="ops-rail-user-text">
              <strong>{usuario?.nome}</strong>
              <span>Platform</span>
            </div>
            <button
              type="button"
              className="btn-icon sm quiet"
              onClick={toggle}
              aria-label="Alternar tema"
              title="Alternar tema"
            >
              {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            </button>
            <button
              type="button"
              className="btn-icon sm quiet"
              onClick={() => {
                logout()
                navigate('/ops/login')
              }}
              aria-label="Sair"
              title="Sair"
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>

      <main className="ops-main">{children}</main>
    </div>
  )
}
