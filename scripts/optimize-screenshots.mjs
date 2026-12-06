// Screenshots of "Optimize my PC" on the Dashboard: the plan, the applied summary and the undo result,
// in a dark and a light theme, in English and Turkish, plus Advanced and Debug.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder
//    (scripts/demo-data.json), like scripts/foundation-screenshots.mjs. Safe mode changes nothing on the PC.
//  - Closes the app it started, by its PID.
// Run: node scripts/optimize-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-optimize-'))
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
  await win.setViewportSize({ width: 1440, height: 1600 }) // tall, so the whole plan fits in one capture
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(3000)
  const set = async (patch) => {
    await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
    await sleep(700)
  }
  const card = win.locator('.optimize-card')
  const shot = async (name) => {
    await sleep(600)
    await card.scrollIntoViewIfNeeded()
    await card.screenshot({ path: path.join(outDir, `optimize-${name}.png`) })
    console.log('saved', name)
  }
  const dashboard = async () => {
    await win.locator('.nav-item').first().click()
    await sleep(900)
  }
  const click = async (name) => {
    await card.getByRole('button', { name, exact: true }).click()
    await sleep(1500)
  }

  const round = async (tag, words) => {
    await dashboard()
    await shot(`${tag}-idle`)
    await click(words.go)
    await card.locator('.optimize-plan').waitFor({ timeout: 20000 })
    await shot(`${tag}-plan`)
    await card.getByRole('button', { name: new RegExp(`^(?:${words.apply})`) }).click()
    await card.locator('.optimize-run').waitFor({ timeout: 20000 })
    await shot(`${tag}-applied`)
    await click(words.undo)
    await sleep(800)
    await shot(`${tag}-undone`)
    await click(words.close)
  }

  // English, dark, Basic
  await set({ language: 'en', theme: 'dark', uiLevel: 'basic', uiDebug: false, navLayout: 'grouped' })
  await round('en-dark', { go: 'Optimize my PC', apply: 'Apply', undo: 'Undo everything', close: 'Close' })

  // English, light, Advanced (technical detail per item)
  await set({ theme: 'light', uiLevel: 'advanced', uiDebug: false })
  await round('en-light-advanced', { go: 'Optimize my PC', apply: 'Apply', undo: 'Undo everything', close: 'Close' })

  // Debug (journal ids and raw result)
  await set({ theme: 'dark', uiLevel: 'advanced', uiDebug: true })
  await round('en-dark-debug', { go: 'Optimize my PC', apply: 'Apply', undo: 'Undo everything', close: 'Close' })

  // Turkish, light and dark, Basic
  await set({ language: 'tr', theme: 'light', uiLevel: 'basic', uiDebug: false })
  await round('tr-light', { go: 'Bilgisayarımı iyileştir', apply: '\\d+ değişikliği uygulayın', undo: 'Tümünü geri al', close: 'Kapat' })
  await set({ theme: 'warm-stone' })
  await round('tr-warm', { go: 'Bilgisayarımı iyileştir', apply: '\\d+ değişikliği uygulayın', undo: 'Tümünü geri al', close: 'Kapat' })

  // The whole Dashboard in Basic, so the card is seen in its place
  await set({ language: 'en', theme: 'dark' })
  await dashboard()
  await sleep(800)
  await win.screenshot({ path: path.join(outDir, 'optimize-dashboard.png') })
  console.log('saved dashboard')
} finally {
  await app.close().catch((e) => console.error('close failed:', e.message))
  await sleep(1500)
  if (pid !== undefined && isAlive(pid)) {
    console.log('app still running, stopping PID', pid)
    process.kill(pid)
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
