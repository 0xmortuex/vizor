// Screenshots of the game recap card on the Dashboard (docs/screenshots/f-recap-*.png).
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder
//    seeded with a made-up session history (sessions.json) and recaps (recap.json). Nothing is measured.
//  - Closes the app it started, by its PID.
// Run: node scripts/recap-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-recap-shots-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))

// ---- fixture history: Valorant 6 sessions without boost (~140 FPS) and 6 with (~165); Roblox 2 short ones.
const HOUR = 3_600_000
const now = Date.now()
const sessions = []
const add = (gameId, gameName, exe, hoursAgo, minutes, boost, fps) => {
  const start = now - hoursAgo * HOUR
  const id = `s-fix-${sessions.length}`
  sessions.push({
    id,
    gameId,
    gameName,
    exe,
    startedAt: new Date(start).toISOString(),
    endedAt: new Date(start + minutes * 60_000).toISOString(),
    durationMs: minutes * 60_000,
    applied: { bypass: null, boost, gamma: null, crosshair: false, overlay: true },
    restore: 'clean',
    endReason: 'game-exited',
    problems: [],
    notes: [],
    clockWarning: false,
    summary: fps === null ? null : { frames: Math.round(fps * minutes * 60), avgFps: fps, low1Fps: Math.round(fps * 0.62), low01Fps: Math.round(fps * 0.45), spikes: 14, maxFrametimeMs: 61.2, avgCpuLoad: 48, avgGpuLoad: 91 }
  })
  return sessions[sessions.length - 1]
}
const offFps = [138, 142, 136, 141, 139, 144]
const onFps = [163, 168, 160, 166, 171]
offFps.forEach((f, n) => add('valorant', 'Valorant', 'VALORANT-Win64-Shipping.exe', 200 - n * 12, 45 + n * 3, false, f))
onFps.forEach((f, n) => add('valorant', 'Valorant', 'VALORANT-Win64-Shipping.exe', 120 - n * 12, 50 + n * 2, true, f))
add('roblox', 'Roblox', 'RobloxPlayerBeta.exe', 30, 25, true, 96)
const robloxLast = add('roblox', 'Roblox', 'RobloxPlayerBeta.exe', 6, 42, true, 102)
const valLast = add('valorant', 'Valorant', 'VALORANT-Win64-Shipping.exe', 2, 73, true, 167)
sessions.sort((a, b) => a.startedAt.localeCompare(b.startedAt))
fs.writeFileSync(path.join(dataDir, 'sessions.json'), JSON.stringify({ version: 5, sessions, active: [], lag: { enabled: true, sensitivity: 'normal' } }, null, 2))

const fpsOf = (s) => ({ frames: s.summary.frames, avgFps: s.summary.avgFps, low1Fps: s.summary.low1Fps, low01Fps: s.summary.low01Fps, spikes: s.summary.spikes, maxFrametimeMs: s.summary.maxFrametimeMs })
const base = (s) => ({ sessionId: s.id, gameId: s.gameId, gameName: s.gameName, startedAt: s.startedAt, endedAt: s.endedAt, durationMs: s.durationMs, endReason: s.endReason, clockWarning: false, boost: s.applied.boost, fps: fpsOf(s), dismissed: false })
const recapFile = {
  version: 1,
  settings: { notify: true },
  games: {
    roblox: [
      {
        ...base(robloxLast),
        ping: null,
        boostCheck: {
          overall: 'not-enough',
          onSessions: 2,
          offSessions: 0,
          thisUsable: true,
          metrics: [
            { id: 'avgFps', onN: 2, offN: 0, onMedian: 99, offMedian: null, delta: null, p: null, confidence: 'not-enough', direction: 'unknown' },
            { id: 'low1Fps', onN: 2, offN: 0, onMedian: 61.5, offMedian: null, delta: null, p: null, confidence: 'not-enough', direction: 'unknown' }
          ]
        }
      }
    ],
    valorant: [
      {
        ...base(valLast),
        ping: { target: 'Valorant: 185.40.64.65', host: '185.40.64.65', method: 'icmp', source: 'game', samples: 2190, received: 2187, lossPercent: 0.137, avgMs: 38.4, medianMs: 36, p95Ms: 52, minMs: 31, maxMs: 148, jitterMs: 4.2, spikes: 6, spikeThresholdMs: 90, verdict: 'good' },
        boostCheck: {
          overall: 'better',
          onSessions: 6,
          offSessions: 6,
          thisUsable: true,
          metrics: [
            { id: 'avgFps', onN: 6, offN: 6, onMedian: 166.5, offMedian: 140, delta: 26.5, p: 0.0022, confidence: 'strong', direction: 'better' },
            { id: 'low1Fps', onN: 6, offN: 6, onMedian: 103, offMedian: 87, delta: 16, p: 0.0022, confidence: 'strong', direction: 'better' }
          ]
        }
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
    await card.screenshot({ path: path.join(outDir, `f-recap-${name}.png`) })
    console.log('saved', name)
  }

  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped' })
  await win.locator('.nav-item', { hasText: 'Dashboard' }).first().click()
  await sleep(1200)
  await win.screenshot({ path: path.join(outDir, 'f-recap-dashboard-basic.png') })
  await shot('basic')

  await set({ uiLevel: 'advanced', uiDebug: true })
  // The Advanced card is taller than the window: a tall viewport keeps it in one piece.
  await win.setViewportSize({ width: 1440, height: 2200 })
  await shot('advanced-debug')
  await win.setViewportSize({ width: 1440, height: 900 })

  await set({ uiLevel: 'basic', uiDebug: false })
  await card.getByRole('button', { name: 'Hide this recap' }).click()
  await sleep(1200)
  await shot('basic-not-enough')

  await set({ language: 'tr', theme: 'nvidia', uiStyle: 'hud' })
  await sleep(800)
  await shot('basic-tr-hud')
} finally {
  await app.close().catch((e) => console.error('close failed:', e.message))
  await sleep(1500)
  if (pid !== undefined && isAlive(pid)) {
    console.log('app still running, stopping PID', pid)
    process.kill(pid)
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
