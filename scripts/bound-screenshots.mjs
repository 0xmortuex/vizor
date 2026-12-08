// Screenshots of the CPU-/GPU-limited badge and the recap's "What limited your FPS" + stutter score (docs/screenshots/bound-*.png).
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1, VIZOR_BOUND_FIXTURE=1 (made-up frames
//    with GPU/CPU busy times that cycle GPU-limited, CPU-limited and capped every 20 s) and a throwaway data folder
//    seeded with made-up recaps (recap.json). Nothing is measured.
//  - Closes the app it started, by its PID.
// Run: node scripts/bound-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-bound-shots-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))

const MIN = 60_000
const HOUR = 60 * MIN
const now = Date.now()
const iso = (ms) => new Date(ms).toISOString()

const fps = { frames: 412_000, avgFps: 96, low1Fps: 61, low01Fps: 44, spikes: 14, maxFrametimeMs: 71.4 }
const base = (id, gameId, gameName, start, minutes) => ({
  sessionId: id,
  gameId,
  gameName,
  startedAt: iso(start),
  endedAt: iso(start + minutes * MIN),
  durationMs: minutes * MIN,
  endReason: 'game-exited',
  clockWarning: false,
  boost: false,
  fps,
  ping: null,
  boostCheck: null,
  dismissed: false
})
// 72 minutes: GPU-limited in the menus and at the start, CPU-limited in the city, a capped cut-scene at the end.
const strip = 'g'.repeat(14) + 'b'.repeat(6) + 'c'.repeat(58) + 'b'.repeat(8) + 'c'.repeat(16) + '-'.repeat(2) + 'f'.repeat(16)
const previous = [61, 74, 58, 80, 77, 66, 85, 70, 63, 79]
const cyber = {
  ...base('s-cp', 'cyberpunk', 'Cyberpunk 2077', now - 2 * HOUR, 72),
  bound: {
    v: 1,
    gpuBusy: 'yes',
    seconds: { cpu: 2650, gpu: 505, balanced: 505, cap: 575, none: 85 },
    strip,
    stutter: { score: 82, perMin: 2.4, lowRatio: 0.635, stutters: 173, minutes: 72 },
    stutterMissing: null,
    compare: { smootherThan: 8, of: 10, scores: previous }
  }
}
const old = {
  ...base('s-old', 'oldgame', 'Old Game', now - 5 * HOUR, 40),
  bound: { v: 1, gpuBusy: 'no', seconds: { cpu: 0, gpu: 0, balanced: 0, cap: 0, none: 2400 }, strip: '-'.repeat(120), stutter: { score: 91, perMin: 0.8, lowRatio: 0.81, stutters: 32, minutes: 40 }, stutterMissing: null, compare: { smootherThan: 0, of: 0, scores: [] } }
}
fs.writeFileSync(path.join(dataDir, 'recap.json'), JSON.stringify({ version: 1, settings: { notify: true }, games: { cyberpunk: [cyber], oldgame: [old] } }, null, 2))

const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir, VIZOR_BOUND_FIXTURE: '1' }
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

/** Paints a striped "game" behind the overlay card, then captures the overlay window. */
async function captureOverlay(name) {
  const b64 = await app.evaluate(async ({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('overlay.html'))
    if (!w) throw new Error('no overlay window')
    if (!w.isVisible()) throw new Error('the overlay window is not visible')
    await w.webContents.executeJavaScript(`document.body.style.background = 'repeating-linear-gradient(60deg, #ffffff 0 18px, #101010 18px 36px, #d9a33a 36px 54px, #2f6bd8 54px 72px)'; 0`)
    await new Promise((r) => setTimeout(r, 400))
    return (await w.webContents.capturePage()).toPNG().toString('base64')
  })
  fs.writeFileSync(path.join(outDir, `bound-${name}.png`), Buffer.from(b64, 'base64'))
  console.log('saved', name)
}

try {
  const win = await app.firstWindow()
  await win.setViewportSize({ width: 1440, height: 900 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(3000)
  await win.keyboard.press('Escape')
  const set = async (patch) => {
    await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
    await sleep(800)
  }
  const shot = async (name, el) => {
    await el.scrollIntoViewIfNeeded()
    await sleep(500)
    await el.screenshot({ path: path.join(outDir, `bound-${name}.png`) })
    console.log('saved', name)
  }
  const go = async (re) => {
    await win.locator('.nav-item', { hasText: re }).first().click()
    await sleep(1200)
  }

  // The recap (Dashboard): Basic, Advanced, Debug, light, Turkish.
  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', theme: 'dark', language: 'en' })
  await go(/Dashboard|Pano|Gösterge/)
  const section = win.locator('.bound-recap')
  await shot('recap-basic-dark', section)
  await set({ uiLevel: 'advanced' })
  await shot('recap-advanced-dark', section)
  await set({ uiDebug: true })
  await shot('recap-debug-dark', section)
  await set({ uiDebug: false, theme: 'light' })
  await shot('recap-advanced-light', section)
  await set({ language: 'tr' })
  await shot('recap-advanced-tr-light', section)
  await set({ language: 'en', theme: 'dark', uiLevel: 'basic' })
  await win.locator('.recap-card').getByRole('button', { name: 'Hide this recap' }).click()
  await sleep(1200)
  await shot('recap-no-gpu-busy-dark', section)

  // The overlay (the fixture starts GPU-limited, then CPU-limited after 20 s, capped after 40 s).
  await set({ uiLevel: 'advanced', theme: 'warm-stone' })
  await go(/Overlay/)
  await win.evaluate(() => globalThis.vizor.invoke('overlay:toggle'))
  await sleep(4000)
  await captureOverlay('overlay-gpu-warm-stone')
  await shot('page-card-gpu', win.locator('[data-search-id="bound.card"]').first())
  await sleep(19_000)
  await captureOverlay('overlay-cpu-warm-stone')
  await set({ theme: 'light' })
  await captureOverlay('overlay-cpu-light')
  await set({ theme: 'dark' })
  await shot('page-card-cpu-dark', win.locator('[data-search-id="bound.card"]').first())
  await sleep(20_000)
  await captureOverlay('overlay-cap-dark')
  await set({ uiLevel: 'basic' })
  await shot('page-switch-basic', win.locator('[data-search-id="bound.switch"]').first())
  await win.evaluate(() => globalThis.vizor.invoke('overlay:toggle'))
} finally {
  await app.close().catch((e) => console.error('close failed:', e.message))
  await sleep(1500)
  if (pid !== undefined && isAlive(pid)) {
    console.log('app still running, stopping PID', pid)
    process.kill(pid)
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
