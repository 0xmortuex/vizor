// Screenshots of a game recap whose "What slowed you down" could not be read (docs/screenshots/recapsafe-*.png).
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder
//    seeded with one made-up session (sessions.json) and its recap (recap.json) carrying `slowdownsError`.
//    Nothing is measured.
//  - Closes the app it started, by its PID.
// Run: node scripts/recapsafe-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-recapsafe-shots-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))

const MIN = 60_000
const start = Date.now() - 2 * 3_600_000
const iso = (ms) => new Date(ms).toISOString()
const summary = { frames: 138 * 3600, avgFps: 138, low1Fps: 83, low01Fps: 55, spikes: 9, maxFrametimeMs: 48.2, avgCpuLoad: 52, avgGpuLoad: 94 }
const val = {
  id: 's-val',
  gameId: 'valorant',
  gameName: 'Valorant',
  exe: 'VALORANT-Win64-Shipping.exe',
  startedAt: iso(start),
  endedAt: iso(start + 64 * MIN),
  durationMs: 64 * MIN,
  applied: { bypass: null, boost: false, gamma: null, crosshair: false, overlay: true },
  restore: 'clean',
  endReason: 'game-exited',
  problems: [],
  notes: [],
  clockWarning: false,
  summary
}
fs.writeFileSync(path.join(dataDir, 'sessions.json'), JSON.stringify({ version: 5, sessions: [val], active: [], lag: { enabled: true, sensitivity: 'normal' } }, null, 2))
const recapFile = {
  version: 1,
  settings: { notify: true },
  games: {
    valorant: [
      {
        sessionId: val.id,
        gameId: val.gameId,
        gameName: val.gameName,
        startedAt: val.startedAt,
        endedAt: val.endedAt,
        durationMs: val.durationMs,
        endReason: val.endReason,
        clockWarning: false,
        boost: false,
        fps: { frames: summary.frames, avgFps: summary.avgFps, low1Fps: summary.low1Fps, low01Fps: summary.low01Fps, spikes: summary.spikes, maxFrametimeMs: summary.maxFrametimeMs },
        ping: null,
        boostCheck: null,
        slowdownsError: { code: 'read-failed', reason: "EBUSY: resource busy or locked, open 'blackbox\\events-2026-12-07.jsonl'" },
        dismissed: false
      }
    ]
  }
}
fs.writeFileSync(path.join(dataDir, 'recap.json'), JSON.stringify(recapFile, null, 2))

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
  const set = async (patch) => {
    await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
    await sleep(800)
  }
  const card = win.locator('.recap-card')
  const shot = async (name) => {
    await card.scrollIntoViewIfNeeded()
    await sleep(500)
    await card.screenshot({ path: path.join(outDir, `recapsafe-${name}.png`) })
    console.log('saved', name)
  }
  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', theme: 'dark', language: 'en' })
  await win.locator('.nav-item', { hasText: /Dashboard|Pano|Gösterge/ }).first().click()
  await sleep(1200)
  const line = await win.locator('.recap-slow').innerText()
  if (!line.includes('could not read what was recorded')) throw new Error(`the failure line is not shown: ${line}`)
  await shot('basic-dark')
  await set({ uiLevel: 'advanced', theme: 'light', language: 'tr' })
  await shot('advanced-tr-light')
  await set({ uiLevel: 'basic', theme: 'dark', language: 'en' })
} finally {
  await app.close().catch((e) => console.error('close failed:', e.message))
  await sleep(1500)
  if (pid !== undefined && isAlive(pid)) {
    console.log('app still running, stopping PID', pid)
    process.kill(pid)
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
