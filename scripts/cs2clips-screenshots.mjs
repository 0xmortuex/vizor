// cs2clips: screenshots of Settings › CS2 kill clips and the recap's kill clips, dark and light, English and Turkish.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder:
//    the CS2 file is kept in memory, no port is opened, and the built-in fake OBS answers. Nothing on this PC
//    (CS2, OBS, Steam) is reached or changed.
//  - Closes the app it started, by its PID.
// Run: node scripts/cs2clips-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-cs2clips-shots-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))
const game = demo.games[0]
const started = '2026-12-06T20:55:00.000Z'
const ended = '2026-12-06T21:40:00.000Z'
const clip = (n, at, kills, map, file) => ({ id: `shot-${n}`, at, kills, map, path: file })
const clips = [
  clip(1, '2026-12-06T21:02:11.000Z', 1, 'de_mirage', 'C:\\Users\\Player\\Videos\\Replay 2026-12-06 21-02-11.mkv'),
  clip(2, '2026-12-06T21:14:40.000Z', 3, 'de_mirage', 'C:\\Users\\Player\\Videos\\Replay 2026-12-06 21-14-40.mkv'),
  clip(3, '2026-12-06T21:31:05.000Z', 2, 'de_mirage', null)
]
fs.writeFileSync(
  path.join(dataDir, 'cs2clips.json'),
  JSON.stringify({ version: 1, enabled: false, delayMs: 3000, onlyMulti: false, gsi: null, installed: null, clips })
)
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
          startedAt: started,
          endedAt: ended,
          durationMs: 45 * 60_000,
          endReason: 'game-exited',
          clockWarning: false,
          boost: false,
          fps: { frames: 388_000, avgFps: 243.6, low1Fps: 157.2, low01Fps: 111.4, spikes: 2, maxFrametimeMs: 28.5 },
          ping: null,
          boostCheck: null,
          dismissed: false
        }
      ]
    }
  })
)

const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir }
delete env.ELECTRON_RENDERER_URL
delete env.VIZOR_LIBRARY_FIXTURE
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
    await el.screenshot({ path: path.join(outDir, `cs2clips-${name}.png`) })
    console.log('saved', name)
  }

  // Basic, off, nothing installed (dark).
  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', theme: 'dark', language: 'en' })
  await nav('Settings')
  await shotOf('[data-search-id="cs2clips.card"]', 'settings-basic-dark')

  // Installed and on; OBS connected to the fake (its replay buffer is off); Advanced (light).
  await invoke('cs2clips:install')
  await invoke('cs2clips:update', { enabled: true })
  await invoke('obs:connect')
  await set({ uiLevel: 'advanced', theme: 'light' })
  await shotOf('[data-search-id="cs2clips.card"]', 'settings-advanced-light')

  // A test kill from the fake feed: the card shows the kill waiting for its clip.
  await invoke('cs2clips:simulate', 2)
  await sleep(300)
  await shotOf('[data-search-id="cs2clips.card"]', 'settings-pending-light')
  await sleep(3500)

  // Turkish, Advanced + Debug (dark).
  await set({ language: 'tr', theme: 'dark', uiDebug: true })
  await shotOf('[data-search-id="cs2clips.card"]', 'settings-advanced-tr-dark')
  await set({ language: 'en', uiDebug: false })

  // The recap with its kill clips.
  await nav('Dashboard')
  await shotOf('.recap-card', 'recap-dark')
  await set({ theme: 'light', language: 'tr' })
  await shotOf('.recap-card', 'recap-tr-light')
  await set({ language: 'en', theme: 'dark' })
} finally {
  await app.close().catch(() => undefined)
  try {
    process.kill(pid)
  } catch {
    // already closed
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
