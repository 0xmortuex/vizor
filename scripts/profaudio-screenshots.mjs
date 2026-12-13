// profaudio: screenshots of the sound choices of a game profile (output device, voice changer, app volumes).
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder,
//    like scripts/f-profiles-screenshots.mjs. Safe mode lists sample playback devices from memory: the real
//    default device and the real volumes of this PC are never read for a change or changed.
//  - game-profiles.json is pre-filled: Roblox has an output device, a voice preset and app volumes, and its last
//    run has a failed output step (an unplugged headset), so the failure notice shows.
//  - Dark and light themes, English and Turkish, Basic and Advanced.
//  - Closes the app it started, by its PID.
// Run: node scripts/profaudio-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-profaudio-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))

const at = (min) => new Date(Date.now() - min * 60000).toISOString()
const line = (min, event, kind, detail) => ({ at: at(min), gameId: 'roblox', gameName: 'Roblox', event, kind, detail })
fs.writeFileSync(
  path.join(dataDir, 'game-profiles.json'),
  JSON.stringify(
    {
      version: 1,
      profiles: {
        roblox: {
          resolution: null,
          filter: null,
          eye: null,
          mic: null,
          output: { id: '{0.0.0.00000000}.{sample-headset}', name: 'Headset Earphone (HyperX Cloud II)' },
          voice: { on: true, preset: 'robot' },
          volumes: [
            { app: 'discord.exe', volume: 60 },
            { app: 'spotify.exe', volume: 20 },
            { app: 'chrome.exe', mute: true }
          ],
          boost: null
        }
      },
      active: null,
      log: [
        line(31, 'start', null, null),
        line(31, 'apply-failed', 'output', 'USB Headset is not connected, so the output device was left as it is.'),
        line(31, 'applied', 'voice', 'Voice changer on: Robot'),
        line(31, 'applied', 'volumes', 'discord.exe 60%; spotify.exe 20%')
      ]
    },
    null,
    2
  )
)

const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir }
delete env.ELECTRON_RENDERER_URL
const app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [root], env, cwd: root })
const pid = app.process().pid
console.log('started app, PID', pid)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

try {
  const win = await app.firstWindow()
  await win.setViewportSize({ width: 1440, height: 900 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(3000)
  const set = async (patch) => {
    await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
    await sleep(700)
  }
  const openRoblox = async (games) => {
    await win.locator('.nav-item', { hasText: games }).first().click()
    await sleep(900)
    const row = win.locator('.game-row', { hasText: 'Roblox' }).first()
    // planc step 3: back to the list if a game page is open, then that game's Open button
    if (await win.locator('.lyt-crumbs button').count()) await win.locator('.lyt-crumbs button').first().click()
    await row.locator('.game-row-open').click()
    await sleep(1500)
    await win.evaluate(() => { for (const d of globalThis.document.querySelectorAll('details.lyt-fold')) d.open = true }) // planc step 3: the profile's other rows are in its fold
  }
  const shot = async (name, selector) => {
    await win.locator(selector).first().scrollIntoViewIfNeeded()
    await win.evaluate((sel) => {
      const doc = globalThis.document
      doc.querySelector(sel)?.scrollIntoView({ block: 'start' })
      // scrollIntoView may also scroll the window itself; the app never does, so it is put back.
      doc.documentElement.scrollTop = 0
      doc.body.scrollTop = 0
    }, selector)
    await sleep(600)
    await win.screenshot({ path: path.join(outDir, `profaudio-${name}.png`) })
    console.log('saved', name)
  }

  for (const [theme, lang] of [
    ['dark', 'en'],
    ['light', 'en'],
    ['dark', 'tr']
  ]) {
    await set({ theme, language: lang, uiStyle: 'soft', uiSize: 'normal', uiLevel: 'basic', uiDebug: false, navLayout: 'grouped' })
    await openRoblox(lang === 'tr' ? 'Oyunlar' : 'Games')
    await shot(`basic-${theme}-${lang}`, '[data-search-id="games.profile"]')
    await set({ uiLevel: 'advanced' })
    await shot(`advanced-${theme}-${lang}`, '.gp-vol')
  }
} finally {
  await app.close().catch(() => undefined)
  try {
    process.kill(pid)
  } catch {
    // already gone
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
