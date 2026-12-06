// Screenshots of "Fix my connection" in safe mode (made-up probe results; nothing is sent or changed).
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1, a throwaway data folder
//    and VIZOR_NETFIX_SCENARIO per run, like scripts/foundation-screenshots.mjs.
// Run: node scripts/f-netfix-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const isAlive = (p) => {
  try {
    process.kill(p, 0)
    return true
  } catch {
    return false
  }
}

async function session(scenario, fn) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-netfix-'))
  fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))
  const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir, VIZOR_NETFIX_SCENARIO: scenario }
  delete env.ELECTRON_RENDERER_URL
  const app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [root], env, cwd: root })
  const pid = app.process().pid
  console.log(`started app (${scenario}), PID`, pid)
  try {
    const win = await app.firstWindow()
    await win.setViewportSize({ width: 1440, height: 900 })
    await win.waitForSelector('.nav-item', { timeout: 20000 })
    await sleep(3000)
    const set = async (patch) => {
      await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
      await sleep(700)
    }
    const shot = async (name, opts = {}) => {
      await sleep(500)
      await win.screenshot({ path: path.join(outDir, `f-netfix-${name}.png`), ...opts })
      console.log('saved', name)
    }
    const ask = async (choice) => {
      await win.getByRole('group', { name: 'What is not working' }).getByRole('button', { name: choice, exact: true }).click()
      await win.waitForSelector('.netfix-steps', { timeout: 20000 })
      await sleep(600)
    }
    await fn({ win, set, shot, ask })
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
}

// --only <scenario,...> runs just those sessions (dpi = the main series).
const o = process.argv.indexOf('--only')
const only = o >= 0 ? process.argv[o + 1].split(',') : null
const want = (s) => only === null || only.includes(s)

if (want('dpi')) await session('dpi', async ({ win, set, shot, ask }) => {
  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'en' })
  await win.locator('.nav-item', { hasText: 'Dashboard' }).first().click()
  await sleep(900)
  await shot('dashboard')
  await win.getByRole('button', { name: /Fix my connection: find out why/ }).click()
  await sleep(1200)
  await shot('question')
  await ask('Discord')
  await shot('basic-dpi')
  await set({ uiLevel: 'advanced', uiDebug: true })
  await sleep(800)
  await win.locator('.netfix-steps').scrollIntoViewIfNeeded()
  await shot('advanced-debug', { fullPage: false })
  await win.locator('.netfix-raw').scrollIntoViewIfNeeded()
  await shot('debug-raw')
  await set({ uiLevel: 'basic', uiDebug: false, language: 'tr', theme: 'nvidia', uiStyle: 'hud', uiSize: 'large' })
  await sleep(800)
  await win.locator('.netfix').scrollIntoViewIfNeeded()
  await shot('basic-dpi-tr')
  await set({ language: 'en' })
  await win.keyboard.press('Control+k')
  await win.keyboard.type('discord', { delay: 40 })
  await sleep(800)
  await shot('search')
  await win.keyboard.press('Escape')
})

for (const scenario of ['dns', 'servers', 'ok', 'offline'].filter(want)) {
  await session(scenario, async ({ win, set, shot, ask }) => {
    await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'en', ...(scenario === 'dns' ? { theme: 'light' } : {}) })
    await win.locator('.nav-item', { hasText: 'Dashboard' }).first().click()
    await sleep(900)
    await win.getByRole('button', { name: /Fix my connection: find out why/ }).click()
    await sleep(1200)
    await ask(scenario === 'ok' ? 'Everything' : 'Roblox')
    await shot(`basic-${scenario}`)
  })
}
