// appout: screenshots of "Each app's device" on the Audio page's App volumes tab (dark, light, Turkish,
// Advanced + Debug with the input column, a game's rule with an output device, and the "Not supported
// on this Windows version" state).
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1, a throwaway data folder and
//    VIZOR_APPOUT_FAKE=<json file> (sample apps and devices): nothing on this PC is read or changed.
//  - Closes the app it started, by its PID.
// Run: node scripts/appout-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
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
const isAlive = (p) => {
  try {
    process.kill(p, 0)
    return true
  } catch {
    return false
  }
}

async function session(fake, run) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-appout-'))
  const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
  fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))
  const fakeFile = path.join(dataDir, 'appout-fake.json')
  fs.writeFileSync(fakeFile, JSON.stringify(fake, null, 2))
  const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir, VIZOR_APPOUT_FAKE: fakeFile }
  delete env.ELECTRON_RENDERER_URL
  const app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [root], env, cwd: root })
  const pid = app.process().pid
  console.log('started app, PID', pid)
  try {
    const win = await app.firstWindow()
    await win.setViewportSize({ width: 1440, height: 1800 })
    await win.waitForSelector('.nav-item', { timeout: 20000 })
    await sleep(3000)
    const set = async (patch) => {
      await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
      await sleep(900)
    }
    const openTab = async () => {
      await win.locator('.nav-item', { hasText: 'Audio' }).first().click()
      await sleep(1500)
      await win.locator('.audio-views .subnav-item[data-view="devices"]').first().click()
      await sleep(2500)
    }
    const shot = async (name, locate = (w) => w.locator('[data-search-id="audio.appout"]')) => {
      const card = locate(win).first()
      await card.evaluate((el) => el.scrollIntoView({ block: 'center' }))
      await sleep(900)
      await card.screenshot({ path: path.join(outDir, `appout-${name}.png`) })
      console.log('saved', name)
    }
    await run({ win, set, openTab, shot })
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

await session({ build: 26100 }, async ({ win, set, openTab, shot }) => {
  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'en', theme: 'dark' })
  await openTab()
  await shot('before')
  // Spotify to the speakers: the row shows "Changed by Vizor" and the restart note.
  await win.evaluate(() => globalThis.vizor.invoke('appout:set', { exe: 'spotify.exe', flow: 'output', id: '{0.0.0.00000000}.{sample-speakers}' }))
  await openTab()
  await shot('dark')
  await set({ theme: 'light' })
  await shot('light')
  await set({ language: 'tr', theme: 'dark' })
  await sleep(1500)
  await shot('tr')
  await set({ language: 'en', uiLevel: 'advanced', uiDebug: true })
  await sleep(1500)
  await shot('advanced-debug')
  // A game's rule (the mixer's rule): Discord to the headset while the game runs.
  const gameId = 'valorant' // in scripts/demo-data.json
  if (gameId) {
    await win.evaluate(
      (id) => globalThis.vizor.invoke('mixer:saveRule', { gameId: id, entries: [{ app: 'discord.exe', volume: 70, output: { id: '{0.0.0.00000000}.{sample-headset}', name: 'Headset Earphone (HyperX Cloud II)' } }, { app: 'spotify.exe', output: { id: '{0.0.0.00000000}.{sample-speakers}', name: 'Speakers (Realtek(R) Audio)' } }] }),
      gameId
    )
    await openTab()
    await shot('rule', (w) => w.locator('.mixer-rule', { hasText: 'Valorant' }))
  } else console.log('no game in the demo data: rule shot skipped')
  await set({ uiLevel: 'basic', uiDebug: false })
})

await session({ build: 16299, unsupported: 'Not supported on this Windows version (build 16299). Windows 10 version 1803 (build 17134) or later is needed.' }, async ({ set, openTab, shot }) => {
  await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'en', theme: 'dark' })
  await openTab()
  await shot('unsupported')
})
