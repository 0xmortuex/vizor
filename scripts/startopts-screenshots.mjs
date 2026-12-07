// Settings › Startup (start options): screenshots in a dark and a light theme, English and Turkish, and a
// check of the wait after sign-in on the BUILT app (out/, `pnpm build:app` first).
//  - Safe mode with a throwaway data folder (vizor-startopts-*); the login item is never changed.
//  - The wait: the app is started with the login item's argument (--minimised) and a 15 s wait in
//    start-options.json; its window must not exist before the wait ends. Then again with "Open the window".
//  - Closes every app it started, by its PID.
// Run: node scripts/startopts-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-startopts-'))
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

async function close(app, pid) {
  await app.close().catch(() => undefined)
  await sleep(1000)
  try {
    process.kill(pid)
  } catch {
    // already gone
  }
}

// ---- screenshots
{
  const app = await electron.launch({ executablePath: exe, args: [root], env, cwd: root })
  const pid = app.process().pid
  console.log('started app, PID', pid)
  try {
    const win = await app.firstWindow()
    await win.setViewportSize({ width: 1440, height: 900 })
    await win.waitForSelector('.nav-item', { timeout: 30000 })
    await sleep(2500)
    const set = async (patch) => {
      await win.evaluate((p) => globalThis.gcc.invoke('settings:update', p), patch)
      await sleep(700)
    }
    await win.locator('.nav-item', { hasText: /Settings|Ayarlar/ }).first().click()
    await sleep(1200)
    const card = () => win.locator('[data-search-id="startopts.card"]').first()
    const shot = async (name) => {
      await card().scrollIntoViewIfNeeded()
      await sleep(600)
      await card().screenshot({ path: path.join(outDir, `startopts-${name}.png`) })
      console.log('saved', name)
    }

    await set({ theme: 'dark', uiStyle: 'soft', uiSize: 'normal', uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'en' })
    await shot('dark-en')
    check(await card().getByRole('switch', { name: 'Start with Windows' }).isDisabled(), 'start with Windows is not changeable in safe mode')

    // choose options through the card itself
    await card().getByRole('button', { name: 'Open the window', exact: true }).click()
    await sleep(500)
    await card().getByRole('button', { name: '30 s', exact: true }).click()
    await sleep(800)
    const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'start-options.json'), 'utf8'))
    check(saved.loginWindow === 'window' && saved.delaySec === 30, `the card saved start-options.json (${JSON.stringify(saved)})`)
    await shot('dark-en-chosen')

    await set({ theme: 'light' })
    await shot('light-en')
    await set({ language: 'tr' })
    await shot('light-tr')
    await set({ theme: 'dark' })
    await shot('dark-tr')
    await win.screenshot({ path: path.join(outDir, 'startopts-settings-page-tr.png') })
    await set({ language: 'en' })

    // the search finds the new settings
    await win.keyboard.press('Control+k')
    await win.keyboard.type('wait before', { delay: 30 })
    await sleep(800)
    check((await win.getByText('Wait before starting after sign-in').count()) > 0, 'the search lists "Wait before starting after sign-in"')
    await win.keyboard.press('Escape')
  } finally {
    await close(app, pid)
  }
}

// ---- the wait after sign-in (the login item's argument and a 15 s wait)
async function loginStart(loginWindow) {
  fs.writeFileSync(path.join(dataDir, 'start-options.json'), JSON.stringify({ version: 1, loginWindow, delaySec: 15 }))
  const t0 = Date.now()
  const app = await electron.launch({ executablePath: exe, args: [root, '--minimised'], env, cwd: root })
  const pid = app.process().pid
  console.log(`started app at "sign-in" (${loginWindow}), PID`, pid)
  try {
    await sleep(8000)
    check(app.windows().length === 0, `${loginWindow}: no window after 8 s of a 15 s wait`)
    const win = await app.firstWindow({ timeout: 30000 })
    const waited = Date.now() - t0
    check(waited >= 14000, `${loginWindow}: the window was made after the wait (${waited} ms)`)
    await win.waitForSelector('.nav-item', { state: 'attached', timeout: 30000 })
    await sleep(1500)
    const visible = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((w) => w.isVisible()))
    check(visible === (loginWindow === 'window'), `${loginWindow}: window visible = ${visible}`)
  } finally {
    await close(app, pid)
  }
}
await loginStart('tray')
await loginStart('window')

fs.rmSync(dataDir, { recursive: true, force: true })
if (failures.length > 0) {
  console.error(`${failures.length} check(s) failed`)
  process.exit(1)
}
