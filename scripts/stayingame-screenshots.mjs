// Screenshots of a game's "While this game is in front" section (stayingame), English and Turkish:
//  - a normal game (Roblox) with two switches on, the Windows key switch free;
//  - Valorant (kernel anti-cheat): the Windows key switch greyed with the reason.
// Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 (an in-memory PC: no clip, no hook,
// no setting written) and a throwaway data folder. Closes the app it started through Playwright, never by force.
// Run: node scripts/stayingame-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'
import { goPage, openGameRow } from './lib/probe-ui.mjs'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const TITLE = { en: 'While this game is in front', tr: 'Bu oyun öndeyken' }

const games = demo.games.map((g) => (g.name === 'Roblox' ? { ...g, stayInGame: { keepMouse: true, noStickyKeys: true } } : g))
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-stay-'))
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify({ ...demo, games }, null, 2))
const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir }
delete env.ELECTRON_RENDERER_URL
const app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [root], env, cwd: root })
try {
  const win = await app.firstWindow()
  await win.setViewportSize({ width: 1440, height: 1000 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(2500)
  for (const lang of ['en', 'tr']) {
    await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), { language: lang, theme: 'dark' })
    await sleep(800)
    await goPage(win, 'games')
    for (const [name, file] of [['Roblox', 'normal'], ['Valorant', 'valorant']]) {
      const content = await openGameRow(win, name)
      const head = content.locator('h2, h3', { hasText: TITLE[lang] }).first()
      await head.waitFor({ timeout: 15000 })
      await head.evaluate((el) => el.scrollIntoView({ block: 'start' }))
      await sleep(1200) // the anti-cheat list is read once
      await win.screenshot({ path: path.join(outDir, `stayingame-${file}-${lang}.png`) })
      console.log('saved', file, lang)
    }
  }
} finally {
  await app.close()
  fs.rmSync(dataDir, { recursive: true, force: true })
}
