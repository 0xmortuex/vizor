// Screenshots of the old Game Control Center card (oldapp): Dashboard and Settings in Basic, the result after
// "Remove", the Debug details, the "running" refusal, and Turkish.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1, VIZOR_OLDAPP_FIXTURE and a
//    throwaway data folder. Safe mode uses a made-up old install in memory: nothing on this PC is read or changed.
// Run: node scripts/g-oldapp-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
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

async function session(fixture, body) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-oldapp-'))
  fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))
  const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir, VIZOR_OLDAPP_FIXTURE: fixture }
  delete env.ELECTRON_RENDERER_URL
  const app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [root], env, cwd: root })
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
    const shot = async (name) => {
      await sleep(600)
      await win.screenshot({ path: path.join(outDir, `g-oldapp-${name}.png`) })
      console.log('saved', name)
    }
    await body({ win, set, nav, shot })
  } finally {
    await app.close()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
}

await session('1', async ({ win, set, nav, shot }) => {
  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped' })
  await nav('Dashboard')
  await shot('dashboard-basic')
  await nav('Settings')
  await shot('settings-basic')
  await set({ uiLevel: 'advanced', uiDebug: true })
  await nav('Settings')
  await shot('settings-debug')
  await win.locator('button', { hasText: 'Remove the old Game Control Center' }).first().click()
  await sleep(2500)
  await shot('removed-debug')
  await set({ uiLevel: 'basic', uiDebug: false })
  await nav('Dashboard')
  await shot('dashboard-after')
})

await session('running', async ({ win, set, nav, shot }) => {
  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped' })
  await nav('Dashboard')
  await win.locator('button', { hasText: 'Remove the old Game Control Center' }).first().click()
  await sleep(2000)
  await shot('running-refused')
  await set({ language: 'tr' })
  await nav('Ayarlar')
  await shot('settings-basic-tr')
})
