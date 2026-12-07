// hotkeyedit: screenshots of changing keys right in Settings › All keyboard shortcuts: a row being recorded, the
// "use it anyway and clear …" question, the warning for a well-known combination, a key Windows refuses
// (Ctrl+Alt+T, VIZOR_HOTKEYS_TAKEN, safe mode only) and Clear. Dark, light and Turkish.
// Same seeded data as scripts/hotkeys-screenshots.mjs.
// Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder, like
// scripts/foundation-screenshots.mjs. Closes the app it started, by its PID.
// Run: node scripts/hotkeyedit-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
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
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-hotkeyedit-'))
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

const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir, VIZOR_HOTKEYS_TAKEN: 'CommandOrControl+Shift+X,CommandOrControl+Alt+T' }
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
  // Tall from the start: resizing while recording would take the focus away and stop the recorder.
  await win.setViewportSize({ width: 1440, height: 2600 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(3000)
  await win.keyboard.press('Escape')
  const set = async (patch) => {
    await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
    await sleep(800)
  }
  const card = () => win.locator('[data-search-id="hotkeys.overview"]').first()
  const row = (n) => card().locator('tr.hk-row').nth(n)
  const rowWith = (text) => card().locator('tr.hk-row').filter({ has: win.locator('.hk-action', { hasText: text }) }).first()
  const shot = async (name) => {
    await sleep(500)
    await card().screenshot({ path: path.join(outDir, `hotkeyedit-${name}.png`) })
    console.log('saved', name)
  }

  await win.evaluate(() => globalThis.vizor.invoke('sboverlay:set', { enabled: true }))
  await win.evaluate(() => globalThis.vizor.invoke('quick:setHotkey', 'bypass', 'CommandOrControl+Alt+B'))
  await sleep(500)
  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', theme: 'ocean', language: 'en' })
  await win.locator('.nav-item', { hasText: 'Settings' }).first().click()
  await sleep(1200)
  await card().scrollIntoViewIfNeeded()

  for (const [name, theme, language] of [
    ['dark', 'ocean', 'en'],
    ['light', 'light-blue', 'en'],
    ['tr', 'ocean', 'tr']
  ]) {
    await set({ theme, language })
    await card().scrollIntoViewIfNeeded()
    // The overlay row (the first): click its keys, then press keys the Airhorn sound already uses.
    await row(0).locator('button.input').click()
    await sleep(300)
    await shot(`${name}-editing`)
    await win.keyboard.press('Control+Alt+1')
    await sleep(500)
    const asked = await card().locator('.hk-prompt').count()
    console.log(name, 'conflict question shown:', asked === 1)
    await shot(`${name}-conflict`)
    await win.keyboard.press('Escape')
    await sleep(400)
    console.log(name, 'Esc closed the question:', (await card().locator('.hk-prompt').count()) === 0)
  }

  await set({ theme: 'ocean', language: 'en' })
  // A well-known combination warns and still allows.
  await rowWith('Start or stop Bypass').locator('button.input').click()
  await win.keyboard.press('Alt+Z')
  await sleep(500)
  await shot('known')
  await card().getByRole('button', { name: 'Save anyway' }).click()
  await sleep(1000)

  // "Use it anyway": the sound loses Ctrl+Alt+1, the overlay gets it.
  await row(0).locator('button.input').click()
  await win.keyboard.press('Control+Alt+1')
  await sleep(500)
  await card().getByRole('button', { name: 'Use it anyway' }).click()
  await sleep(1200)

  // Windows refuses Ctrl+Alt+T (simulated): the row says Taken in the answer to the save.
  await rowWith('Start or stop the voice changer').locator('button.input').click()
  await win.keyboard.press('Control+Alt+T')
  await sleep(1200)
  const taken = await rowWith('Start or stop the voice changer').locator('text=Taken').count()
  console.log('voice changer row shows Taken:', taken > 0)

  // Clear turns the Stop all key off.
  await card().getByRole('button', { name: /Turn off the key for: Stop all sounds/ }).click()
  await sleep(1200)
  await shot('after')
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
