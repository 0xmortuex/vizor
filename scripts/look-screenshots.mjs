// Screenshots of the look options (Settings > Theme and look) in a few themes, styles and sizes.
//  - Runs the BUILT app (out/) with VIZOR_SAFE_MODE=1 and a throwaway data folder, like scripts/screenshots.mjs.
//  - Every option is picked by clicking it in Settings, so the live path (settings:update -> data -> <html>) is used.
//  - Closes the app it started, by its PID.
// Run: pnpm look:shots   (--out <dir> saves elsewhere; default docs/screenshots.
//      --compare: only the look-cmp-* shots of the two contrast variants, settings.themeContrast)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-look-'))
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
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(4000)
  const nav = async (label) => {
    await win.locator('nav .nav-item', { hasText: label }).first().click()
    await sleep(900)
  }
  const shot = async (name) => {
    await sleep(500)
    await win.screenshot({ path: path.join(outDir, `${name}.png`) })
    console.log('saved', name)
  }
  const pick = async (name) => {
    await win.locator('.card', { has: win.locator('.theme-grid') }).getByRole('button', { name, exact: true }).click()
    await sleep(500)
  }
  const font = async (family) => {
    await win.locator('.font-tile', { hasText: family }).first().click()
    await sleep(500)
  }
  const lookCard = async () => {
    await win.locator('.theme-grid').scrollIntoViewIfNeeded()
    await win.locator('.theme-grid').evaluate((el) => el.closest('.card')?.scrollIntoView({ block: 'start' }))
  }
  if (process.argv.includes('--compare')) {
    // The two ways a dark Vizor theme reaches 4.5:1 (settings.themeContrast, not in Settings yet), side by side.
    const setContrast = async (mode) => {
      await win.evaluate((m) => globalThis.vizor.invoke('settings:update', { themeContrast: m }), mode)
      await sleep(500)
    }
    const themes = [
      ['nvidia', 'NVIDIA'],
      ['purple', 'Purple'],
      ['crimson', 'Crimson'],
      ['midnight-blue', 'Midnight blue']
    ]
    for (const [slug, theme] of themes) {
      for (const [suffix, mode] of [
        ['pale', 'pale-text'],
        ['dark', 'dark-cards']
      ]) {
        await setContrast(mode)
        await nav('Settings')
        await lookCard()
        await pick(theme)
        await lookCard()
        await shot(`look-cmp-${slug}-settings-${suffix}`)
        await nav('Dashboard')
        await sleep(1500)
        await shot(`look-cmp-${slug}-dashboard-${suffix}`)
      }
    }
    await setContrast('pale-text')
  } else {
    await shot('look-default-dashboard') // the app's own dark theme, nothing changed yet
  }
  const looks = process.argv.includes('--compare') ? [] : [
    { name: 'nvidia-hud', theme: 'NVIDIA', style: 'HUD', font: 'Bahnschrift', size: 'Normal' },
    { name: 'light-blue', theme: 'Light blue', style: 'Soft', font: 'Segoe UI Variable', size: 'Normal' },
    { name: 'oled-large', theme: 'OLED black', style: 'Soft', font: 'Segoe UI Variable', size: 'Large' },
    { name: 'purple-hud', theme: 'Purple', style: 'HUD', font: 'Segoe UI Variable', size: 'Normal' }
  ]
  for (const l of looks) {
    await nav('Settings')
    await lookCard()
    await pick(l.theme)
    await pick(l.style)
    await font(l.font)
    await pick(l.size)
    await lookCard()
    await shot(`look-${l.name}-settings`)
    await nav('Dashboard')
    await sleep(1500)
    await shot(`look-${l.name}-dashboard`)
  }
  // back to the defaults the other scripts expect
  await nav('Settings')
  await lookCard()
  await pick('Dark')
  await pick('Soft')
  await pick('Normal')
} finally {
  await app.close().catch((e) => console.error('close failed:', e.message))
  await sleep(1500)
  if (pid !== undefined && isAlive(pid)) {
    console.log('app still running, stopping PID', pid)
    process.kill(pid)
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
