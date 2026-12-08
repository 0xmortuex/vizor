// hpeq: screenshots of the Headphone EQ card (Audio › App volumes).
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder,
//    like scripts/footeq-screenshots.mjs. Safe mode uses a fake AutoEq (made-up models, no network) and a
//    pretend Equalizer APO folder inside that data folder; the real ones are never read or written.
//  - Search results (Basic), on with the Game EQ stacked (dark, light, Turkish), Compare, Advanced + Debug,
//    EAPO missing, and AutoEq unreachable (VIZOR_AUTOEQ_FAKE=offline).
//  - Closes the apps it started, by their PID.
// Run: node scripts/hpeq-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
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
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-hpeq-'))
  fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))
  const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir, ...extraEnv }
  delete env.ELECTRON_RENDERER_URL
  const app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [root], env, cwd: root })
  const pid = app.process().pid
  console.log('started app, PID', pid)
  try {
    const win = await app.firstWindow()
    await win.setViewportSize({ width: 1440, height: 1800 })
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
const openTab = async (win, audio, tab) => {
  await win.locator('.nav-item', { hasText: 'Dashboard' }).first().click().catch(() => undefined)
  await sleep(500)
  await win.locator('.nav-item', { hasText: audio }).first().click()
  await sleep(900)
  await win.locator('.audio-tabs').getByRole('button', { name: tab, exact: true }).click()
  await sleep(1500)
}
const card = (win) => win.locator('[data-search-id="audio.hpeq"]')
const shotCard = async (win, name) => {
  await card(win).evaluate((el) => el.scrollIntoView({ block: 'start' }))
  await sleep(700)
  await card(win).screenshot({ path: path.join(outDir, `hpeq-${name}.png`) })
  console.log('saved', name)
}
const search = async (win, text) => {
  const box = card(win).locator('input[type="search"]')
  await box.fill('')
  await box.type(text, { delay: 30 })
  await sleep(1500)
}

await withApp({}, async (win) => {
  await set(win, { uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'en', theme: 'dark' })
  await openTab(win, 'Audio', 'App volumes')
  await search(win, 'arctis')
  await shotCard(win, 'search-dark')
  await card(win).getByRole('button', { name: /SteelSeries Arctis Nova 5/ }).click()
  await sleep(1500)
  await win.evaluate(async () => {
    await globalThis.vizor.invoke('hpeq:setEnabled', true)
    await globalThis.vizor.invoke('footeq:choose', 'footsteps')
    await globalThis.vizor.invoke('footeq:connect')
  })
  await sleep(900)
  await search(win, '')
  await shotCard(win, 'on-dark')
  await card(win).getByRole('button', { name: 'Compare', exact: true }).click()
  await sleep(1200)
  await shotCard(win, 'compare-dark')
  await card(win).getByRole('button', { name: 'Back to corrected', exact: true }).click()
  await sleep(900)
  await set(win, { theme: 'light' })
  await shotCard(win, 'on-light')
  await set(win, { language: 'tr', theme: 'dark' })
  await openTab(win, 'Ses', 'Uygulama ses düzeyleri')
  await shotCard(win, 'on-tr')
  await set(win, { language: 'en', uiLevel: 'advanced', uiDebug: true })
  await openTab(win, 'Audio', 'App volumes')
  await shotCard(win, 'advanced-debug')
})

await withApp({ VIZOR_EAPO_FAKE: 'missing' }, async (win) => {
  await set(win, { uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'en', theme: 'dark' })
  await openTab(win, 'Audio', 'App volumes')
  await shotCard(win, 'missing')
})

await withApp({ VIZOR_AUTOEQ_FAKE: 'offline' }, async (win) => {
  await set(win, { uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'en', theme: 'dark' })
  await openTab(win, 'Audio', 'App volumes')
  await search(win, 'arctis')
  await sleep(800)
  await shotCard(win, 'offline')
})
