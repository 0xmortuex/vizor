// obs: screenshots of the OBS integration (Settings › OBS Studio, the game profile's OBS fields, the recap's
// clips line and the overlay's REC dot), dark and light, English and Turkish.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1, a throwaway data folder and
//    VIZOR_OBS_FAKE=recording: the built-in fake OBS answers (recording, a few dropped frames). The real OBS on
//    this PC is never reached.
//  - Closes the app it started, by its PID.
// Run: node scripts/obs-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-obs-shots-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))
const game = demo.games[0]
// A recap with OBS clips and dropped frames (recap.json v1).
const ended = '2026-12-06T21:40:00.000Z'
fs.writeFileSync(
  path.join(dataDir, 'recap.json'),
  JSON.stringify({
    version: 1,
    settings: { notify: true },
    games: {
      [game.id]: [
        {
          sessionId: 'shot-1',
          gameId: game.id,
          gameName: game.name,
          startedAt: '2026-12-06T20:55:00.000Z',
          endedAt: ended,
          durationMs: 45 * 60_000,
          endReason: 'game-exited',
          clockWarning: false,
          boost: false,
          fps: { frames: 388_000, avgFps: 143.6, low1Fps: 97.2, low01Fps: 71.4, spikes: 4, maxFrametimeMs: 38.5 },
          ping: null,
          boostCheck: null,
          dismissed: false,
          obs: { clips: ['C:\\Users\\Player\\Videos\\Replay 1.mkv', 'C:\\Users\\Player\\Videos\\Replay 2.mkv', 'C:\\Users\\Player\\Videos\\Replay 3.mkv'], clipCount: 3, outputTotal: 162_000, outputSkipped: 3_402, renderTotal: 162_000, renderSkipped: 0 }
        }
      ]
    }
  })
)

const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir, VIZOR_OBS_FAKE: 'recording' }
delete env.ELECTRON_RENDERER_URL
const app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [root], env, cwd: root })
const pid = app.process().pid
console.log('started app, PID', pid)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

try {
  const win = await app.firstWindow()
  await win.setViewportSize({ width: 1440, height: 1000 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(3000)
  const invoke = (channel, ...args) => win.evaluate(([c, a]) => globalThis.vizor.invoke(c, ...a), [channel, args])
  const set = async (patch) => {
    await invoke('settings:update', patch)
    await sleep(700)
  }
  const nav = async (label) => {
    await win.locator('.nav-item', { hasText: label }).first().click()
    await sleep(900)
  }
  const shotOf = async (selector, name) => {
    const el = win.locator(selector).first()
    await el.scrollIntoViewIfNeeded()
    await sleep(600)
    await el.screenshot({ path: path.join(outDir, `obs-${name}.png`) })
    console.log('saved', name)
  }

  // Settings › OBS Studio: Basic, not connected yet (dark).
  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', theme: 'dark', language: 'en' })
  await nav('Settings')
  await shotOf('[data-search-id="obs.card"]', 'settings-basic-dark')

  // Connected to the fake OBS, Advanced (light).
  await invoke('obs:connect')
  await invoke('obs:update', { overlay: true })
  await set({ uiLevel: 'advanced', theme: 'light' })
  await shotOf('[data-search-id="obs.card"]', 'settings-advanced-light')

  // Turkish, Advanced + Debug (dark).
  await set({ language: 'tr', theme: 'dark', uiDebug: true })
  await shotOf('[data-search-id="obs.card"]', 'settings-advanced-tr-dark')
  await set({ language: 'en', uiDebug: false, theme: 'light' })

  // The game profile's OBS fields.
  const profiles = await invoke('profiles:get')
  const current = profiles.profiles[game.id] ?? { resolution: null, filter: null, eye: null, mic: null, boost: null }
  await invoke('profiles:set', game.id, { ...current, obs: { start: 'record', scene: 'Game' } })
  await nav('Games')
  await win.locator('.game-row-open').first().click() // planc step 3: the game's own page
  await sleep(1200)
  await win.evaluate(() => { for (const d of globalThis.document.querySelectorAll('details.lyt-fold')) d.open = true }) // planc step 3: the profile's other rows are in its fold
  await shotOf('[data-search-id="games.profile"]', 'game-profile-light')
  await set({ theme: 'dark', language: 'tr' })
  await shotOf('[data-search-id="games.profile"]', 'game-profile-tr-dark')
  await set({ language: 'en' })

  // The recap card with the clips line and the dropped-frames line.
  await nav('Dashboard')
  await shotOf('.recap-card', 'recap-dark')
  await set({ theme: 'light', language: 'tr' })
  await shotOf('.recap-card', 'recap-tr-light')
  await set({ language: 'en', theme: 'dark' })

  // The overlay window with the REC dot.
  await invoke('overlay:toggle')
  await sleep(3500)
  const overlay = app.windows().find((w) => w.url().includes('overlay'))
  if (!overlay) throw new Error('the overlay window did not open')
  await overlay.locator('.ov-card').screenshot({ path: path.join(outDir, 'obs-overlay-dark.png') })
  console.log('saved overlay-dark')
  await set({ theme: 'light' })
  await sleep(2500)
  await overlay.locator('.ov-card').screenshot({ path: path.join(outDir, 'obs-overlay-light.png') })
  console.log('saved overlay-light')
} finally {
  await app.close().catch(() => undefined)
  try {
    process.kill(pid)
  } catch {
    // already closed
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
