// Screenshots of the voice changer's Debug card with the live latency (Audio page, Voice changer tab) in safe mode.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 (the fake voice engine, no audio
//    device is opened) and a throwaway data folder, like scripts/f-vfxpresets-screenshots.mjs.
//  - Debug card stopped, then running (the fake engine reports engine 1.2.0's numbers), dark and light.
//  - Closes the app it started, by its PID.
// Run: node scripts/g-vfxlat-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-vfxlat-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))

const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir }
delete env.ELECTRON_RENDERER_URL
const app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [root, '--disable-gpu'], env, cwd: root })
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
const errors = []

try {
  const win = await app.firstWindow()
  win.on('pageerror', (e) => errors.push(e.message))
  await win.setViewportSize({ width: 1440, height: 1000 })
  await win.waitForSelector('.nav-item', { timeout: 30000 })
  await sleep(2000)
  const invoke = async (channel, ...args) => {
    await win.evaluate(([c, a]) => globalThis.vizor.invoke(c, ...a), [channel, args])
    await sleep(700)
  }
  const openTab = async () => {
    await win.locator('.nav-item').filter({ hasText: /^Audio$/ }).click()
    await sleep(800)
    await win.locator('.audio-tabs').getByRole('button', { name: 'Voice changer', exact: true }).click()
    await win.locator('.vfx-presets').waitFor({ timeout: 20000 })
    await sleep(1200)
  }
  const shot = async (name) => {
    await win.locator('[data-search-id="audio.vfx.debug"]').first().scrollIntoViewIfNeeded()
    await sleep(2000) // the card reads the engine's numbers every second
    if (errors.length) throw new Error(errors.join('\n'))
    await win.screenshot({ path: path.join(outDir, `vfxlat-${name}.png`), animations: 'disabled' })
    console.log('saved', name)
  }

  await invoke('settings:update', { theme: 'warm-stone', uiStyle: 'soft', uiSize: 'normal', uiLevel: 'advanced', uiDebug: true, navLayout: 'grouped' })
  await openTab()
  await shot('debug-stopped')

  await invoke('voicefx:set', { inputName: 'Microphone (Fake USB Mic)' })
  await invoke('voicefx:start')
  await openTab()
  await shot('debug-live')

  await invoke('settings:update', { theme: 'light-blue' })
  await openTab()
  await shot('debug-live-light')
  await invoke('voicefx:stop')
} finally {
  await app.close().catch((e) => console.error('close failed:', e.message))
  await sleep(1500)
  if (pid !== undefined && isAlive(pid)) {
    console.log('app still running, stopping PID', pid)
    process.kill(pid)
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
