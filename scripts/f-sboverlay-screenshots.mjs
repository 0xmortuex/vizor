// Screenshots of the soundboard overlay: its card on the Audio page (Basic, Advanced + Debug) and the
// overlay window itself (shown with the page's preview, as the hotkey is not registered in safe mode).
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder
//    seeded with demo data and six sounds (small silent WAV files), like scripts/foundation-screenshots.mjs.
//  - Closes the app it started, by its PID.
// Run: node scripts/f-sboverlay-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-sboverlay-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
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
const names = [
  ['Airhorn', 'red', true],
  ['GG', 'green', true],
  ['Sad trombone', 'amber', false],
  ['Bruh', 'violet', false],
  ['Drum roll', 'cyan', false],
  ['Victory', 'pink', false]
]
const sounds = names.map(([name, color, favourite], n) => {
  const file = path.join(soundDir, `s${n}.wav`)
  fs.writeFileSync(file, silentWav())
  return { id: `s${n}`, name, categoryId: null, file: { path: file, copied: false }, volume: 1, hotkey: null, loop: false, trimStartMs: null, trimEndMs: null, durationMs: 100, color, route: 'both', favourite }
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
      stopAllHotkey: null,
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
  await win.setViewportSize({ width: 1440, height: 900 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(3000)
  // The wizard or its banner may be up in a fresh data folder.
  await win.keyboard.press('Escape')
  const set = async (patch) => {
    await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
    await sleep(700)
  }
  const shot = async (name) => {
    await sleep(500)
    await win.screenshot({ path: path.join(outDir, `f-sboverlay-${name}.png`) })
    console.log('saved', name)
  }
  const openBoard = async () => {
    await win.locator('.nav-item', { hasText: 'Audio' }).first().click()
    await sleep(1200)
    await win.locator('.audio-tabs').getByRole('button', { name: 'Soundboard', exact: true }).click()
    await sleep(1000)
  }
  const scrollTo = async (id) => {
    await win.locator(`[data-search-id="${id}"]`).first().scrollIntoViewIfNeeded()
    await sleep(500)
  }

  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', theme: 'warm-stone' })
  await openBoard()
  await win.evaluate(() => globalThis.vizor.invoke('sboverlay:set', { enabled: true }))
  await sleep(600)
  await scrollTo('sboverlay.key')
  await shot('basic')

  await set({ uiLevel: 'advanced', uiDebug: true })
  await sleep(600)
  await scrollTo('sboverlay.pads')
  await shot('advanced')

  // The overlay window, shown by the preview.
  // Captured in the main process (capturePage): the window is never focused, so it is grabbed as it is drawn.
  const showOverlay = async (name) => {
    console.log('preview', name)
    await win.evaluate(() => globalThis.vizor.invoke('sboverlay:preview'))
    await sleep(1500)
    const b64 = await app.evaluate(async ({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows().find((x) => x.getTitle().includes('soundboard overlay') || x.webContents.getURL().includes('sboverlay.html'))
      if (!w) throw new Error('the overlay window did not open')
      if (!w.isVisible()) throw new Error('the overlay window is not visible')
      return (await w.webContents.capturePage()).toPNG().toString('base64')
    })
    const png = b64
    fs.writeFileSync(path.join(outDir, `f-sboverlay-${name}.png`), Buffer.from(png, 'base64'))
    console.log('saved', name)
  }
  await showOverlay('window-medium')
  await sleep(4500) // the preview hides itself
  await scrollTo('sboverlay.debug')
  await shot('debug')

  await win.evaluate(() => globalThis.vizor.invoke('sboverlay:set', { size: 'large', padMode: 'favourites' }))
  await set({ theme: 'light', language: 'tr' })
  await showOverlay('window-large-tr-light')
} finally {
  await app.close().catch((e) => console.error('close failed:', e.message))
  await sleep(1500)
  if (pid !== undefined && isAlive(pid)) {
    console.log('app still running, stopping PID', pid)
    process.kill(pid)
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
