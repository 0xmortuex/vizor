// mate: screenshots of Clean up teammates on the Voice changer tab (Audio page) in safe mode.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 (the fake voice engine, no audio
//    device is opened) and a throwaway data folder, like scripts/dfn-screenshots.mjs.
//  - First run: no second cable (VIZOR_FAKE_TEAMMATE_CABLE=none): what to install. Second run: Hi-Fi Cable found:
//    the Discord steps; on (Basic) dark; Advanced dark, light and Turkish; Debug.
//  - Closes each app it started, by its PID.
// Run: node scripts/mate-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const isAlive = (p) => {
  try {
    process.kill(p, 0)
    return true
  } catch {
    return false
  }
}

async function session(cable, work) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-mate-'))
  const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
  Object.assign(demo.settings, { language: 'en', uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', startMinimized: false })
  fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))
  const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir, VIZOR_FAKE_TEAMMATE_CABLE: cable }
  delete env.ELECTRON_RENDERER_URL
  const app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [root, '--disable-gpu'], env, cwd: root })
  const pid = app.process().pid
  console.log('started app, PID', pid)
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
    const shot = async (name, anchor) => {
      await win.locator(`[data-search-id="${anchor}"]`).first().scrollIntoViewIfNeeded()
      await sleep(1800)
      if (errors.length) throw new Error(errors.join('\n'))
      await win.screenshot({ path: path.join(outDir, `mate-${name}.png`), animations: 'disabled' })
      console.log('saved', name)
    }
    await invoke('settings:update', { theme: 'warm-stone', uiStyle: 'soft', uiSize: 'normal', uiLevel: 'basic', uiDebug: false })
    await win.locator('.nav-item').filter({ hasText: /^Audio$/ }).click()
    await sleep(800)
    await win.locator('.audio-tabs').getByRole('button', { name: 'Voice changer', exact: true }).click()
    await win.locator('[data-search-id="audio.mate.toggle"]').waitFor({ timeout: 20000 })
    await sleep(1500)
    await work({ invoke, shot })
  } finally {
    await app.close().catch((e) => console.error('close failed:', e.message))
    await sleep(1500)
    if (pid !== undefined && isAlive(pid)) {
      console.log('app still running, stopping PID', pid)
      process.kill(pid)
    }
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
}

await session('none', async ({ shot }) => {
  await shot('nocable-basic-dark', 'audio.mate.toggle')
})

await session('hifi', async ({ invoke, shot }) => {
  await shot('ready-basic-dark', 'audio.mate.toggle')
  await invoke('teammates:setEnabled', true)
  await shot('on-basic-dark', 'audio.mate.toggle')
  await invoke('settings:update', { uiLevel: 'advanced' })
  await invoke('teammates:set', { suppressor: 'deepfilter' })
  await shot('on-advanced-dark', 'audio.mate.level')
  await invoke('settings:update', { theme: 'light-blue' })
  await shot('on-advanced-light', 'audio.mate.level')
  await invoke('settings:update', { theme: 'warm-stone', language: 'tr' })
  await shot('on-advanced-tr', 'audio.mate.level')
  await invoke('settings:update', { language: 'en', uiDebug: true })
  await shot('debug', 'audio.mate.level')
  await invoke('teammates:setEnabled', false)
})
