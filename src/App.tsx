import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
} from 'react-router-dom'
import { lazy, Suspense, type ReactNode } from 'react'
import { EmpresaInativaModal } from './components/EmpresaInativaModal'
import { Layout } from './components/Layout'
import { LoadingScreen } from './components/LoadingScreen'
import { ToastProvider } from './components/ui/Toast'
import { AppProvider, useApp } from './context/AppContext'
import { ThemeProvider } from './context/ThemeContext'
import { TourProvider } from './tour/TourContext'
import { Analise } from './pages/Analise'
import { AnaliseVendas } from './pages/AnaliseVendas'
import { Clientes } from './pages/Clientes'
import { Conta } from './pages/Conta'
import { ContaConfirmada } from './pages/ContaConfirmada'
import { CriarConta } from './pages/CriarConta'
import { DefinirSenha } from './pages/DefinirSenha'
import { DespesasFixas } from './pages/DespesasFixas'
import { Estoque } from './pages/Estoque'
import { Equipe } from './pages/Equipe'
import { Home } from './pages/Home'
import { Lancamentos } from './pages/Lancamentos'
import { LinhaTempoCaixa } from './pages/LinhaTempoCaixa'
import { BoasVindas } from './pages/BoasVindas'
import { Landing } from './pages/Landing'
import { Login } from './pages/Login'
import { Onboarding } from './pages/Onboarding'
import { OpsEmpresas } from './pages/ops/OpsEmpresas'
import { OpsLayout } from './pages/ops/OpsLayout'
import { OpsLogin } from './pages/ops/OpsLogin'
import {
  onboardingAcabouDeConcluir,
  ROTA_APOS_ONBOARDING,
} from './utils/onboarding'
import {
  clearQueuedWelcome,
  hasQueuedWelcome,
  hasSeenWelcome,
} from './utils/welcome'

/** Mostruário do design system: só existe em desenvolvimento. */
const DesignSpecimen = import.meta.env.DEV
  ? lazy(() =>
      import('./dev/DesignSpecimen').then((m) => ({ default: m.DesignSpecimen })),
    )
  : null

function PrivateRoute({
  children,
  allow,
}: {
  children: ReactNode
  allow?: boolean
}) {
  const { usuario, bootstrapping, isPlatform, empresaBloqueada } = useApp()
  if (bootstrapping) return null
  if (!usuario) return <Navigate to="/login" replace />
  if (isPlatform) return <Navigate to="/ops" replace />
  if (empresaBloqueada) {
    return <EmpresaInativaModal />
  }
  if (usuario.deveTrocarSenha) {
    return <Navigate to="/definir-senha" replace />
  }
  if (usuario.onboardingPendente) {
    return <Navigate to="/configurar" replace />
  }
  if (hasQueuedWelcome() && !hasSeenWelcome(usuario.id)) {
    return <Navigate to="/boas-vindas" replace />
  }
  if (allow === false) return <Navigate to="/home" replace />
  return <Layout>{children}</Layout>
}

function BoasVindasRoute() {
  const { usuario, bootstrapping, isPlatform, empresaBloqueada } = useApp()
  if (bootstrapping) return null
  if (!usuario) return <Navigate to="/login" replace />
  if (isPlatform) return <Navigate to="/ops" replace />
  if (empresaBloqueada) return <EmpresaInativaModal />
  if (usuario.deveTrocarSenha) {
    return <Navigate to="/definir-senha" replace />
  }
  if (usuario.onboardingPendente) {
    return <Navigate to="/configurar" replace />
  }
  if (!hasQueuedWelcome() && hasSeenWelcome(usuario.id)) {
    return <Navigate to="/home" replace />
  }
  return <BoasVindas />
}

/** Assistente de primeiro acesso do Diretor: substitui as boas-vindas. */
function OnboardingRoute() {
  const { usuario, bootstrapping, isPlatform, empresaBloqueada } = useApp()
  if (bootstrapping) return null
  if (!usuario) return <Navigate to="/login" replace />
  if (isPlatform) return <Navigate to="/ops" replace />
  if (empresaBloqueada) return <EmpresaInativaModal />
  if (usuario.deveTrocarSenha) {
    return <Navigate to="/definir-senha" replace />
  }
  if (!usuario.onboardingPendente) {
    const destino = onboardingAcabouDeConcluir()
      ? ROTA_APOS_ONBOARDING
      : '/home'
    return <Navigate to={destino} replace />
  }
  // O assistente já dá as boas-vindas: a tela antiga não volta depois.
  clearQueuedWelcome()
  return <Onboarding />
}

function OpsRoute({ children }: { children: ReactNode }) {
  const { usuario, bootstrapping, isPlatform } = useApp()
  if (bootstrapping) return null
  if (!usuario) return <Navigate to="/ops/login" replace />
  if (!isPlatform) return <Navigate to="/home" replace />
  return <OpsLayout>{children}</OpsLayout>
}

