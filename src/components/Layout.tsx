import {
  BarChart3,
  Boxes,
  ChevronRight,
  History,
  House,
  LogOut,
  Menu,
  Moon,
  PlusCircle,
  Receipt,
  ScanSearch,
  Settings,
  Sun,
  UserCog,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import { useTheme } from '../context/ThemeContext'
import { planoLabel } from '../lib/plan'
import { onTourAction } from '../tour/events'
import type { Cargo } from '../types'
import { AiChat } from './AiChat'
import { AppVersion } from './AppVersion'
import { BrandLogo } from './BrandLogo'
import { GuidedTour } from './GuidedTour'
import { SaldoInicialPopup } from './SaldoInicialPopup'
import { TrialBanner } from './TrialBanner'

/** Título e módulo de cada rota: alimentam o breadcrumb da topbar. */
const ROUTES: Record<string, { title: string; group: string }> = {
  '/home': { title: 'Início', group: 'Visão geral' },
  '/analise': { title: 'Análise financeira', group: 'Análise' },
  '/analise-vendas': { title: 'Análise de vendas', group: 'Análise' },
  '/caixa/linha-do-tempo': { title: 'Linha do tempo do caixa', group: 'Análise' },
  '/lancamentos': { title: 'Lançamentos', group: 'Operação' },
  '/clientes': { title: 'Clientes', group: 'Operação' },
  '/estoque': { title: 'Estoque', group: 'Operação' },
  '/despesas': { title: 'Despesas fixas', group: 'Gestão' },
  '/equipe': { title: 'Equipe', group: 'Gestão' },
  '/conta': { title: 'Configurações da conta', group: 'Conta' },
}

const NAV_TOUR: Record<string, string> = {
  '/home': 'nav-home',
  '/analise': 'nav-analise',
  '/analise-vendas': 'nav-analise-vendas',
  '/caixa/linha-do-tempo': 'nav-linha-tempo-caixa',
  '/lancamentos': 'nav-lancamentos',
  '/despesas': 'nav-despesas',
  '/clientes': 'nav-clientes',
  '/estoque': 'nav-estoque',
  '/equipe': 'nav-equipe',
}

const CARGO_LABEL: Record<Cargo, string> = {
  ADM: 'Administrativo',
  DIRETOR: 'Diretoria',
  SOCIO: 'Sócio',
  VENDAS: 'Vendas',
  PLATFORM: 'Platform Ops',
}

type NavItem = { path: string; label: string; icon: LucideIcon; badge?: string }
type NavGroup = { label: string; items: NavItem[] }

function iniciais(nome: string | undefined) {
  const partes = (nome ?? '').trim().split(/\s+/).filter(Boolean)
  if (partes.length === 0) return 'U'
  const primeira = partes[0].charAt(0)
  const ultima = partes.length > 1 ? partes[partes.length - 1].charAt(0) : ''
  return (primeira + ultima).toUpperCase()
}

export function Layout({ children }: { children: ReactNode }) {
  const {
    usuario,
    logout,
    navigateWithLoading,
    podeOperar,
    podeClientes,
    podeAnalisar,
    podeGestaoFinanceira,
    podeGestaoEquipe,
    podeEstoque,
    podeVerCaixa,
  } = useApp()
  const { theme, toggle } = useTheme()
  const location = useLocation()
  const navigate = useNavigate()
  const [menuOpen, setMenuOpen] = useState(false)
  const navRef = useRef<HTMLElement>(null)
  const [indicator, setIndicator] = useState<{ top: number; height: number } | null>(
    null,
  )

  // As regras de acesso são as mesmas de antes; um grupo vazio não aparece.
  const groups = useMemo<NavGroup[]>(() => {
    const visao: NavItem[] = [{ path: '/home', label: 'Início', icon: House }]
    const analise: NavItem[] = []
    const operacao: NavItem[] = []
    const gestao: NavItem[] = []
    if (podeAnalisar) {
      analise.push(
        { path: '/analise', label: 'Análise financeira', icon: BarChart3 },
        {
          path: '/analise-vendas',
          label: 'Análise de vendas',
          icon: ScanSearch,
          badge: 'Novo',
        },
      )
    }
    if (podeVerCaixa) {
      analise.push({
        path: '/caixa/linha-do-tempo',
        label: 'Linha do tempo do caixa',
        icon: History,
        badge: 'Novo',
      })
    }
    if (podeOperar) {
      operacao.push({ path: '/lancamentos', label: 'Lançamentos', icon: PlusCircle })
    }
    if (podeEstoque) {
      operacao.push({
        path: '/estoque',
        label: 'Estoque',
        icon: Boxes,
        badge: 'Novo',
      })
    }
    if (podeClientes) {
      operacao.push({ path: '/clientes', label: 'Clientes', icon: Users })
    }
    if (podeGestaoFinanceira) {
      gestao.push({ path: '/despesas', label: 'Despesas fixas', icon: Receipt })
    }
    if (podeGestaoEquipe) {
      gestao.push({ path: '/equipe', label: 'Equipe', icon: UserCog })
    }
    return [
      { label: 'Visão geral', items: visao },
      { label: 'Análise', items: analise },
      { label: 'Operação', items: operacao },
      { label: 'Gestão', items: gestao },
    ].filter((g) => g.items.length > 0)
  }, [
    podeOperar,
    podeClientes,
    podeAnalisar,
    podeGestaoFinanceira,
    podeGestaoEquipe,
    podeEstoque,
    podeVerCaixa,
  ])

  useEffect(() => {
    return onTourAction((action) => {
      if (action === 'open-sidebar') setMenuOpen(true)
      if (action === 'close-sidebar') setMenuOpen(false)
    })
  }, [])

  // Indicador de seção: uma barra só, que desliza até o item ativo.
  const medirIndicador = useCallback(() => {
    const nav = navRef.current
    if (!nav) return
    const ativo = nav.querySelector<HTMLElement>('.nav-item.active')
    if (!ativo) {
      setIndicator(null)
      return
    }
    setIndicator({ top: ativo.offsetTop, height: ativo.offsetHeight })
  }, [])

  useLayoutEffect(() => {
    medirIndicador()
  }, [medirIndicador, location.pathname, groups])

  useEffect(() => {
    window.addEventListener('resize', medirIndicador)
    return () => window.removeEventListener('resize', medirIndicador)
  }, [medirIndicador])

  const go = (path: string) => {
    setMenuOpen(false)
    if (path === location.pathname) return
    navigateWithLoading(() => navigate(path))
  }

  const handleLogout = () => {
    navigateWithLoading(() => {
      logout()
      navigate('/login')
    })
  }

  const rota = ROUTES[location.pathname] ?? ROUTES['/home']
  const empresa =
    usuario?.empresaNome?.trim() ||
    (usuario?.empresaId ? `Empresa ${usuario.empresaId}` : 'Empresa')
  const dia = usuario?.diaInicioPeriodo ?? 1
  const periodo = dia > 1 ? `Mês inicia no dia ${dia}` : 'Mês calendário'

  return (
    <div className="app-shell">
      <div
        className={`sidebar-overlay${menuOpen ? ' visible' : ''}`}
        onClick={() => setMenuOpen(false)}
        aria-hidden="true"
      />

      <aside
        className={`sidebar${menuOpen ? ' open' : ''}`}
        aria-label="Navegação principal"
      >
        <div className="sidebar-brand">
          <BrandLogo variant="full" size="sidebar" />
          <button
            type="button"
            className="btn-icon sm quiet sidebar-close"
            onClick={() => setMenuOpen(false)}
            aria-label="Fechar menu"
            id="close-mobile-menu"
          >
            <X size={16} />
          </button>
        </div>

        <div className="sidebar-org" title={empresa}>
          <span className="sidebar-org-name">{empresa}</span>
          <span className="sidebar-org-meta">
            {usuario?.plano && (
              <span className="sidebar-org-plan">{planoLabel(usuario.plano)}</span>
            )}
            <span>{periodo}</span>
          </span>
        </div>

        <nav className="nav" ref={navRef}>
          <span
            className="nav-indicator"
            aria-hidden="true"
            data-visible={indicator ? 'true' : 'false'}
            style={
              indicator
                ? {
                    transform: `translateY(${indicator.top}px)`,
                    height: indicator.height,
                  }
                : undefined
            }
          />
          {groups.map((group) => (
            <div className="nav-group" key={group.label}>
              <span className="nav-group-label">{group.label}</span>
              {group.items.map(({ path, label, icon: Icon, badge }) => {
                const active = location.pathname === path
                return (
                  <button
                    key={path}
                    type="button"
                    data-tour={NAV_TOUR[path]}
                    className={`nav-item${active ? ' active' : ''}`}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => go(path)}
                  >
                    <Icon size={16} strokeWidth={1.75} />
                    <span className="nav-item-label">{label}</span>
                    {badge && <span className="tag">{badge}</span>}
                  </button>
                )
              })}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="user-card">
            <span className="user-avatar" aria-hidden="true">
              {iniciais(usuario?.nomeCompleto || usuario?.nome)}
            </span>
            <span className="user-card-text">
              <strong>{usuario?.nome}</strong>
              <span title={usuario?.email}>
                {usuario?.cargo ? CARGO_LABEL[usuario.cargo] : usuario?.email}
              </span>
            </span>
            <button
              type="button"
              data-tour="nav-config"
              className={`btn-icon sm quiet${location.pathname === '/conta' ? ' active' : ''}`}
              onClick={() => go('/conta')}
              title="Configurações da conta"
              aria-label="Configurações da conta"
              aria-current={location.pathname === '/conta' ? 'page' : undefined}
            >
              <Settings size={16} strokeWidth={1.75} />
            </button>
            <button
              type="button"
              className="btn-icon sm quiet"
              onClick={handleLogout}
              title="Sair"
              aria-label="Sair"
            >
              <LogOut size={16} strokeWidth={1.75} />
            </button>
          </div>
        </div>
      </aside>

      <div className="main-area">
        <TrialBanner />
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="btn-icon menu-btn"
              onClick={() => setMenuOpen(true)}
              aria-label="Abrir menu"
            >
              <Menu size={18} />
            </button>
            <BrandLogo variant="mark" size="mark" className="mobile-logo" />
            <nav className="crumbs" aria-label="Você está em">
              <span className="crumbs-group">{rota.group}</span>
              <ChevronRight size={14} aria-hidden="true" />
              <span className="crumbs-page" aria-current="page">
                {rota.title}
              </span>
            </nav>
          </div>
          <div className="topbar-actions">
            <AppVersion />
            <button
              type="button"
              className="btn-icon"
              onClick={toggle}
              aria-label="Alternar tema"
              title={theme === 'dark' ? 'Modo claro' : 'Modo escuro'}
            >
              {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            </button>
          </div>
        </header>
        <main className="page-content">{children}</main>
      </div>
      <GuidedTour />
      <SaldoInicialPopup />
      {podeAnalisar && <AiChat />}
    </div>
  )
}
