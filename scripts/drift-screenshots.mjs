// drift: screenshots of the "Tweaks Windows undid" card in Doctor (Basic and Advanced + Debug, three looks,
// English and Turkish), the outcome after "Re-apply all" (one re-applied, one failed) and the card when all is fine.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder.
//  - VIZOR_RESTORE_FIXTURE=1 + VIZOR_DRIFT_FIXTURE=1: the made-up History, a made-up PC where "Windows" undid the
//    persistent tweaks, and a made-up Windows update. Nothing on this PC is read for a tweak or changed.
//  - VIZOR_DRIFT_NO_AUTO=1: no check by itself; the script checks with drift:check.
//  - Closes the app it started, by its PID.
// Run: node scripts/drift-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-drift-shots-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))

const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir, VIZOR_RESTORE_FIXTURE: '1', VIZOR_DRIFT_FIXTURE: '1', VIZOR_DRIFT_NO_AUTO: '1', VIZOR_AUTOBACKUP_NO_AUTO: '1' }
delete env.ELECTRON_RENDERER_URL
const app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [root], env, cwd: root })
const pid = app.process().pid
console.log('started app, PID', pid)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const isAlive = (p) => {
  try {
    process.kill(p, 0)
    return true
  } catch {
    return false
  }
}

try {
  const win = await app.firstWindow()
  await win.setViewportSize({ width: 1440, height: 1800 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(3000)
  const invoke = (channel, ...args) => win.evaluate(([c, a]) => globalThis.vizor.invoke(c, ...a), [channel, args])
  const set = async (patch) => {
    await invoke('settings:update', patch)
    await sleep(700)
  }
  await invoke('drift:check')

  const openDoctor = async () => {
    await win.locator('.nav-item[data-nav="dashboard"]').click()
    await sleep(500)
    await win.locator('.nav-item[data-nav="doctor"]').click()
    await sleep(1500)
  }
  const card = () => win.locator('[data-search-id="drift.card"]')
  const shot = async (name) => {
    await card().scrollIntoViewIfNeeded()
    await sleep(500)
    await card().screenshot({ path: path.join(outDir, `drift-${name}.png`) })
    console.log('saved', name)
  }
  const openDetails = async () => {
    for (const s of await win.locator('.drift-more summary').all()) await s.click()
    await sleep(300)
  }

  for (const [theme, lang] of [
    ['warm-stone', 'en'],
    ['light', 'en'],
    ['dark', 'tr']
  ]) {
    await set({ theme, language: lang, uiLevel: 'basic', uiDebug: false, navLayout: 'grouped' })
    await openDoctor()
    await shot(`basic-${theme}-${lang}`)
    await set({ uiLevel: 'advanced', uiDebug: true })
    await openDoctor()
    await openDetails()
    await shot(`advanced-debug-${theme}-${lang}`)
  }

  // "Re-apply all": the start-up one and the registry one come back, the DNS one fails (no admin helper).
  await set({ theme: 'warm-stone', language: 'en', uiLevel: 'basic', uiDebug: false })
  await openDoctor()
  await card().locator('button.primary').click()
  await sleep(2000)
  await shot('after-reapply')

  // "Stop tracking this one" on the DNS one, then "Check now": nothing left to re-apply.
  await card().getByRole('button', { name: /Stop tracking/ }).first().click()
  await sleep(1500)
  await card().getByRole('button', { name: 'Check now' }).click()
  await sleep(1500)
  await shot('all-fine')
} finally {
  await app.close().catch((e) => console.error('close failed:', e.message))
  await sleep(1500)
  if (pid !== undefined && isAlive(pid)) {
    console.log('app still running, stopping PID', pid)
    process.kill(pid)
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
