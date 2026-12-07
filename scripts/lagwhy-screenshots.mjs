// Screenshots of "What slowed you down" in the game recap card (docs/screenshots/lagwhy-*.png).
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder
//    seeded with a made-up session history (sessions.json) and recaps (recap.json). Nothing is measured.
//  - Three recaps: Valorant with three moments (thermal throttle, a ping spike, Chrome during an FPS drop),
//    Roblox that ran smoothly, and Fortnite with nothing recorded. Hiding a recap shows the next one.
//  - Closes the app it started, by its PID.
// Run: node scripts/lagwhy-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-lagwhy-shots-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))

const HOUR = 3_600_000
const MIN = 60_000
const now = Date.now()
const iso = (ms) => new Date(ms).toISOString()
const timeline = { startOffset: -10, frametimeMs: [], fps: [], pingMs: [], cpu: [], gpu: [], disk: [] }

const valStart = now - 3 * HOUR
const robloxStart = now - 6 * HOUR
const fortStart = now - 9 * HOUR
const dropAt = valStart + 41 * MIN
const pingAt = valStart + 22 * MIN
const hotAt = valStart + 55 * MIN

const session = (id, gameId, gameName, exe, start, minutes, summary, incidents) => ({
  id,
  gameId,
  gameName,
  exe,
  startedAt: iso(start),
  endedAt: iso(start + minutes * MIN),
  durationMs: minutes * MIN,
  applied: { bypass: null, boost: false, gamma: null, crosshair: false, overlay: summary !== null },
  restore: 'clean',
  endReason: 'game-exited',
  problems: [],
  notes: [],
  clockWarning: false,
  summary,
  ...(incidents ? { incidents } : {})
})
const sum = (fps) => ({ frames: Math.round(fps * 3600), avgFps: fps, low1Fps: Math.round(fps * 0.6), low01Fps: Math.round(fps * 0.4), spikes: 9, maxFrametimeMs: 48.2, avgCpuLoad: 52, avgGpuLoad: 94 })

const incCpu = {
  id: 'inc-cpu',
  at: iso(dropAt),
  kind: 'fps-drop',
  value: 60,
  normal: 140,
  seconds: 8,
  verdict: 'dominant',
  headline: "FPS fell from 140 to 60: 'chrome' was using 40% of the CPU",
  details: [],
  causes: [{ kind: 'cpu-process', score: 0.8, text: "'chrome' was using 40% of the CPU", confidence: 0.78, evidence: ["CPU 'chrome' 40% for 8 s", 'whole CPU 92% (before 41%)'] }],
  suspects: [{ name: 'chrome', what: 'cpu', share: 40 }],
  suggestion: 'Close the browser tabs you do not need while you play.',
  timeline
}
const incPing = {
  id: 'inc-ping',
  at: iso(pingAt),
  kind: 'ping',
  value: 180,
  normal: 32,
  seconds: 20,
  verdict: 'dominant',
  headline: 'Ping jumped to 180 ms: the network connection was 96% full',
  details: [],
  causes: [{ kind: 'network', score: 0.7, text: 'the network connection was 96% full', confidence: 0.7, evidence: ['network link 96% used', 'ping 180 ms (usually 32 ms)'] }],
  suspects: [],
  suggestion: null,
  timeline
}
const incHitch = { ...incCpu, id: 'inc-hitch', at: iso(valStart + 12 * MIN), kind: 'frametime', value: 140, normal: 7, seconds: 1, verdict: 'nothing-obvious', headline: 'A 140 ms freeze: nothing obvious', causes: [], suspects: [], suggestion: null }

const throttle = {
  v: 1,
  playSec: 4200,
  throttledSec: 300,
  share: 0.07,
  bySec: { thermal: 300, powerLimit: 0, powerMode: 0, unknown: 0, driverManaged: 0, powerSaving: 0 },
  unreadSec: 0,
  dominant: 'thermal',
  worst: { atSec: 3200, durSec: 180, kind: 'thermal', scope: 'gpu', text: 'GPU at 83 C, clocks 1764 of 2520 MHz, load 97%', startedAt: iso(hotAt) },
  timeline: 'nnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnttttnnnnnnnnnnnn',
  gpuVendor: 'nvidia',
  evidence: { gpuTempMax: 83, clockRatioMin: 0.7, powerDrawMaxW: 280, powerLimitW: 320, cpuFreqPctMin: null, onBatterySec: 0, powerScheme: 'Balanced', reasonsSeen: [] },
  missing: []
}

const val = session('s-val', 'valorant', 'Valorant', 'VALORANT-Win64-Shipping.exe', valStart, 73, { ...sum(138), throttle }, [incHitch, incPing, incCpu])
const rob = session('s-rob', 'roblox', 'Roblox', 'RobloxPlayerBeta.exe', robloxStart, 42, sum(102))
const fort = session('s-fort', 'fortnite', 'Fortnite', 'FortniteClient-Win64-Shipping.exe', fortStart, 35, null)
fs.writeFileSync(path.join(dataDir, 'sessions.json'), JSON.stringify({ version: 5, sessions: [fort, rob, val], active: [], lag: { enabled: true, sensitivity: 'normal' } }, null, 2))

