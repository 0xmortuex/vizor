/* global document -- used inside win.waitForFunction, which runs in the page */
// Screenshots of the "chosen device missing at Start" notice (micstart) on the Audio page.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder, like
//    scripts/f-devwatch-screenshots.mjs. The engine is the FAKE engine (tests/fixtures/fake-mic-engine.mjs):
//    no audio device is opened and nothing on this PC is read or changed.
//  - The saved microphone is one the fake engine does not list, so Start is refused and the notice offers the picker.
//  - Closes the app it started.
// Run: node scripts/f-micstart-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-micstart-'))
fs.copyFileSync(path.join(root, 'scripts', 'demo-data.json'), path.join(dataDir, 'data.json'))

const fakeEngine = path.join(root, 'tests', 'fixtures', 'fake-mic-engine.mjs')
const MISSING = '[Windows WASAPI] Headset Microphone (USB Wireless Dongle)'
const settings = {
  auto_level: true, target: -14, drive: 3, clarity: 7, denoise: 0.7, gain: 10, threshold: -24, ratio: 3, makeup: 6, gate: true,
  gate_threshold: -52, gate_range: 60, highpass: 80, release: 80, ceiling: -1, max_boost: 45, level_speed: 1200, call_safe: false,
  preset: 'Clear', input_name: MISSING, output_name: null, monitor_name: null
}
fs.writeFileSync(
  path.join(dataDir, 'mic.json'),
  JSON.stringify({ version: 1, app: { startProcessing: false, startMinimised: false, enginePath: fakeEngine, importPath: null }, settings, extra: {} }, null, 2)
)

const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir }
delete env.ELECTRON_RENDERER_URL
const app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [root], env, cwd: root })
console.log('started app, PID', app.process().pid)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

let failed = false
try {
  const win = await app.firstWindow()
  await win.setViewportSize({ width: 1440, height: 1000 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(2000)
  const shot = async (name) => {
    await sleep(600)
    await win.screenshot({ path: path.join(outDir, `micstart-${name}.png`) })
    console.log('saved', name)
  }

  await win.locator('nav .nav-item', { hasText: 'Audio' }).first().click()
  await win.getByRole('heading', { name: 'Audio', level: 1 }).waitFor({ timeout: 15000 })
  await win.locator('.audio-views .subnav-item[data-view="microphone"]').click()
  await win.waitForFunction(() => [...document.querySelectorAll('select option')].some((o) => (o.textContent ?? '').includes('Fake USB Mic')), null, { timeout: 30000 })

  await win.getByRole('button', { name: 'Start', exact: true }).click()
  await win.getByText('Your microphone is not connected', { exact: true }).waitFor({ timeout: 15000 })
  await shot('missing')

  // pick the microphone that is there, from the notice itself
  await win.getByRole('combobox', { name: 'Microphone' }).first().selectOption({ label: '[Windows WASAPI] Microphone (Fake USB Mic)' })
  await win.getByText('Your microphone is not connected', { exact: true }).waitFor({ state: 'detached', timeout: 10000 })
  await win.getByRole('button', { name: 'Start', exact: true }).click()
  await win.getByText('Microphone on', { exact: true }).waitFor({ timeout: 15000 })
  await shot('picked-running')
  await win.getByRole('button', { name: 'Stop', exact: true }).click()
  await sleep(800)
} catch (err) {
  failed = true
  console.error('FAILED:', err instanceof Error ? err.message : err)
} finally {
  await app.close().catch((e) => console.error('closing the app failed:', e instanceof Error ? e.message : e))
  await sleep(1000)
  fs.rmSync(dataDir, { recursive: true, force: true })
}
process.exit(failed ? 1 : 0)
