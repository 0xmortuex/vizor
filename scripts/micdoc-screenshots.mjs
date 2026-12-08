// Screenshots of micdoc ("Windows audio is broken for this mic"): the notice on the Audio page at each detail
// level, the "Restart Windows audio?" question, the result, the Doctor card and the Turkish notice.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1, VIZOR_MICDOC_FIXTURE=1 and a
//    throwaway data folder, like scripts/foundation-screenshots.mjs. Safe mode uses a made-up endpoint (the
//    owner's Arctis with Voice Clarity on it and Sonar installed) and a fake restart: nothing on this PC is
//    read, restarted or opened.
// Run: node scripts/micdoc-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-micdoc-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))

const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_MICDOC_FIXTURE: '1', VIZOR_DATA_DIR: dataDir }
delete env.ELECTRON_RENDERER_URL
const app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [root], env, cwd: root })
const pid = app.process().pid
console.log('started app, PID', pid)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

try {
  const win = await app.firstWindow()
  await win.setViewportSize({ width: 1440, height: 1000 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(3000)
  const set = async (patch) => {
    await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
    await sleep(700)
  }
  const nav = async (label) => {
    await win.locator('.nav-item', { hasText: label }).first().click()
    await sleep(1500)
  }
  const shot = async (name, opts = {}) => {
    await sleep(600)
    await win.screenshot({ path: path.join(outDir, `micdoc-${name}.png`), ...opts })
    console.log('saved', name)
  }

  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped' })
  await nav('Audio')
  await win.waitForSelector('[data-search-id="micdoc.notice"]', { timeout: 20000 })
  await shot('audio-basic')

  await set({ language: 'tr' })
  await nav('Ses')
  await shot('audio-basic-tr')
  await set({ language: 'en' })

  await set({ uiLevel: 'advanced', uiDebug: true })
  await nav('Audio')
  await win.locator('[data-search-id="micdoc.notice"] summary').click()
  await shot('audio-debug')

  await set({ uiLevel: 'advanced', uiDebug: false })
  await nav('Doctor')
  await win.locator('[data-search-id="micdoc.doctor"]').scrollIntoViewIfNeeded()
  await shot('doctor-advanced')

  await nav('Audio')
  await win.locator('[data-search-id="micdoc.notice"] button', { hasText: 'Restart Windows audio' }).click()
  await win.waitForSelector('.modal', { timeout: 10000 })
  await shot('confirm')
  await win.locator('.modal button', { hasText: 'Restart Windows audio' }).click()
  await sleep(2500)
  await nav('Doctor')
  await win.locator('[data-search-id="micdoc.doctor"]').scrollIntoViewIfNeeded()
  await shot('restarted')
} finally {
  await app.close()
  fs.rmSync(dataDir, { recursive: true, force: true })
}
