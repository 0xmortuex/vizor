// volmerge: screenshots of a game's app volumes in "When I play this game": the mixer's own rule for the game
// (the same one Audio › App volumes edits), and a check that a change made there IS the mixer rule.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder.
//    Windows' audio sessions are a JSON file (VIZOR_MIXER_FAKE), so no volume on this PC is read or changed.
//  - game-profiles.json is as v2.4.38 wrote it: Roblox's profile has app volumes and no mixer rule (moved at
//    start-up), Valorant's has app volumes AND a mixer rule (the rule is kept, the profile's copy dropped, said).
//  - Dark and light in English, dark in Turkish; Advanced (where the rule editor is) and the Debug log.
//  - Closes the app it started, by its PID.
// Run: node scripts/volmerge-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-volmerge-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))

const session = (exe, name, volume, pid) => ({ id: `{shots}|${exe}|${pid}`, pid, exe, name, volume, muted: false, state: 1, system: false })
const fakeFile = path.join(dataDir, 'fake-audio.json')
fs.writeFileSync(fakeFile, JSON.stringify({ sessions: [session('discord.exe', 'Discord', 0.8, 1001), session('spotify.exe', 'Spotify', 0.9, 1002), session('chrome.exe', 'Chrome', 0.5, 1003)] }, null, 2))

const none = { resolution: null, filter: null, eye: null, mic: null, output: null, voice: null, volumes: null, boost: null }
fs.writeFileSync(
  path.join(dataDir, 'game-profiles.json'),
  JSON.stringify(
    {
      version: 1,
      profiles: {
        roblox: { ...none, output: { id: '{0.0.0.00000000}.{sample-headset}', name: 'Headset Earphone (HyperX Cloud II)' }, volumes: [{ app: 'discord.exe', volume: 60 }, { app: 'spotify.exe', volume: 20 }] },
        valorant: { ...none, mic: 'Clear', volumes: [{ app: 'discord.exe', volume: 15 }] }
      },
      active: null,
      log: []
    },
    null,
    2
  )
)
fs.writeFileSync(path.join(dataDir, 'mixer.json'), JSON.stringify({ version: 1, rules: { valorant: { entries: [{ app: 'discord.exe', volume: 40 }] } }, held: [], games: {} }, null, 2))

const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir, VIZOR_MIXER_FAKE: fakeFile }
delete env.ELECTRON_RENDERER_URL
const app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [root], env, cwd: root })
const pid = app.process().pid
console.log('started app, PID', pid)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let failed = false
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
  if (!ok) failed = true
}

try {
  const win = await app.firstWindow()
  await win.setViewportSize({ width: 1440, height: 900 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(3000)
  const invoke = (channel, ...args) => win.evaluate(([c, a]) => globalThis.vizor.invoke(c, ...a), [channel, args])
  const set = async (patch) => {
    await invoke('settings:update', patch)
    await sleep(700)
  }
  const openGame = async (games, name) => {
    await win.locator('.nav-item', { hasText: games }).first().click()
    await sleep(900)
    const row = win.locator('.game-row', { hasText: name }).first()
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
    await win.screenshot({ path: path.join(outDir, `volmerge-${name}.png`) })
    console.log('saved', name)
  }

  // The start-up moved Roblox's profile volumes into its mixer rule and kept Valorant's rule.
  const snap = await invoke('mixer:snapshot')
  check(JSON.stringify(snap.rules.roblox?.entries) === JSON.stringify([{ app: 'discord.exe', volume: 60 }, { app: 'spotify.exe', volume: 20 }]), 'Roblox: the profile\'s app volumes became its mixer rule')
  check(JSON.stringify(snap.rules.valorant?.entries) === JSON.stringify([{ app: 'discord.exe', volume: 40 }]), 'Valorant: its mixer rule was kept')
  const notices = JSON.stringify(await invoke('notifications:get'))
  check(notices.includes('discord.exe 15%') && notices.includes('discord.exe 40%'), 'the notification centre says which copy was dropped and which rule was kept')

  for (const [theme, lang] of [
    ['dark', 'en'],
    ['light', 'en'],
    ['dark', 'tr']
  ]) {
    await set({ theme, language: lang, uiStyle: 'soft', uiSize: 'normal', uiLevel: 'advanced', uiDebug: false, navLayout: 'grouped' })
    await openGame(lang === 'tr' ? 'Oyunlar' : 'Games', 'Roblox')
    await shot(`sound-${theme}-${lang}`, '.gp-vol')
  }

  // Debug: the log line that says what the start-up did with Valorant's copy.
  await set({ language: 'en', theme: 'dark', uiDebug: true })
  await openGame('Games', 'Valorant')
  await shot('log-dropped-dark-en', '.gp-log')
  await set({ uiDebug: false })

  // Edit from the profile panel: add Chrome at 30% to Roblox's rule and save. It must be the mixer rule.
  await openGame('Games', 'Roblox')
  const panel = win.locator('.gp-vol').first()
  await panel.locator('input[list]').fill('chrome.exe')
  await panel.getByRole('button', { name: 'Add program', exact: true }).click()
  await panel.getByRole('combobox', { name: 'Volume for chrome.exe' }).selectOption('30')
  await panel.getByRole('button', { name: 'Save rule', exact: true }).click()
  await sleep(1200)
  const after = await invoke('mixer:snapshot')
  check(after.rules.roblox?.entries.some((e) => e.app === 'chrome.exe' && e.volume === 30) === true, 'saving in the profile panel changed the mixer rule')
  const prof = await invoke('profiles:get')
  check(!('volumes' in (prof.profiles.roblox ?? {})), 'the game profile has no app volumes of its own')
  await shot('edited-dark-en', '.gp-vol')

  // The same rule on Audio › App volumes.
  await win.locator('.nav-item', { hasText: 'Audio' }).first().click()
  await sleep(900)
  await win.locator('.audio-tabs').getByRole('button', { name: 'App volumes', exact: true }).click()
  await sleep(1500)
  const robloxRule = win.locator('.mixer-rule', { hasText: 'Roblox' }).first()
  check((await robloxRule.locator('.mixer-rule-app', { hasText: 'chrome.exe' }).count()) === 1, 'Audio › App volumes shows the same rule (chrome.exe added from the profile panel)')
  await robloxRule.scrollIntoViewIfNeeded()
  await sleep(500)
  await win.screenshot({ path: path.join(outDir, 'volmerge-audio-same-rule-dark-en.png') })
  console.log('saved audio-same-rule-dark-en')
} finally {
  await app.close().catch(() => undefined)
  try {
    process.kill(pid)
  } catch {
    // already gone
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
if (failed) process.exitCode = 1
