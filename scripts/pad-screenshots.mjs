// Screenshots of the quick panel's controller settings (pad): the card on the Overlay page in the dark theme, in
// Turkish, at Basic (off, then on) and at Advanced + Debug (status and raw state).
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1, a throwaway data folder seeded with the
//    demo data, and VIZOR_PAD_FAKE=connected (safe mode's test controller in slot 0). No real controller is read.
//  - Closes the app it started, by its PID.
// Run: node scripts/pad-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-pad-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))

const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir, VIZOR_PAD_FAKE: 'connected' }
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
  await win.setViewportSize({ width: 1440, height: 900 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(3000)
  await win.keyboard.press('Escape')
  const invoke = (channel, ...args) => win.evaluate(([c, a]) => globalThis.vizor.invoke(c, ...a), [channel, args])
  const set = async (patch) => {
    await invoke('settings:update', patch)
    await sleep(800)
  }
  const shot = async (name, anchor) => {
    const el = win.locator(`[data-search-id="${anchor}"]`).first()
    await el.scrollIntoViewIfNeeded()
    await sleep(600)
    await win.screenshot({ path: path.join(outDir, `pad-${name}.png`) })
    console.log('saved', name)
  }

  await set({ language: 'tr', uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', theme: 'dark', uiStyle: 'soft' })
  await invoke('quickpanel:set', { enabled: true })
  await win.locator('.nav-item', { hasText: 'Oyun içi gösterge' }).first().click()
  await sleep(1500)
  await shot('card-basic-off', 'quickpanel.pad')

  await invoke('quickpanel:padSet', { enabled: true })
  await sleep(800)
  await shot('card-basic-on', 'quickpanel.pad')

  await set({ uiLevel: 'advanced', uiDebug: true })
  await sleep(800)
  await shot('card-advanced-debug', 'quickpanel.padDebug')

  // The quick panel off: the card says the controller is not read.
  await invoke('quickpanel:set', { enabled: false })
  await sleep(800)
  await shot('card-panel-off', 'quickpanel.pad')
} finally {
  await app.close().catch((e) => console.error('close failed:', e.message))
  await sleep(1500)
  if (pid !== undefined && isAlive(pid)) {
    console.log('app still running, stopping PID', pid)
    process.kill(pid)
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