const fpsOf = (s) => (s.summary ? { frames: s.summary.frames, avgFps: s.summary.avgFps, low1Fps: s.summary.low1Fps, low01Fps: s.summary.low01Fps, spikes: s.summary.spikes, maxFrametimeMs: s.summary.maxFrametimeMs } : null)
const base = (s) => ({ sessionId: s.id, gameId: s.gameId, gameName: s.gameName, startedAt: s.startedAt, endedAt: s.endedAt, durationMs: s.durationMs, endReason: s.endReason, clockWarning: false, boost: false, fps: fpsOf(s), boostCheck: null, dismissed: false })
const ping = { target: 'Valorant: 185.40.64.65', host: '185.40.64.65', method: 'icmp', source: 'game', samples: 2190, received: 2187, lossPercent: 0.137, avgMs: 38.4, medianMs: 32, p95Ms: 52, minMs: 28, maxMs: 186, jitterMs: 4.2, spikes: 9, spikeThresholdMs: 82, verdict: 'good', worst: null }
const recorded = (o) => ({ frames: true, lagDetective: true, ping: true, blackBox: true, throttle: true, ...o })

const recapFile = {
  version: 1,
  settings: { notify: true },
  games: {
    valorant: [
      {
        ...base(val),
        ping,
        slowdowns: {
          v: 1,
          status: 'some',
          total: 3,
          hints: [],
          recorded: recorded({}),
          moments: [
            { kind: 'throttle', at: iso(hotAt), seconds: 180, value: null, normal: null, impact: 54, source: 'throttle', incidentId: null, cause: { type: 'throttle', kind: 'thermal', scope: 'gpu', tempC: 83, clockPct: 70, missing: [] }, evidence: [throttle.worst.text] },
            { kind: 'ping', at: incPing.at, seconds: 20, value: 180, normal: 32, impact: 19.73, source: 'lag', incidentId: 'inc-ping', cause: { type: 'kind', kind: 'network', sure: 'dominant', confidence: 0.7 }, evidence: [incPing.headline, ...incPing.causes[0].evidence] },
            { kind: 'fps-drop', at: incCpu.at, seconds: 8, value: 60, normal: 140, impact: 4.57, source: 'lag', incidentId: 'inc-cpu', cause: { type: 'program', name: 'chrome', what: 'cpu', pct: 40, sure: 'dominant', confidence: 0.78 }, evidence: [incCpu.headline, ...incCpu.causes[0].evidence] }
          ]
        }
      }
    ],
    roblox: [{ ...base(rob), ping: { ...ping, target: 'Cloudflare', host: '1.1.1.1', method: 'tcp', source: 'default', spikes: 0, maxMs: 41 }, slowdowns: { v: 1, status: 'smooth', total: 0, hints: [], recorded: recorded({}), moments: [] } }],
    fortnite: [{ ...base(fort), ping: null, slowdowns: { v: 1, status: 'no-data', total: 0, hints: ['frames', 'lag-off', 'ping-off'], recorded: recorded({ frames: false, lagDetective: false, ping: false, throttle: false }), moments: [] } }]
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
  const slow = win.locator('.recap-slow')
  const shot = async (name, el = card) => {
    await el.scrollIntoViewIfNeeded()
    await sleep(500)
    await el.screenshot({ path: path.join(outDir, `lagwhy-${name}.png`) })
    console.log('saved', name)
  }
  const dashboard = async () => {
    await win.locator('.nav-item', { hasText: /Dashboard|Pano|Gösterge/ }).first().click()
    await sleep(1200)
  }

  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', theme: 'dark', language: 'en' })
  await dashboard()
  await shot('basic-dark')
  await slow.getByRole('button', { name: 'See why' }).click()
  await sleep(500)
  await shot('basic-open-dark', slow)

  await win.setViewportSize({ width: 1440, height: 1800 })
  await set({ uiLevel: 'advanced', uiDebug: false })
  await shot('advanced-dark', slow)
  await set({ uiDebug: true })
  await shot('debug-dark', slow)
  await set({ uiDebug: false, theme: 'light' })
  await shot('advanced-light', slow)
  await set({ language: 'tr' })
  await shot('advanced-tr-light', slow)
  await set({ uiLevel: 'basic', theme: 'dark' })
  await win.setViewportSize({ width: 1440, height: 900 })
  await shot('basic-tr-dark')
  await set({ language: 'en', uiLevel: 'advanced' })

  // The Details link opens the session on the Sessions page with that incident open.
  await win.setViewportSize({ width: 1440, height: 1800 })
  await dashboard()
  await slow.getByRole('button', { name: /Details of the moment/ }).nth(2).click()
  await sleep(1800)
  await win.screenshot({ path: path.join(outDir, 'lagwhy-details-sessions.png') })
  console.log('saved details-sessions')
  const opened = await win.locator('#lag-inc-inc-cpu .lag-head[aria-expanded="true"]').count()
  if (opened !== 1) throw new Error(`the Details link did not open the incident (found ${opened})`)

  await win.setViewportSize({ width: 1440, height: 900 })
  await set({ uiLevel: 'basic' })
  await dashboard()
  await card.getByRole('button', { name: 'Hide this recap' }).click()
  await sleep(1200)
  await shot('smooth-basic-dark')
  await card.getByRole('button', { name: 'Hide this recap' }).click()
  await sleep(1200)
  await slow.getByRole('button', { name: 'See why' }).click()
  await sleep(500)
  await shot('no-data-basic-dark')
} finally {
  await app.close().catch((e) => console.error('close failed:', e.message))
  await sleep(1500)
  if (pid !== undefined && isAlive(pid)) {
    console.log('app still running, stopping PID', pid)
    process.kill(pid)
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
