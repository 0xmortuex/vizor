import { StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import { AppProvider, useApp } from './state'
import { ShellFrame } from './components/Shell'
import { groupOf } from '../../shared/nav' // option C: the page's group colours its row icons
import { WizardBanner, WizardProvider } from './components/Wizard' // the setup wizard (it replaced the tour)
import { UpdateBar } from './pages/updates/UpdateBar'
import './search' // the search registry with every page's entries
import { Spinner, Toasts } from './components/ui'
import { installEditShortcuts } from './edit-shortcuts'
import { I18nProvider, useT } from './i18n'
import { Dashboard } from './pages/Dashboard'
import { BypassPage } from './pages/Bypass'
import { BoostPage } from './pages/Boost'
import { NetworkPage } from './pages/Network'
import { OverlayPage } from './pages/Overlay'
import { CrosshairPage } from './pages/Crosshair'
import { GammaPage } from './pages/Gamma'
import { GamesPage } from './pages/Games'
import { LibraryPage } from './pages/Library'
import { SettingsPage } from './pages/Settings'
import { ToolsPage } from './pages/Tools' // tools: import
import { DoctorPage } from './pages/Doctor' // doctor: import
import { AudioPage } from './pages/Audio' // audio: the microphone and the soundboard
// sessions: begin
import { SessionsPage } from './pages/Sessions'
// sessions: end
import { BatteryPage } from './pages/Battery' // battery: import
import { ScreenPage } from './pages/Screen' // screen: import
import { SnowLayer } from './snow/SnowLayer' // pivotlook: snow in the main window

function Page(): ReactNode {
  const { page } = useApp()
  switch (page) {
    case 'dashboard':
      return <Dashboard />
    case 'bypass':
      return <BypassPage />
    case 'boost':
      return <BoostPage />
    case 'network':
      return <NetworkPage />
    case 'overlay':
      return <OverlayPage />
    case 'crosshair':
      return <CrosshairPage />
    case 'gamma':
      return <GammaPage />
    case 'games':
      return <GamesPage />
    case 'library':
      return <LibraryPage />
    // audio: begin ('microphone' and 'sounds' are aliases of this page; see state.tsx)
    case 'audio':
    case 'microphone':
    case 'sounds':
      return <AudioPage />
    // audio: end
    case 'settings':
      return <SettingsPage />
    // tools: begin
    case 'tools':
      return <ToolsPage />
    // tools: end
    // doctor: begin
    case 'doctor':
      return <DoctorPage />
    // doctor: end
    // sessions: begin
    case 'sessions':
      return <SessionsPage />
    // sessions: end
    // battery: begin
    case 'battery':
      return <BatteryPage />
    // battery: end
    case 'screen':
      return <ScreenPage />
  }
}

function App(): ReactNode {
  const { page } = useApp()
  return (
    <WizardProvider>
      <ShellFrame>
        <main className="content" id="main" tabIndex={-1} key={page} data-tint={groupOf(page)?.id ?? 'settings'}>
          <WizardBanner />
          <UpdateBar />
          <Page />
        </main>
        <Toasts />
        <SnowLayer /> {/* pivotlook */}
      </ShellFrame>
    </WizardProvider>
  )
}

installEditShortcuts(window)

const root = document.getElementById('root')
if (!root) throw new Error('#root missing')
function Loading(): ReactNode {
  const t = useT()
  return (
    <div style={{ display: 'grid', placeItems: 'center', height: '100%' }}>
      <Spinner label={t('common.loading')} />
    </div>
  )
}

createRoot(root).render(
  <StrictMode>
    <I18nProvider>
      <AppProvider>{(ready) => (ready ? <App /> : <Loading />)}</AppProvider>
    </I18nProvider>
  </StrictMode>
)
