// footeq: screenshots of the Game EQ card (Audio › App volumes) and the Game EQ choice of a game profile.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder,
//    like scripts/foundation-screenshots.mjs. Safe mode uses a pretend Equalizer APO folder inside that data
//    folder (VIZOR_EAPO_FAKE=missing: EAPO not installed); the real one is never read or written.
//  - Not connected / connected (dark, light, Turkish), Advanced + Debug, EAPO missing, and Roblox's profile.
//  - Closes the apps it started, by their PID.
// Run: node scripts/footeq-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))

async function withApp(extraEnv, work) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-footeq-'))
  fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))
  const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir, ...extraEnv }
  delete env.ELECTRON_RENDERER_URL
  const app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [root], env, cwd: root })
  const pid = app.process().pid
  console.log('started app, PID', pid)
  try {
    const win = await app.firstWindow()
    await win.setViewportSize({ width: 1440, height: 1600 })
    await win.waitForSelector('.nav-item', { timeout: 20000 })
    await sleep(3000)
    await work(win)
  } finally {
    await app.close().catch(() => undefined)
    try {
      process.kill(pid)
    } catch {
      // already gone
    }
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
}

const set = async (win, patch) => {
  await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
  await sleep(900)
}
const openEq = async (win, audio, tab) => {
  await win.locator('.nav-item', { hasText: 'Dashboard' }).first().click().catch(() => undefined)
  await sleep(500)
  await win.locator('.nav-item', { hasText: audio }).first().click()
  await sleep(900)
  await win.locator('.audio-tabs').getByRole('button', { name: tab, exact: true }).click()
  await sleep(1500)
}
const shotCard = async (win, name) => {
  const card = win.locator('[data-search-id="audio.footeq"]')
  await card.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await sleep(700)
  await card.screenshot({ path: path.join(outDir, `footeq-${name}.png`) })
  console.log('saved', name)
}

await withApp({}, async (win) => {
  await set(win, { uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'en', theme: 'dark' })
  await openEq(win, 'Audio', 'App volumes')
  await shotCard(win, 'not-connected-dark')
  await win.evaluate(async () => {
    await globalThis.vizor.invoke('footeq:choose', 'footsteps')
    await globalThis.vizor.invoke('footeq:connect')
  })
  await sleep(900)
  await shotCard(win, 'connected-dark')
  await set(win, { theme: 'light' })
  await shotCard(win, 'connected-light')
  await set(win, { language: 'tr', theme: 'dark' })
  await openEq(win, 'Ses', 'Uygulama ses düzeyleri')
  await shotCard(win, 'connected-tr')
  await set(win, { language: 'en', uiLevel: 'advanced', uiDebug: true })
  await win.evaluate(() => globalThis.vizor.invoke('footeq:choose', 'custom'))
  await openEq(win, 'Audio', 'App volumes')
  await shotCard(win, 'advanced-debug')
  // Roblox's profile with a Game EQ choice.
  await set(win, { uiLevel: 'basic', uiDebug: false })
  await win.evaluate(() =>
    globalThis.vizor.invoke('profiles:set', 'roblox', { resolution: null, filter: null, eye: null, mic: null, output: null, voice: null, boost: null, eq: { preset: 'footsteps' } })
  )
  await win.locator('.nav-item', { hasText: 'Games' }).first().click()
  await sleep(900)
  const row = win.locator('.game-row', { hasText: 'Roblox' }).first()
  // planc step 3: back to the list if a game page is open, then that game's Open button
  if (await win.locator('.lyt-crumbs button').count()) await win.locator('.lyt-crumbs button').first().click()
  await row.locator('.game-row-open').click()
  await sleep(1500)
  await win.evaluate(() => { for (const d of globalThis.document.querySelectorAll('details.lyt-fold')) d.open = true }) // planc step 3: the profile's other rows are in its fold
  const field = win.locator('[data-search-id="games.profile.eq"]')
  await field.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await sleep(700)
  await win.locator('[data-search-id="games.profile"]').first().screenshot({ path: path.join(outDir, 'footeq-profile.png') })
  console.log('saved profile')
})

await withApp({ VIZOR_EAPO_FAKE: 'missing' }, async (win) => {
  await set(win, { uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'en', theme: 'dark' })
  await openEq(win, 'Audio', 'App volumes')
  await shotCard(win, 'missing')
})
