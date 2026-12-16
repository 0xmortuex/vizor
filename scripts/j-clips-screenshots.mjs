// Screenshots of the Discord Clips warning (plan J, Clips A): the History row and the in-app notification, English and Turkish.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder.
//    VIZOR_CLIPS_FIXTURE=56 feeds a made-up Discord Clips recorder at 56 % of a core, so Discord is not needed.
//  - The "games" are stand-ins: copies of node.exe named gccclipsprobe-en.exe / -tr.exe (names no real program has),
//    started by this script and ended by their exact PID after ~70 s (the rule needs a minute of play).
//    Each language has its own game: the warning is said once per game.
//  - Closes the app it started through Electron (no force-kill).
// Run: node scripts/j-clips-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'
import { endPidIfUnder } from './lib/probe-stop.mjs'
import { goPage } from './lib/probe-ui.mjs'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-j-clips-'))
const dataDir = path.join(work, 'data')
const standInDir = path.join(work, 'standins')
fs.mkdirSync(dataDir)
fs.mkdirSync(standInDir)
const exeOf = (lang) => `gccclipsprobe-${lang}.exe`
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
demo.games = [
  ['en', 'Roblox Probe'],
  ['tr', 'Roblox Deneme']
].map(([lang, name]) => ({
  id: `probe-clips-${lang}`,
  name,
  exe: exeOf(lang),
  bypassProfileId: null,
  boost: { enabled: false, auto: false, closeApps: [], suspendApps: [], raisePriority: true, powerPlan: 'none', relaunchClosed: true },
  gammaPreset: 'off',
  overlay: false
}))
demo.settings = { ...demo.settings, language: 'en' }
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))

const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir, VIZOR_CLIPS_FIXTURE: '56' }
delete env.ELECTRON_RENDERER_URL
const app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [root], env, cwd: root })
console.log('started app, PID', app.process().pid)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let standIn = null

try {
  const win = await app.firstWindow()
  await win.setViewportSize({ width: 1440, height: 900 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(2000)
  const sessions = () => win.evaluate(() => globalThis.vizor.invoke('sessions:get'))
  const waitFor = async (what, ok) => {
    for (let n = 0; n < 60; n++) {
      if (ok(await sessions())) return
      await sleep(500)
    }
    throw new Error(`timed out waiting for: ${what}`)
  }


  const shoot = async (lang) => {
    // the language first: the notification is written in the language of the moment it happens
    await win.evaluate((l) => globalThis.vizor.invoke('settings:update', { language: l }), lang)
    await sleep(800)
    // the stand-in game starts, Vizor sees it; the warning needs a minute of play
    const file = path.join(standInDir, exeOf(lang))
    fs.copyFileSync(process.execPath, file)
    const before = (await sessions()).sessions.length
    standIn = spawn(file, ['-e', 'setTimeout(() => {}, 600000)'], { stdio: 'ignore', windowsHide: true })
    console.log('started stand-in PID', standIn.pid)
    await waitFor('the game session to start', (s) => s.active.length === 1)
    await sleep(70000)
    console.log('stand-in', endPidIfUnder(standIn.pid, standInDir).reason)
    standIn = null
    await waitFor('the Discord Clips note on the session', (s) => s.sessions.length > before && s.sessions[0]?.clips !== undefined)
    const rec = (await sessions()).sessions[0]
    console.log('session:', rec.durationMs, 'ms', JSON.stringify(rec.clips))
    await goPage(win, 'sessions')
    await win.locator('[role="tab"][data-view="history"]').click()
    await sleep(800)
    await win.locator('.sessions-row').first().screenshot({ path: path.join(outDir, `clips-history-${lang}.png`) })
    await win.screenshot({ path: path.join(outDir, `clips-page-${lang}.png`) })
    await win.locator('button.notice-bell').click()
    await sleep(600)
    await win.locator('.notice-panel').screenshot({ path: path.join(outDir, `clips-notice-${lang}.png`) })
    await win.keyboard.press('Escape')
    await sleep(300)
    console.log('saved', lang)
  }
  await shoot('en')
  await shoot('tr')
} finally {
  if (standIn) console.log('stand-in', endPidIfUnder(standIn.pid, standInDir).reason)
  await app.close()
  fs.rmSync(work, { recursive: true, force: true })
}
