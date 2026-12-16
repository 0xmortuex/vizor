// Screenshots of the Windows Security rows (guard) in Doctor › Checks, Warm Stone, Advanced level, English and Turkish:
// "Real-time virus protection is off" and "Ransomware protection stopped <game> from saving".
// Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1, a throwaway data folder and
// VIZOR_GUARD_FIXTURE=1 (safe mode only: made-up Windows Security state; Defender is never read or changed).
// Closes the app it started, by its PID.
// Run: node scripts/guard-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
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

// One launch per language: the rows are written in the main process, in the language it started with.
async function run(language) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-guard-'))
  fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify({ ...demo, settings: { ...demo.settings, language, theme: 'warm-stone', uiLevel: 'advanced', uiDebug: false } }, null, 2))
  const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir, VIZOR_GUARD_FIXTURE: '1' }
  delete env.ELECTRON_RENDERER_URL
  const app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [root], env, cwd: root })
  const pid = app.process().pid
  try {
    const win = await app.firstWindow()
    await win.setViewportSize({ width: 1440, height: 1000 })
    await win.waitForSelector('.nav-item', { timeout: 20000 })
    await sleep(2500)
    await win.locator('.nav-item[data-nav="doctor"]').first().click()
    await sleep(800)
    await win.locator('.lyt-hero button').first().click()
    await win.waitForSelector('.doctor-summary', { timeout: 60000 })
    const rtp = win.locator('[data-testid="doctor-guard-rtp"]')
    await rtp.waitFor({ timeout: 60000 })
    await rtp.evaluate((el) => el.scrollIntoView({ block: 'start' }))
    await sleep(800)
    console.log(language, 'guard rows:', await win.locator('[data-testid^="doctor-guard-"]').count())
    await win.screenshot({ path: path.join(outDir, `guard-${language}.png`) })
    console.log('saved', language)
  } finally {
    await app.close().catch(() => undefined)
    await sleep(1000)
    if (isAlive(pid)) process.kill(pid)
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
}

await run('en')
await run('tr')
