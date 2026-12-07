// Screenshots of the overlays following the app's theme (ovtheme): the in-game overlay in a dark, a light, a
// coloured and the OLED (highest-contrast) theme plus Classic, the soundboard overlay in two themes, and the
// "Overlay colours" setting on the Overlay page (English and Turkish).
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder,
//    like scripts/f-sboverlay-screenshots.mjs. Settings are changed through settings:update, the live path,
//    so the open overlay windows redraw the way they do when the theme changes in Settings.
//  - The overlay windows are transparent; for the picture only, a busy striped "game" is painted behind the
//    card (in the captured window, never saved), so the translucent card is seen over light and dark parts.
//  - Closes the app it started, by its PID.
// Run: node scripts/ovtheme-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-ovtheme-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))

// A short silent WAV, so the soundboard pads are not "missing".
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
  ['Airhorn', 'red'],
  ['GG', 'green'],
  ['Sad trombone', 'amber'],
  ['Drum roll', 'cyan']
].map(([name, color], n) => {
  const file = path.join(soundDir, `s${n}.wav`)
  fs.writeFileSync(file, silentWav())
  return { id: `s${n}`, name, categoryId: null, file: { path: file, copied: false }, volume: 1, hotkey: null, loop: false, trimStartMs: null, trimEndMs: null, durationMs: 100, color, route: 'both', favourite: false }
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

/** Paints a striped "game" behind the card of the window whose page is `page`, then captures it. */
async function captureWindow(page, name) {
  const b64 = await app.evaluate(async ({ BrowserWindow }, page) => {
    const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes(page))
    if (!w) throw new Error(`no ${page} window`)
    if (!w.isVisible()) throw new Error(`the ${page} window is not visible`)
    await w.webContents.executeJavaScript(
      `document.body.style.background = 'repeating-linear-gradient(60deg, #ffffff 0 18px, #101010 18px 36px, #d9a33a 36px 54px, #2f6bd8 54px 72px)'; 0`
    )
    await new Promise((r) => setTimeout(r, 400))
    return (await w.webContents.capturePage()).toPNG().toString('base64')
  }, page)
  fs.writeFileSync(path.join(outDir, `ovtheme-${name}.png`), Buffer.from(b64, 'base64'))
  console.log('saved', name)
}

try {
  const win = await app.firstWindow()
  await win.setViewportSize({ width: 1440, height: 900 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(3000)
  await win.keyboard.press('Escape') // the wizard or its banner may be up in a fresh data folder
  const set = async (patch) => {
    await win.evaluate((p) => globalThis.gcc.invoke('settings:update', p), patch)
    await sleep(800)
  }
  const overlay = async (patch) => {
    const o = await win.evaluate(() => globalThis.gcc.invoke('data:get').then((d) => d.settings.overlay))
    await set({ overlay: { ...o, ...patch } })
  }
  const shot = async (name) => {
    await sleep(500)
    await win.screenshot({ path: path.join(outDir, `ovtheme-${name}.png`) })
    console.log('saved', name)
  }

  // The setting on the Overlay page (Basic).
  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', theme: 'warm-stone', language: 'en' })
  await win.locator('.nav-item', { hasText: 'Overlay' }).first().click()
  await sleep(1200)
  await shot('setting')

  // The in-game overlay window, then the theme changed under it (the live path).
  await win.evaluate(() => globalThis.gcc.invoke('overlay:toggle'))
  await sleep(2500)
  for (const theme of ['dark', 'light', 'nvidia', 'oled']) {
    await set({ theme })
    await captureWindow('overlay.html', `overlay-${theme}`)
  }
  await set({ theme: 'light-purple', uiStyle: 'hud', uiFont: 'bahnschrift' })
  await captureWindow('overlay.html', 'overlay-light-purple-hud')
  await set({ uiStyle: 'soft', uiFont: 'segoe-var' })
  await overlay({ colors: 'classic' })
  await captureWindow('overlay.html', 'overlay-classic')
  await win.locator('.nav-item', { hasText: 'Overlay' }).first().click()
  await sleep(800)
  await shot('setting-classic')
  await overlay({ colors: 'theme' })
  await win.evaluate(() => globalThis.gcc.invoke('overlay:toggle'))
  await sleep(800)

  // Turkish, once.
  await set({ theme: 'teal', language: 'tr' })
  await sleep(800)
  await shot('setting-tr')
  await set({ language: 'en' })

  // The soundboard overlay, shown by its preview, in two themes.
  await win.evaluate(() => globalThis.gcc.invoke('sboverlay:set', { enabled: true }))
  for (const theme of ['ocean', 'light-green']) {
    await set({ theme })
    await win.evaluate(() => globalThis.gcc.invoke('sboverlay:preview'))
    await sleep(1500)
    await captureWindow('sboverlay.html', `sboverlay-${theme}`)
    await sleep(4500) // the preview hides itself
  }
} finally {
  await app.close().catch((e) => console.error('close failed:', e.message))
  await sleep(1500)
  if (pid !== undefined && isAlive(pid)) {
    console.log('app still running, stopping PID', pid)
    process.kill(pid)
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
