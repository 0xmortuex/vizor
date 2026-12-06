// Screenshots of the crosshair share codes and library (docs/CROSSHAIR-LIBRARY.md).
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder,
//    like scripts/foundation-screenshots.mjs. Never touches the installed profile.
//  - Closes the app it started, by its PID.
// Run: node scripts/f-xhaircode-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-xhaircode-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))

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
  const call = (channel, ...args) => win.evaluate(([c, a]) => globalThis.vizor.invoke(c, ...a), [channel, args])
  const set = async (patch) => {
    await call('settings:update', patch)
    await sleep(700)
  }
  const shot = async (name) => {
    await sleep(600)
    await win.screenshot({ path: path.join(outDir, `f-xhaircode-${name}.png`) })
    console.log('saved', name)
  }

  // two saved crosshairs, made from built-in presets through the live IPC path
  const list = await call('crosshair:list')
  const stock = list.filter((e) => e.stock)
  await call('crosshair:save', { id: 'user-green-cross', name: 'Green cross', spec: { ...stock[0].spec, color: '#22dd66' } })
  await call('crosshair:save', { id: 'user-pink-ring', name: 'Pink ring', spec: { ...stock[3].spec, color: '#ff4fa8' } })
  const code = await call('crosshair:encode', stock[5].spec)

  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', theme: 'warm-stone', uiStyle: 'soft' })
  await win.locator('.nav-item', { hasText: 'Crosshair' }).first().click()
  await sleep(1200)
  await win.locator('[data-search-id="p.display.crosshair.presetlibrary.crosshair.lib.title"]').scrollIntoViewIfNeeded()
  await shot('basic-library')

  await win.locator('#xh-import').fill(code)
  await win.getByRole('button', { name: 'Read the code', exact: true }).click()
  await win.waitForSelector('.xc-decoded', { timeout: 5000 })
  await win.locator('.xc-decoded').scrollIntoViewIfNeeded()
  await shot('basic-decoded')

  await win.locator('#xh-import').fill(code.replace('VIZOR-XH1-', 'VIZOR-XH2-'))
  await win.getByRole('button', { name: 'Read the code', exact: true }).click()
  await win.waitForSelector('#xh-import-err', { timeout: 5000 })
  await win.locator('#xh-import-err').scrollIntoViewIfNeeded()
  await shot('basic-newer-version')

  await win.locator('#xh-import').fill(`${code.slice(0, -3)}zzz`)
  await win.getByRole('button', { name: 'Read the code', exact: true }).click()
  await sleep(500)
  await win.locator('#xh-import-err').scrollIntoViewIfNeeded()
  await shot('basic-garbled')

  await set({ uiLevel: 'advanced', uiDebug: true })
  await win.locator('#xh-import').fill(code)
  await win.getByRole('button', { name: 'Read the code', exact: true }).click()
  await win.waitForSelector('.xc-decoded pre', { timeout: 5000 })
  await win.locator('.xc-decoded pre').scrollIntoViewIfNeeded()
  await shot('debug-json')

  await set({ theme: 'light', uiStyle: 'hud', uiLevel: 'advanced', uiDebug: false })
  await win.locator('[data-search-id="p.display.crosshair.presetlibrary.crosshair.lib.title"]').scrollIntoViewIfNeeded()
  await shot('advanced-light-hud')
} finally {
  await app.close().catch((e) => console.error('close failed:', e.message))
  await sleep(1500)
  if (pid !== undefined && isAlive(pid)) {
    console.log('app still running, stopping PID', pid)
    process.kill(pid)
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
