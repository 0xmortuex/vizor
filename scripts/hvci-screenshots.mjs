// Screenshots of the Memory integrity advice (hvci), dark theme, Turkish, Advanced level:
//  - needed-off: Valorant (Riot Vanguard) in the library, Memory integrity off  -> "needs to be on", with the setting path
//  - kept-on:    Valorant in the library, Memory integrity on                    -> "kept on because Valorant needs it"
//  - none-on:    no such game, Memory integrity on                               -> the usual trade-off advice (unchanged)
//  - info-off:   the Boost page's "Windows settings" info row (Debug level) with Valorant in the library (this PC's real, read-only value)
// Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1, a throwaway data folder and
// VIZOR_HVCI_FIXTURE=on|off (safe mode only: the setup check reads Memory integrity as on/off; nothing is changed).
// Closes the app it started, by its PID.
// Run: node scripts/hvci-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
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
const TITLE_TR = 'Bellek bütünlüğü (çekirdek yalıtımı)'

async function run(name, games, fixture, what) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-hvci-'))
  fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify({ ...demo, games }, null, 2))
  const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir, VIZOR_HVCI_FIXTURE: fixture }
  delete env.ELECTRON_RENDERER_URL
  const app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [root], env, cwd: root })
  const pid = app.process().pid
  try {
    const win = await app.firstWindow()
    await win.setViewportSize({ width: 1440, height: 1000 })
    await win.waitForSelector('.nav-item', { timeout: 20000 })
    await sleep(2500)
    await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), { language: 'tr', theme: 'dark', uiLevel: 'advanced', uiDebug: what === 'info' })
    await sleep(800)
    await win.locator('.nav-item[data-nav="boost"]').first().click()
    if (what === 'setup') {
      const row = win.locator('li.doctor-row', { hasText: TITLE_TR }).first()
      await row.waitFor({ timeout: 60000 })
      await row.scrollIntoViewIfNeeded()
      await row.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    } else {
      const cell = win.locator('td', { hasText: TITLE_TR }).first()
      await cell.waitFor({ timeout: 60000 })
      await cell.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    }
    await sleep(800)
    await win.screenshot({ path: path.join(outDir, `hvci-${name}.png`) })
    console.log('saved', name)
  } finally {
    await app.close().catch(() => undefined)
    await sleep(1000)
    if (isAlive(pid)) process.kill(pid)
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
}

const valorantFirst = [...demo.games.filter((g) => g.name === 'Valorant'), ...demo.games.filter((g) => g.name !== 'Valorant')]
const withoutValorant = demo.games.filter((g) => g.name !== 'Valorant')
const only = process.argv.includes('--info-only')
if (!only) {
  await run('needed-off-tr', valorantFirst, 'off', 'setup')
  await run('kept-on-tr', valorantFirst, 'on', 'setup')
  await run('none-on-tr', withoutValorant, 'on', 'setup')
}
await run('info-off-tr', valorantFirst, 'off', 'info')
