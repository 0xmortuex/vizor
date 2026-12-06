// Screenshots of the Doctor's anti-cheat rows (uxfix): the vulnerable-driver block list off, with and without
// a game whose anti-cheat needs it (Valorant / Riot Vanguard), in Basic and Debug, in Turkish.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1, a throwaway data folder and
//    VIZOR_ACGATE_FIXTURE=blocklist-off (a clean PC whose block list is off; nothing on this PC is read for it).
//  - Closes the app it started, by its PID.
// Run: node scripts/uxfix-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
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

async function run(caseName, games) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-uxfix-'))
  fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify({ ...demo, games }, null, 2))
  const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir, VIZOR_ACGATE_FIXTURE: 'blocklist-off' }
  delete env.ELECTRON_RENDERER_URL
  const app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [root], env, cwd: root })
  const pid = app.process().pid
  try {
    const win = await app.firstWindow()
    await win.setViewportSize({ width: 1440, height: 1000 })
    await win.waitForSelector('.nav-item', { timeout: 20000 })
    await sleep(2500)
    const set = async (patch) => {
      await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
      await sleep(700)
    }
    const shot = async (name, open) => {
      await win.locator('.nav-item[data-nav="doctor"]').first().click()
      await win.waitForSelector('[data-testid="doctor-acgate-blocklist"]', { timeout: 30000 })
      await sleep(800)
      const row = win.locator('[data-testid="doctor-acgate-blocklist"]')
      if (open) await row.locator('summary').click()
      await row.scrollIntoViewIfNeeded()
      await win.evaluate(() => globalThis.document.querySelector('[data-testid="doctor-acgate-blocklist"]')?.scrollIntoView({ block: 'center' }))
      await sleep(500)
      await win.screenshot({ path: path.join(outDir, `uxfix-${name}.png`) })
      console.log('saved', name)
    }
    await set({ language: 'tr', uiLevel: 'basic', uiDebug: false })
    if (caseName === 'relevant') await shot('relevant-basic-tr', false)
    else {
      // Basic lists only what needs a look: the information row is not there
      await win.locator('.nav-item[data-nav="doctor"]').first().click()
      await win.waitForSelector('.doctor-summary', { timeout: 30000 })
      await sleep(1500)
      await win.screenshot({ path: path.join(outDir, `uxfix-info-basic-tr.png`) })
      console.log('saved info-basic-tr')
    }
    await set({ uiLevel: 'advanced', uiDebug: true })
    await shot(`${caseName}-debug-tr`, caseName === 'info')
  } finally {
    await app.close().catch(() => undefined)
    await sleep(1000)
    if (isAlive(pid)) process.kill(pid)
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
}

await run('relevant', demo.games) // Roblox + Valorant (Riot Vanguard)
await run('info', demo.games.filter((g) => g.name !== 'Valorant')) // Roblox only
