// Screenshots of Settings › All keyboard shortcuts (hotkeys), with seeded conflicts:
//  - gamma on Shift+Control+F6 = the voice changer's Ctrl+Shift+F6 (two Vizor actions, spelled differently);
//  - the soundboard overlay on Ctrl+Shift+S (Save As in most programs);
//  - the crosshair's Ctrl+Shift+X, shown as refused by Windows (VIZOR_HOTKEYS_TAKEN, safe mode only).
// Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder, like
// scripts/foundation-screenshots.mjs. Closes the app it started, by its PID.
// Run: node scripts/hotkeys-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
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
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-hotkeys-'))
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

const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir, VIZOR_HOTKEYS_TAKEN: 'CommandOrControl+Shift+X' }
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
  await win.setViewportSize({ width: 1440, height: 900 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(3000)
  await win.keyboard.press('Escape') // the wizard or its banner may be up in a fresh data folder
  const set = async (patch) => {
    await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
    await sleep(800)
  }
  const card = () => win.locator('[data-search-id="hotkeys.overview"]').first()
  const openSettings = async () => {
    await win.locator('.nav-item', { hasText: 'Settings' }).first().click()
    await sleep(1200)
    await card().scrollIntoViewIfNeeded()
    await sleep(600)
  }
  // A tall window, so the whole card fits and the sticky header does not cover it.
  const shotCard = async (name) => {
    await win.setViewportSize({ width: 1440, height: 2600 })
    await sleep(700)
    await card().scrollIntoViewIfNeeded()
    await sleep(400)
    await card().screenshot({ path: path.join(outDir, `hotkeys-${name}.png`) })
    await win.setViewportSize({ width: 1440, height: 900 })
    await sleep(400)
    console.log('saved', name)
  }
  const shotWindow = async (name) => {
    await sleep(500)
    await win.screenshot({ path: path.join(outDir, `hotkeys-${name}.png`) })
    console.log('saved', name)
  }

  // Seed the remaining keys through the features' own channels (safe mode writes only the throwaway folder).
  await win.evaluate(() => globalThis.vizor.invoke('sboverlay:set', { enabled: true }))
  await win.evaluate(() => globalThis.vizor.invoke('quick:setHotkey', 'bypass', 'CommandOrControl+Alt+B'))
  await sleep(500)

  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', theme: 'ocean', language: 'en' })
  await openSettings()
  await shotCard('dark')
  await shotWindow('dark-window')

  await set({ theme: 'light-blue' })
  await card().scrollIntoViewIfNeeded()
  await shotCard('light')

  await set({ theme: 'ocean', language: 'tr' })
  await sleep(800)
  await card().scrollIntoViewIfNeeded()
  await shotCard('tr')

  // The header search finds the list ("kısayol" in Turkish).
  await win.keyboard.press('Control+K')
  await win.keyboard.type('kısayol')
  await sleep(900)
  await shotWindow('search-tr')
  await win.keyboard.press('Escape')
  await set({ language: 'en' })
  await win.keyboard.press('Control+K')
  await win.keyboard.type('hotkey')
  await sleep(900)
  await shotWindow('search')
  await win.keyboard.press('Escape')
  await sleep(400)

  // Debug: raw accelerators and registration results.
  await set({ uiLevel: 'advanced', uiDebug: true })
  await card().scrollIntoViewIfNeeded()
  await card().locator('summary').click()
  await sleep(500)
  await shotCard('debug')

  // "Open its page" on the soundboard overlay row opens the Audio page at its hold key.
  await set({ uiLevel: 'basic', uiDebug: false })
  await card().scrollIntoViewIfNeeded()
  await card().getByRole('button', { name: /^Open the setting page of: .*soundboard overlay/i }).click() // hotkeyedit: the row also has a recorder and Clear
  await sleep(1800)
  const hit = await win.locator('[data-search-id="sboverlay.key"][data-search-hit="true"]').count()
  console.log('change -> sboverlay.key highlighted:', hit > 0)
  await shotWindow('change')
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
