// Screenshots of game profiles ("When I play this game" in a game's row on the Games page).
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder,
//    like scripts/foundation-screenshots.mjs. Nothing on this PC is changed and the installed profile is never used.
//  - game-profiles.json is pre-filled: a profile for Roblox, a log with a failed step, and a profile left "on"
//    so the start-up put-back shows in the log.
//  - Closes the app it started, by its PID.
// Run: node scripts/f-profiles-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-f-profiles-'))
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
          resolution: { width: 1440, height: 1080 },
          filter: { kind: 'look', look: 'vivid' },
          eye: { on: true, level: 40 },
          mic: 'Clear',
          boost: 'on'
        },
        valorant: { resolution: null, filter: null, eye: { on: false }, mic: null, boost: null }
      },
      active: {
        gameId: 'roblox',
        gameName: 'Roblox',
        startedAt: at(30),
        steps: [{ kind: 'resolution', before: '1920 x 1080', after: '1440 x 1080', token: { width: 1920, height: 1080 }, journalId: 'j-demo' }]
      },
      log: [
        line(31, 'start', null, null),
        line(31, 'applied', 'resolution', '1440 x 1080'),
        line(31, 'applied', 'filter', 'Vivid'),
        line(31, 'already', 'eye', 'On, strength 40'),
        line(31, 'apply-failed', 'mic', 'The microphone engine is not running.'),
        line(31, 'applied', 'boost', 'Boost on')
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
  const openRoblox = async () => {
    await win.locator('.nav-item', { hasText: 'Games' }).first().click()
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
    await win.screenshot({ path: path.join(outDir, `f-profiles-${name}.png`) })
    console.log('saved', name)
  }

  await set({ theme: 'warm-stone', uiStyle: 'soft', uiSize: 'normal', uiLevel: 'basic', uiDebug: false, navLayout: 'grouped' })
  await openRoblox()
  await shot('basic', '[data-search-id="games.profile"]')

  await set({ uiLevel: 'advanced', uiDebug: false })
  await shot('advanced', '[data-search-id="games.profile"]')

  await set({ uiDebug: true })
  await shot('debug-log', '.gp-log')

  await set({ theme: 'light-blue', uiDebug: false })
  await shot('light', '[data-search-id="games.profile"]')

  await set({ theme: 'nvidia', uiStyle: 'hud', uiSize: 'large', uiLevel: 'basic' })
  await shot('hud-large', '[data-search-id="games.profile"]')
} finally {
  await app.close().catch(() => undefined)
  try {
    process.kill(pid)
  } catch {
    // already gone
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
