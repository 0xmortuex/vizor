// corekeys: screenshots of Settings › Hotkeys refusing an overlay/gamma/crosshair key another Vizor action uses:
// a quick action's key, and one of the soundboard overlay's number keys (its hold key's modifiers with 1).
// Dark (ocean), Turkish and English. Same seeded data as scripts/hotkeyedit-screenshots.mjs.
// Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder, like
// scripts/foundation-screenshots.mjs. Closes the app it started, by its PID.
// Run: node scripts/corekeys-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-corekeys-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
demo.settings.gamma.hotkey = 'Shift+Control+F6'
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))

// A short silent WAV, so the sounds are not "missing".
function silentWav() {
  const samples = 800
  const b = Buffer.alloc(44 + samples * 2)
  b.write('RIFF', 0)
  b.writeUInt32LE(36 + samples * 2, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(8000, 24)
  b.writeUInt32LE(16000, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(samples * 2, 40)
  return b
}
const soundDir = path.join(dataDir, 'demo-sounds')
fs.mkdirSync(soundDir)
const sounds = [
  ['Airhorn', 'red', 'CommandOrControl+Alt+1'],
  ['GG', 'green', 'CommandOrControl+Alt+2'],
  ['Sad trombone', 'amber', null]
].map(([name, color, hotkey], n) => {
  const file = path.join(soundDir, `s${n}.wav`)
  fs.writeFileSync(file, silentWav())
  return { id: `s${n}`, name, categoryId: null, file: { path: file, copied: false }, volume: 1, hotkey, loop: false, trimStartMs: null, trimEndMs: null, durationMs: 100, color, route: 'both', favourite: n < 2 }
})
fs.writeFileSync(
  path.join(dataDir, 'sounds.json'),
  JSON.stringify({
    version: 1,
    sounds,
    categories: [],
    settings: {
      masterVolume: 0.8,
      cable: { enabled: true, deviceId: null, deviceLabel: null, volume: 1 },
      headphones: { enabled: true, deviceId: null, deviceLabel: null, volume: 0.6 },
      overlap: 'stop-previous',
      hotkeysEnabled: true,
      hotkeysAlways: true,
      stopAllHotkey: 'CommandOrControl+Alt+0',
      duckVoice: false,
      duckAmountDb: 12,
      duckAttackMs: 80,
      duckReleaseMs: 500,
      copyIntoDataFolder: false
    }
  })
)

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
  await win.setViewportSize({ width: 1440, height: 1400 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(3000)
  await win.keyboard.press('Escape')
  const set = async (patch) => {
    await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
    await sleep(800)
  }
  const card = () => win.locator('[data-search-id="settings.hotkeys"]').first()
  const input = (n) => card().locator('button.input').nth(n)
  const shot = async (name) => {
    await sleep(500)
    await card().screenshot({ path: path.join(outDir, `corekeys-${name}.png`) })
    console.log('saved', name)
  }
  const data = () => win.evaluate(() => globalThis.vizor.invoke('data:get'))

  await win.evaluate(() => globalThis.vizor.invoke('sboverlay:set', { enabled: true }))
  await win.evaluate(() => globalThis.vizor.invoke('quick:setHotkey', 'bypass', 'CommandOrControl+Alt+B'))
  await sleep(500)
  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', theme: 'ocean', language: 'en' })
  await win.locator('.nav-item', { hasText: 'Settings' }).first().click()
  await sleep(1200)

  for (const language of ['tr', 'en']) {
    await set({ theme: 'ocean', language })
    await card().scrollIntoViewIfNeeded()
    // The overlay key (the first field) on the "Bypass" quick action's key.
    await input(0).click()
    await sleep(300)
    await win.keyboard.press('Control+Alt+B')
    await sleep(1000)
    console.log(language, 'refusal shown:', (await card().locator('.notice').count()) > 0, 'overlay key now:', (await data()).settings.overlay.hotkey)
    await shot(`${language}-quick`)
    // The crosshair key (the third field) on the soundboard overlay's first number key (hold key Ctrl+Shift+S).
    await input(2).click()
    await sleep(300)
    await win.keyboard.press('Control+Shift+1')
    await sleep(1000)
    console.log(language, 'crosshair key now:', (await data()).settings.crosshair.hotkey)
    await shot(`${language}-digit`)
  }
} finally {
  await Promise.race([app.close().catch(() => {}), sleep(5000)]) // the app may hide to the tray instead of quitting
  // The whole tree: the GPU, utility and renderer processes keep the data folder open.
  if (pid && isAlive(pid)) execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' })
}
// Windows releases the folder a little after the processes end.
for (let n = 0; ; n++) {
  try {
    fs.rmSync(dataDir, { recursive: true, force: true })
    break
  } catch (err) {
    if (n >= 30) throw new Error(`The throwaway data folder ${dataDir} could not be removed: ${err.message}`, { cause: err })
    await sleep(1000)
  }
}
