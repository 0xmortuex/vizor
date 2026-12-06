// Screenshots of the Basic "Make your own" crosshair card (pages/crosshair/BasicMaker.tsx), and of the
// dashboard's game forecast after a switch to Turkish.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder,
//    like scripts/foundation-screenshots.mjs. Never touches the installed profile.
//  - Closes the app it started, by its PID.
// Run: node scripts/g-xhairbasic-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-xhairbasic-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))

const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir }
delete env.ELECTRON_RENDERER_URL
const app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [root], env, cwd: root })
const pid = app.process().pid
console.log('started app, PID', pid)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const isAlive = (p) => {
  try {
    process.kill(p, 0)
    return true
  } catch {
    return false
  }
}

try {
  const win = await app.firstWindow()
  await win.setViewportSize({ width: 1440, height: 900 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(3000)
  const call = (channel, ...args) => win.evaluate(([c, a]) => globalThis.vizor.invoke(c, ...a), [channel, args])
  const set = async (patch) => {
    await call('settings:update', patch)
    await sleep(900)
  }
  const shot = async (name) => {
    await sleep(600)
    await win.screenshot({ path: path.join(outDir, `xhairbasic-${name}.png`) })
    console.log('saved', name)
  }
  const card = win.locator('[data-search-id="xhairbasic.make"]')
  const show = async () => {
    await card.scrollIntoViewIfNeeded()
    await win.evaluate(() => globalThis.document.querySelector('[data-search-id="xhairbasic.make"]')?.scrollIntoView({ block: 'start' }))
  }

  await set({ language: 'en', uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', theme: 'warm-stone', uiStyle: 'soft' })
  await win.locator('.nav-item', { hasText: 'Crosshair' }).first().click()
  await sleep(1200)
  await show()
  await shot('basic-dark-default')

  // biggest open cross, thickest: the preview must show all of it
  await card.locator('input[type=range]').nth(0).fill('20')
  await card.locator('input[type=range]').nth(1).fill('6')
  await shot('basic-dark-max')

  // light theme, a circle in the theme's accent, saved to the library
  await set({ theme: 'light' })
  await card.getByRole('button', { name: 'Circle', exact: true }).click()
  await card.locator('input[type=range]').nth(0).fill('9')
  await card.locator('input[type=range]').nth(1).fill('2')
  await card.getByRole('button', { name: 'Theme colour', exact: true }).click()
  await card.locator('#xb-name').fill('Accent circle')
  await show()
  await shot('basic-light-circle')
  await card.getByRole('button', { name: 'Save to my crosshairs', exact: true }).click()
  await sleep(1000)
  const saved = (await call('crosshair:list')).find((e) => e.name === 'Accent circle')
  if (!saved) throw new Error('the saved crosshair is not in the library')
  const code = await call('crosshair:encode', saved.spec)
  const back = await call('crosshair:decode', code)
  if (JSON.stringify(back.spec ?? back) !== JSON.stringify(saved.spec)) throw new Error(`the share code did not round-trip: ${JSON.stringify(back)}`)
  console.log('saved and round-tripped:', code, JSON.stringify(saved.spec))
  await win.locator('[data-search-id="p.display.crosshair.presetlibrary.crosshair.lib.title"]').scrollIntoViewIfNeeded()
  await shot('basic-light-saved-in-library')

  // Advanced: the same design is in the designer
  await set({ uiLevel: 'advanced' })
  await win.evaluate(() => globalThis.document.getElementById('xh-name')?.scrollIntoView({ block: 'center' }))
  const designerName = await win.locator('#xh-name').inputValue()
  const style = await win.locator('#xh-style').inputValue()
  console.log('designer holds:', designerName, style)
  if (designerName !== 'Accent circle' || style !== 'ring') throw new Error('the designer does not hold the Basic design')
  await shot('advanced-light-designer')

  // Turkish, dark, a T in pink
  await set({ uiLevel: 'basic', theme: 'warm-stone', language: 'tr' })
  await card.getByRole('button', { name: 'T', exact: true }).click()
  await card.getByRole('button', { name: 'Pembe', exact: true }).click()
  await card.locator('#xb-name').fill('Pembe T')
  await show()
  await shot('basic-tr-dark')
  await set({ theme: 'light' })
  await show()
  await shot('basic-tr-light')

  // the dashboard's forecast follows a language switch (it stayed English before)
  await set({ language: 'en', theme: 'warm-stone' })
  await win.locator('.nav-item', { hasText: 'Dashboard' }).first().click()
  await sleep(4000)
  console.log('EN forecast:', await win.locator('.ready-forecast').allInnerTexts())
  await set({ language: 'tr' })
  await sleep(3000)
  const trTexts = await win.locator('.ready-forecast').allInnerTexts()
  console.log('TR forecast:', trTexts)
  if (trTexts.some((s) => /thing|checking/.test(s))) throw new Error('the forecast is still in English')
  await win.locator('.ready-forecast').first().scrollIntoViewIfNeeded()
  await shot('dashboard-tr-forecast')
} finally {
  await app.close().catch((e) => console.error('close failed:', e.message))
  await sleep(1500)
  if (pid !== undefined && isAlive(pid)) {
    console.log('app still running, stopping PID', pid)
    process.kill(pid)
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