function PublicOnly({ children }: { children: ReactNode }) {
  const { usuario, bootstrapping, isPlatform, empresaBloqueada } = useApp()
  if (bootstrapping) return null
  if (usuario) {
    if (isPlatform) return <Navigate to="/ops" replace />
    if (empresaBloqueada) return <EmpresaInativaModal />
    if (usuario.deveTrocarSenha) {
      return <Navigate to="/definir-senha" replace />
    }
    if (usuario.onboardingPendente) {
      return <Navigate to="/configurar" replace />
    }
    return <Navigate to="/home" replace />
  }
  return <>{children}</>
}

function AppRoutes() {
  const {
    podeOperar,
    podeClientes,
    podeAnalisar,
    podeGestaoFinanceira,
    podeGestaoEquipe,
    podeEstoque,
    podeVerCaixa,
    recuperandoSenha,
  } = useApp()
  const { pathname } = useLocation()

  // Link de "esqueci minha senha": a sessão já está aberta, mas a pessoa
  // precisa escolher a senha nova antes de qualquer outra tela.
  if (recuperandoSenha && pathname !== '/definir-senha') {
    return <Navigate to="/definir-senha" replace />
  }

  return (
    <>
      <LoadingScreen />
      <Routes>
        <Route
          path="/"
          element={
            <PublicOnly>
              <Landing />
            </PublicOnly>
          }
        />
        <Route
          path="/criar-conta"
          element={
            <PublicOnly>
              <CriarConta />
            </PublicOnly>
          }
        />
        <Route
          path="/login"
          element={
            <PublicOnly>
              <Login />
            </PublicOnly>
          }
        />
        <Route path="/definir-senha" element={<DefinirSenha />} />
        <Route path="/conta-confirmada" element={<ContaConfirmada />} />
        {/* Endereço antigo (senha temporária). */}
        <Route
          path="/primeiro-acesso"
          element={<Navigate to="/definir-senha" replace />}
        />
        <Route path="/boas-vindas" element={<BoasVindasRoute />} />
        <Route path="/configurar" element={<OnboardingRoute />} />
        <Route
          path="/ops/login"
          element={
            <PublicOnly>
              <OpsLogin />
            </PublicOnly>
          }
        />
        <Route
          path="/ops"
          element={
            <OpsRoute>
              <OpsEmpresas />
            </OpsRoute>
          }
        />
        <Route
          path="/home"
          element={
            <PrivateRoute>
              <Home />
            </PrivateRoute>
          }
        />
        <Route
          path="/analise"
          element={
            <PrivateRoute allow={podeAnalisar}>
              <Analise />
            </PrivateRoute>
          }
        />
        <Route
          path="/analise-vendas"
          element={
            <PrivateRoute allow={podeAnalisar}>
              <AnaliseVendas />
            </PrivateRoute>
          }
        />
        <Route
          path="/caixa/linha-do-tempo"
          element={
            <PrivateRoute allow={podeVerCaixa}>
              <LinhaTempoCaixa />
            </PrivateRoute>
          }
        />
        <Route
          path="/lancamentos"
          element={
            <PrivateRoute allow={podeOperar}>
              <Lancamentos />
            </PrivateRoute>
          }
        />
        <Route
          path="/conta"
          element={
            <PrivateRoute>
              <Conta />
            </PrivateRoute>
          }
        />
        <Route
          path="/equipe"
          element={
            <PrivateRoute allow={podeGestaoEquipe}>
              <Equipe />
            </PrivateRoute>
          }
        />
        <Route
          path="/despesas"
          element={
            <PrivateRoute allow={podeGestaoFinanceira}>
              <DespesasFixas />
            </PrivateRoute>
          }
        />
        <Route
          path="/estoque"
          element={
            <PrivateRoute allow={podeEstoque}>
              <Estoque />
            </PrivateRoute>
          }
        />
        <Route
          path="/clientes"
          element={
            <PrivateRoute allow={podeClientes}>
              <Clientes />
            </PrivateRoute>
          }
        />
        {/* Rotas só de desenvolvimento, para revisar telas sem sessão. */}
        {DesignSpecimen && (
          <Route path="/__ds/boas-vindas" element={<BoasVindas />} />
        )}
        {DesignSpecimen && (
          <Route path="/__ds/configurar" element={<Onboarding />} />
        )}
        {DesignSpecimen && (
          <Route
            path="/__ds/ops"
            element={
              <OpsLayout>
                <OpsEmpresas />
              </OpsLayout>
            }
          />
        )}
        {DesignSpecimen && (
          <Route
            path="/__ds"
            element={
              <Layout>
                <Suspense fallback={null}>
                  <DesignSpecimen />
                </Suspense>
              </Layout>
            }
          />
        )}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  )
}

export default function App() {
  return (
    <ThemeProvider>
      <AppProvider>
        <BrowserRouter>
          <TourProvider>
            <ToastProvider>
              <AppRoutes />
            </ToastProvider>
          </TourProvider>
        </BrowserRouter>
      </AppProvider>
    </ThemeProvider>
  )
}
