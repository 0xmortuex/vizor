// wifiscan: screenshots of Network › Wi-Fi with the "Network scans" cause at Yes and the "Pause scanning while I play"
// switch, before and after Turn on, in English and Turkish.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1, a throwaway data folder and a netq
//    fixture: one canned Wi-Fi reading, 12 minutes of past pings with a spike every 60 s, Windows Location on.
//    Safe mode pauses scanning on a fake interface in memory; nothing on this PC is changed.
//  - Closes the app it started, by its PID.
// Run: node scripts/i-wifiscan-screenshots.mjs [--out <dir>]   (default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'
import { goPage, setLevel } from './lib/probe-ui.mjs'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-wifiscan-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))

const iface = [
  'There is 1 interface on the system: ',
  '',
  '    Name                   : Wi-Fi',
  '    Description            : Intel(R) Wi-Fi 6 AX201 160MHz',
  '    GUID                   : 11111111-2222-3333-4444-555555555555',
  '    Physical address       : aa:bb:cc:dd:ee:ff',
  '    State                  : connected',
  '    SSID                   : HomeNet',
  '    BSSID                  : 11:22:33:44:55:66',
  '    Network type           : Infrastructure',
  '    Radio type             : 802.11ax',
  '    Band                   : 5 GHz',
  '    Channel                : 44',
  '    Receive rate (Mbps)    : 866.7',
  '    Transmit rate (Mbps)   : 780',
  '    Signal                 : 88%',
  '    Profile                : HomeNet'
]
// 12 minutes, one ping a second at about 22 ms, a 2 s spike every 60 s with one scan missed, and two random spikes
// (one falls inside a scan spike): the card says 11 of 12.
const pastPings = Array.from({ length: 720 }, (_, s) => {
  const beat = s % 60
  if (s > 20 && (beat === 30 || beat === 31) && s !== 210 && s !== 211) return 180 + (s % 7) * 10
  if (s === 95 || s === 400) return 240
  return 20 + (s % 5)
})
const fixture = path.join(dataDir, 'netq-fixture.json')
fs.writeFileSync(fixture, JSON.stringify({ wifi: { interfaces: [iface], networks: [], powerSaving: { ac: 0, dc: 0 }, locationOn: true, pastPings } }))

const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir, VIZOR_NETQ_FIXTURE: fixture }
delete env.ELECTRON_RENDERER_URL
const app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [root], env, cwd: root })
const pid = app.process().pid
console.log('started app, PID', pid)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

try {
  const win = await app.firstWindow()
  await win.setViewportSize({ width: 1440, height: 900 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(2500)
  const set = async (patch) => {
    await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
    await sleep(900)
  }
  const shot = async (name) => {
    const card = win.locator('[data-search-id="p.perf.netq.wifi.network.wifi.lagTitle"]').first()
    await card.scrollIntoViewIfNeeded()
    await sleep(500)
    await card.screenshot({ path: path.join(outDir, `i-wifiscan-${name}.png`) })
    console.log('saved', name)
  }
  await set({ uiLevel: 'advanced', uiDebug: false, navLayout: 'grouped', language: 'en', theme: 'dark' })
  await setLevel(win, 'advanced')
  await goPage(win, 'network')
  await win.locator('.subnav [data-view="wifi"]').first().click()
  await win.locator('[data-cause="scan"]').waitFor({ timeout: 20000 })
  await shot('en-off')
  await win.getByRole('button', { name: 'Turn on', exact: true }).click()
  await win.getByRole('button', { name: 'Turn off', exact: true }).waitFor({ timeout: 10000 })
  await shot('en-on')
  await set({ language: 'tr' })
  await sleep(5500) // the tab polls every 5 s
  await shot('tr-on')
  await win.getByRole('button', { name: 'Kapat', exact: true }).click()
  await win.getByRole('button', { name: 'Aç', exact: true }).waitFor({ timeout: 10000 })
  await shot('tr-off')
} finally {
  await app.close().catch(() => undefined)
  await sleep(2000) // let Windows release the data folder
  fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 })
}
