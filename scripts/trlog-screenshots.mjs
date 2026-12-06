// Screenshots of the Turkish release notes (docs/screenshots/trlog-*.png): the "What's new" card and
// "See all changes" in Turkish, from CHANGELOG.tr.md.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder:
//    nothing is contacted or installed (the updater is never created in safe mode).
//  - data.json exists before the start (an existing install). The first run has no updates.json, so the card
//    comes through the real start path; the second seeds the next version's notes as pending.
//  - --prefix <name> changes the file prefix (used for a build made with a Turkish file missing a version,
//    to show the English-only note).
//  - Closes the app it started, by its PID.
// Run: node scripts/trlog-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
const p = process.argv.indexOf('--prefix')
const prefix = p >= 0 ? process.argv[p + 1] : 'trlog'
fs.mkdirSync(outDir, { recursive: true })
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const isAlive = (p) => {
  try {
    process.kill(p, 0)
    return true
  } catch {
    return false
  }
}

async function session(seed, run) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-trlog-'))
  fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))
  for (const [name, value] of Object.entries(seed)) fs.writeFileSync(path.join(dataDir, name), JSON.stringify(value, null, 2))
  const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir }
  delete env.ELECTRON_RENDERER_URL
  const app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [root], env, cwd: root })
  const pid = app.process().pid
  console.log('started app, PID', pid)
  try {
    const win = await app.firstWindow()
    await win.setViewportSize({ width: 1440, height: 900 })
    await win.waitForSelector('.nav-item', { timeout: 20000 })
    await sleep(2500)
    const set = async (patch) => {
      await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
      await sleep(700)
    }
    const nav = async (label) => {
      await win.locator('.nav-item', { hasText: label }).first().click()
      await sleep(900)
    }
    const shot = async (name) => {
      await sleep(500)
      await win.screenshot({ path: path.join(outDir, `${prefix}-${name}.png`) })
      console.log('saved', name)
    }
    const reveal = async (selector) => {
      await win.locator(selector).first().scrollIntoViewIfNeeded()
      await sleep(400)
    }
    await run({ win, set, nav, shot, reveal })
  } finally {
    await app.close().catch((e) => console.error('close failed:', e.message))
    await sleep(1500)
    if (pid !== undefined && isAlive(pid)) {
      console.log('app still running, stopping PID', pid)
      process.kill(pid)
    }
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
}

const guide = { version: 1, boostGuideOpen: false, tourSeenVersion: 1, wizard: 'done' }
const settings = { language: 'tr', uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', theme: 'warm-stone' }

const allChanges = async ({ win, nav, shot, reveal }, name) => {
  await nav('Ayarlar')
  await reveal('[data-search-id="settings.updates"]')
  await win.getByRole('button', { name: 'Tüm değişiklikleri gör' }).first().click()
  await sleep(800)
  await shot(name)
  await win.keyboard.press('Escape')
  await sleep(400)
}

// 1. An existing install starts 2.4.36 for the first time with updates.json: its notes in Turkish.
await session({ 'guide.json': guide }, async (s) => {
  await s.set(settings)
  await s.nav('Genel bakış')
  await s.shot('dashboard-tr')
  await allChanges(s, 'changelog-tr')
})

// 2. The next version's notes pending on the Dashboard (as after the update to it), in Turkish.
await session(
  {
    'guide.json': guide,
    'updates.json': { version: 1, autoCheck: true, channel: 'stable', lastCheckAt: null, lastError: null, lastRunVersion: '2.4.36', whatsNew: { version: '2.4.37', dismissed: false } }
  },
  async (s) => {
    await s.set(settings)
    await s.nav('Genel bakış')
    await s.shot('dashboard-next-tr')
  }
)
