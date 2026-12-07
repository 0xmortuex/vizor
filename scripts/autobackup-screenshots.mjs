// autobackup: screenshots of the automatic backups in Settings › Back up and restore (dark and light,
// English and Turkish, Basic and Advanced + Debug, and "Restore this one" opening the usual preview).
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder.
//  - sessions.json is zero-filled on purpose: the backup is still made and names it.
//  - VIZOR_AUTOBACKUP_NO_AUTO=1: no backup by itself; one is made with autobackup:runNow.
//  - Closes the app it started, by its PID.
// Run: node scripts/autobackup-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-autobackup-shots-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))
fs.writeFileSync(path.join(dataDir, 'sessions.json'), '\u0000'.repeat(8192))

const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir, VIZOR_AUTOBACKUP_NO_AUTO: '1' }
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
  await win.setViewportSize({ width: 1440, height: 2600 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(3000)
  const invoke = (channel, ...args) => win.evaluate(([c, a]) => globalThis.gcc.invoke(c, ...a), [channel, args])
  const set = async (patch) => {
    await invoke('settings:update', patch)
    await sleep(700)
  }
  // Two older runs, then one now (with the damaged sessions.json).
  await invoke('autobackup:runNow')
  const auto = path.join(dataDir, 'backups', 'auto')
  const made = fs.readdirSync(auto)[0]
  fs.copyFileSync(path.join(auto, made), path.join(auto, 'Vizor-auto-2026-11-23_18-12-40.vizor-backup.json'))
  fs.copyFileSync(path.join(auto, made), path.join(auto, 'Vizor-auto-2026-11-30_19-05-11.vizor-backup.json'))

  const openSettings = async () => {
    await win.locator('.nav-item').last().click()
    await sleep(1200)
  }
  const card = () => win.locator('[data-search-id="settings.backup"]')
  const shot = async (name) => {
    await card().scrollIntoViewIfNeeded()
    await sleep(500)
    await card().screenshot({ path: path.join(outDir, `autobackup-${name}.png`) })
    console.log('saved', name)
  }
  const openList = async () => {
    await win.locator('.autobackup-list summary').click()
    await sleep(300)
  }

  for (const [theme, lang] of [
    ['warm-stone', 'en'],
    ['light', 'en'],
    ['dark', 'tr']
  ]) {
    await set({ theme, language: lang, uiLevel: 'basic', uiDebug: false, navLayout: 'grouped' })
    await win.locator('.nav-item').first().click()
    await sleep(600)
    await openSettings()
    await openList()
    await shot(`basic-${theme}-${lang}`)
    await set({ uiLevel: 'advanced', uiDebug: true })
    await sleep(600)
    await shot(`advanced-debug-${theme}-${lang}`)
  }

  // "Restore this one" opens the usual preview.
  await set({ theme: 'warm-stone', language: 'en', uiLevel: 'basic', uiDebug: false })
  await win.locator('.nav-item').first().click()
  await sleep(600)
  await openSettings()
  await openList()
  await win.setViewportSize({ width: 1440, height: 1000 })
  await sleep(500)
  await win.locator('.autobackup-list li button').first().click()
  await win.waitForSelector('.backup-preview', { timeout: 10000 })
  await sleep(800)
  await win.screenshot({ path: path.join(outDir, 'autobackup-restore-preview.png') })
  console.log('saved restore-preview')
} finally {
  await app.close().catch((e) => console.error('close failed:', e.message))
  await sleep(1500)
  if (pid !== undefined && isAlive(pid)) {
    console.log('app still running, stopping PID', pid)
    process.kill(pid)
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
