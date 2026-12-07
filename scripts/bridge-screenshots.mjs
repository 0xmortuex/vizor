// Settings › Vex link ("Tell Vex what I'm playing"): screenshots of the card on the BUILT app (out/,
// `pnpm build:app` first), dark theme in Turkish and English, Basic and Debug, and a few checks.
//  - Safe mode with a throwaway data folder (vizor-bridge-*); the real %APPDATA%\vizor is never used.
//  - Safe mode never writes vex-bridge.json: checked after the switch is turned on through the card.
//  - Closes the app it started, by its PID.
// Run: node scripts/bridge-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-bridge-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))

const failures = []
const check = (ok, what) => {
  console.log(ok ? 'ok  ' : 'FAIL', what)
  if (!ok) failures.push(what)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir }
delete env.ELECTRON_RENDERER_URL
const exe = path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe')

const app = await electron.launch({ executablePath: exe, args: [root], env, cwd: root })
const pid = app.process().pid
console.log('started app, PID', pid)
try {
  const win = await app.firstWindow()
  await win.setViewportSize({ width: 1440, height: 900 })
  await win.waitForSelector('.nav-item', { timeout: 30000 })
  await sleep(2500)
  const set = async (patch) => {
    await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
    await sleep(700)
  }
  await win.locator('.nav-item', { hasText: /Settings|Ayarlar/ }).first().click()
  await sleep(1200)
  const card = () => win.locator('[data-search-id="vexlink.card"]').first()
  const shot = async (name) => {
    await card().scrollIntoViewIfNeeded()
    await sleep(600)
    await card().screenshot({ path: path.join(outDir, `bridge-${name}.png`) })
    console.log('saved', name)
  }

  await set({ theme: 'dark', uiStyle: 'soft', uiSize: 'normal', uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'tr' })
  await shot('dark-tr-off')
  const sw = card().getByRole('switch', { name: 'Ne oynadığımı Vex’e bildir' })
  check(!(await sw.isChecked()), 'the switch is off by default')
  await sw.click()
  await sleep(2500)
  check(await sw.isChecked(), 'the switch turns on through the card')
  const link = JSON.parse(fs.readFileSync(path.join(dataDir, 'vex-link.json'), 'utf8'))
  check(link.enabled === true, `vex-link.json saved (${JSON.stringify(link)})`)
  check(!fs.existsSync(path.join(dataDir, 'vex-bridge.json')), 'safe mode did not write vex-bridge.json')
  await shot('dark-tr')
  await set({ language: 'en' })
  await shot('dark-en')
  await set({ uiLevel: 'advanced', uiDebug: true })
  await shot('dark-en-debug')
  await set({ uiLevel: 'basic', uiDebug: false })

  await win.keyboard.press('Control+k')
  await win.keyboard.type('tell vex', { delay: 30 })
  await sleep(800)
  check((await win.getByText("Tell Vex what I'm playing").count()) > 0, 'the search lists "Tell Vex what I\'m playing"')
  await win.keyboard.press('Escape')
} finally {
  await app.close().catch(() => undefined)
  await sleep(1000)
  try {
    process.kill(pid)
  } catch {
    // already gone
  }
}

fs.rmSync(dataDir, { recursive: true, force: true })
if (failures.length > 0) {
  console.error(`${failures.length} check(s) failed`)
  process.exit(1)
}
