import { type ReactNode } from 'react'
import { AppWindow, Brush, FlaskConical, HardDrive, MemoryStick, Power } from 'lucide-react' // phealth: group icons
import { useSearchTab } from '../search/tabs'
import { Page, PageHeader, SubNavViews, type SubView } from '../components/ds' // phealth
import { CleanerTool } from './ToolsCleaner'
import { LaunchersCard } from './ToolsLaunchers'
import { MemoryTool } from './ToolsMemory'
import { SpaceTool } from './ToolsSpace'
import { StartupTool } from './ToolsStartup' // extras
import { SafeRunTool } from './ToolsSafeRun' // saferun
import { useT } from '../i18n'
import './tools.css'

type Tab = 'cleaner' | 'space' | 'memory' | 'startup' | 'saferun' | 'launchers' // extras: 'startup'; saferun; phealth: 'launchers'

const TABS: readonly Tab[] = ['cleaner', 'space', 'memory', 'startup', 'saferun', 'launchers'] // extras: 'startup'; saferun; phealth: 'launchers'

// phealth: the tools as groups of a sub-navigation (the tab ids stay, so the Doctor's links still open them)
export function ToolsPage(): ReactNode {
  const t = useT()
  const [tab, setTab] = useSearchTab<Tab>('tools', TABS, 'cleaner')
  const views: SubView[] = [
    { id: 'cleaner', label: t('tools.tab.cleaner'), sub: t('phealth.tools.view.cleanerSub'), icon: Brush, content: <CleanerTool /> },
    { id: 'space', label: t('tools.tab.space'), sub: t('phealth.tools.view.spaceSub'), icon: HardDrive, content: <SpaceTool onOpenCleaner={() => setTab('cleaner')} /> }, // storagechat
    { id: 'memory', label: t('tools.tab.memory'), sub: t('phealth.tools.view.memorySub'), icon: MemoryStick, content: <MemoryTool active={tab === 'memory'} /> },
    { id: 'startup', label: t('tools.tab.startup'), sub: t('phealth.tools.view.startupSub'), icon: Power, content: <StartupTool active={tab === 'startup'} /> }, // extras
    { id: 'saferun', label: t('tools.tab.saferun'), sub: t('phealth.tools.view.saferunSub'), icon: FlaskConical, content: <SafeRunTool active={tab === 'saferun'} /> }, // saferun
    { id: 'launchers', label: t('phealth.tools.view.launchers'), sub: t('phealth.tools.view.launchersSub'), icon: AppWindow, content: <LaunchersCard /> }
  ]
  return (
    <Page>
      <PageHeader title={t('tools.title')} description={t('phealth.tools.sub')} />
      <SubNavViews page="tools" label={t('phealth.tools.nav')} views={views} initial="cleaner" />
    </Page>
  )
}
