// Verify that registered page destinations exist in the isolated safe-mode interface.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)
const ts = require('typescript')
function catalog(area) {
  const text = fs.readFileSync(path.join(root, `src/shared/i18n/en/${area}.ts`), 'utf8')
  const exports = {}
  new Function('exports', ts.transpileModule(text, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText)(exports)
  return exports[area]
}
const defs = ['play', 'perf', 'display', 'sound', 'devices', 'settings'].flatMap((group) => {
  const text = fs.readFileSync(path.join(root, `src/renderer/src/search/entries-${group}.ts`), 'utf8')
  return JSON.parse(text.slice(text.indexOf('registerSearch(') + 15, text.lastIndexOf(')')))
})
const titles = { dashboard: 'Dashboard', games: 'Games', library: 'Library', boost: 'Game boost', network: 'Network', bypass: 'Bypass', screen: 'Screen', overlay: 'Overlay', crosshair: 'Crosshair', gamma: 'Gamma light', audio: 'Audio', battery: 'Battery', doctor: 'Doctor', tools: 'Tools', sessions: 'Sessions', settings: 'Settings' }
const tabs = { network: catalog('network'), tools: catalog('tools'), screen: catalog('screen'), doctor: catalog('doctor') }
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-search-check-'))
if (!path.resolve(dataDir).startsWith(path.join(os.tmpdir(), 'vizor-search-check-'))) throw new Error('Unexpected temporary data directory')
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts/demo-data.json'), 'utf8'))
Object.assign(demo.settings, { language: 'en', uiLevel: 'advanced', uiDebug: true, navLayout: 'grouped', startMinimized: false })
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo))
const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir }
delete env.ELECTRON_RENDERER_URL
const app = await electron.launch({ executablePath: path.join(root, 'node_modules/electron/dist/electron.exe'), args: [root, '--disable-gpu'], cwd: root, env })
try {
  const win = await app.firstWindow()
  await win.waitForSelector('.nav-item')
  const groups = Map.groupBy(defs, (d) => `${d.page}:${d.audioTab ?? d.tab ?? ''}`)
  const missing = []
  for (const entries of groups.values()) {
    const def = entries[0]
    await win.locator('.nav-item').filter({ hasText: new RegExp(`^${titles[def.page]}$`) }).click()
    const tab = def.audioTab ?? def.tab
    if (tab && def.page === 'games') {
      // planc step 3: a game's page (the list's Open button); the page may already be open from an earlier group
      const open = win.locator('.game-row-open').first()
      if (await open.count()) await open.click()
    } else if (tab && def.page === 'audio') {
      // planc step 4: the Audio side list; an entry's audioTab is its view id ("mixer" was App volumes)
      await win.locator(`.audio-views .subnav-item[data-view="${tab === 'mixer' ? 'volumes' : tab}"]`).first().click()
    } else if (tab) {
      let label
      if (def.page === 'screen') label = tabs.screen[tab === 'resolution' ? 'res.title' : 'filter.title']
      else if (def.page === 'doctor') label = tabs.doctor[`page.${tab}`]
      else label = tabs[def.page][`tab.${tab}`]
      if (!label) throw new Error(`No label for ${def.page}:${tab}`)
      const section = def.page === 'network' ? '.netq-tabs' : def.page === 'tools' ? '.page-head' : '.page'
      await win.locator(section).getByRole('button', { name: label, exact: true }).first().click()
    }
    await win.waitForTimeout(1800)
    for (const entry of entries) {
      if (!entry.anchor) continue
      if (await win.locator(`[data-search-id="${entry.anchor}"]`).count() === 0) missing.push({ id: entry.id, page: entry.page, tab, anchor: entry.anchor })
    }
  }
  if (missing.length) throw new Error(`Search destinations absent from the UI:\n${JSON.stringify(missing, null, 2)}`)
  console.log(`Verified ${defs.length} page search destinations`)
} finally {
  await app.close()
  fs.rmSync(dataDir, { recursive: true, force: true })
}
