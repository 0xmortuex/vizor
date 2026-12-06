// Screenshots of the Network page in Basic and in Advanced + Debug, dark and light, in safe mode.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder,
//    like scripts/foundation-screenshots.mjs. A made-up DNS snapshot in that folder makes the page show
//    Restore DNS ("Vizor changed your DNS"); nothing is pressed, nothing on the PC changes.
// Run: node scripts/netbasic-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-netbasic-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))
fs.writeFileSync(path.join(dataDir, 'dns-snapshot.json'), JSON.stringify({ takenAt: '2026-12-01T18:30:00.000Z', adapters: [] }))

const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir }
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
  const set = async (patch) => {
    await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
    await sleep(700)
  }
  const shot = async (name) => {
    await sleep(500)
    await win.screenshot({ path: path.join(outDir, `netbasic-${name}.png`) })
    console.log('saved', name)
  }

  for (const theme of ['dark', 'light']) {
    await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'en', theme })
    await win.locator('.nav-item', { hasText: 'Network' }).first().click()
    await sleep(6000) // a few ping samples
    await shot(`basic-${theme}`)
    await set({ uiLevel: 'advanced', uiDebug: true })
    await win.mouse.move(900, 880)
    await sleep(3000)
    await shot(`advanced-debug-${theme}`)
    await win.locator('.netbasic-raw').first().scrollIntoViewIfNeeded()
    await shot(`advanced-debug-raw-${theme}`)
    await win.locator('.page-head').first().scrollIntoViewIfNeeded()
  }
  await set({ uiLevel: 'basic', uiDebug: false, language: 'tr', theme: 'dark' })
  await win.waitForSelector('.netbasic-using', { timeout: 30000 })
  await shot('basic-tr')
} finally {
  // The window may only hide to the tray: give close() a moment, then stop the process by its PID.
  await Promise.race([app.close().catch((e) => console.error('close failed:', e.message)), sleep(8000)])
  await sleep(1500)
  if (pid !== undefined && isAlive(pid)) {
    console.log('app still running, stopping PID', pid)
    process.kill(pid)
    await sleep(2000) // let Windows release the data folder
  }
  fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 })
}
