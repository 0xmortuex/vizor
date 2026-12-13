// dashwarn: screenshots of the Dashboard readiness card with "Got it", the one line left after it, the card
// shown again with "Show", and the Bypass page's "Start automatically" card (Basic and Advanced, en and tr).
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder.
//    Safe mode never starts or stops the bypass; nothing on this PC is changed.
//  - Closes the app it started, by its PID.
// Run: node scripts/dashwarn-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-dashwarn-shots-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
// No game set up: the readiness card says "Almost ready" in safe mode (which has no other finding to show).
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify({ ...demo, games: [] }, null, 2))

const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir, VIZOR_AUTOBACKUP_NO_AUTO: '1', VIZOR_DRIFT_NO_AUTO: '1' }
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
  const invoke = (channel, ...args) => win.evaluate(([c, a]) => globalThis.vizor.invoke(c, ...a), [channel, args])
  const set = async (patch) => {
    await invoke('settings:update', patch)
    await sleep(700)
  }
  const go = async (page) => {
    await win.locator(`.nav-item[data-nav="${page}"]`).click()
    await sleep(2500)
  }
  const shot = async (name) => {
    await sleep(500)
    await win.screenshot({ path: path.join(outDir, `dashwarn-${name}.png`) })
    console.log('saved', name)
  }

  await set({ theme: 'warm-stone', language: 'en', uiLevel: 'basic', uiDebug: false, navLayout: 'grouped' })
  await go('bypass')
  await go('dashboard')
  await shot('ready-card')
  const gotIt = win.getByTestId('ready-got-it')
  if ((await gotIt.count()) === 0) console.log('no "Got it": the card is Ready in this run')
  else {
    // "Got it" is enabled once the Doctor and the forecasts were read, so the whole picture is kept.
    await win.waitForSelector('[data-testid="ready-got-it"]:not([disabled])', { timeout: 60000 })
    await shot('ready-card-complete')
    await gotIt.click()
    await sleep(1200)
    await shot('ready-folded')
    await go('bypass')
    await go('dashboard')
    await shot('ready-folded-reopened')
    await win.getByTestId('ready-folded').getByRole('button').click()
    await sleep(800)
    await shot('ready-shown-again')
  }

  for (const [theme, lang, level] of [
    ['warm-stone', 'en', 'basic'],
    ['light', 'en', 'advanced'],
    ['dark', 'tr', 'basic']
  ]) {
    await set({ theme, language: lang, uiLevel: level })
    await go('dashboard')
    await go('bypass')
    const card = win.locator('[data-search-id="dashwarn.auto"]')
    await card.scrollIntoViewIfNeeded()
    await sleep(500)
    await card.screenshot({ path: path.join(outDir, `dashwarn-bypass-auto-${level}-${theme}-${lang}.png`) })
    console.log('saved bypass', theme, lang, level)
  }
  await set({ theme: 'warm-stone', language: 'en', uiLevel: 'basic' })
  await go('bypass')
  await shot('bypass-page')
} finally {
  await app.close().catch((e) => console.error('close failed:', e.message))
  await sleep(1500)
  if (pid !== undefined && isAlive(pid)) {
    console.log('app still running, stopping PID', pid)
    process.kill(pid)
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
