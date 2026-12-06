// Build first with pnpm build:app. Only the safe-mode instance and temporary data created here are used.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const index = process.argv.indexOf('--out')
const outDir = index < 0 ? path.join(root, 'docs/screenshots') : path.resolve(process.argv[index + 1])
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-redesign-'))
if (!path.resolve(dataDir).startsWith(path.join(os.tmpdir(), 'vizor-redesign-'))) throw new Error('Unexpected temporary data directory')
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts/demo-data.json'), 'utf8'))
Object.assign(demo.settings, { language: 'en', uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', startMinimized: false })
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo))
const fixture = path.join(dataDir, 'fixture')
const steamapps = path.join(fixture, 'Steam/steamapps')
fs.mkdirSync(steamapps, { recursive: true })
fs.writeFileSync(path.join(steamapps, 'libraryfolders.vdf'), '"libraryfolders"\n{\n}\n')
for (const [id, name, exe] of [[1245620, 'ELDEN RING', 'Game/eldenring.exe'], [553850, 'HELLDIVERS 2', 'bin/helldivers2.exe']]) {
  fs.writeFileSync(path.join(steamapps, `appmanifest_${id}.acf`), `"AppState"\n{\n"appid" "${id}"\n"name" "${name}"\n"installdir" "${name}"\n}\n`)
  const target = path.join(steamapps, 'common', name, exe)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, '')
}
const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir, VIZOR_LIBRARY_FIXTURE: fixture }
delete env.ELECTRON_RENDERER_URL
const app = await electron.launch({ executablePath: path.join(root, 'node_modules/electron/dist/electron.exe'), args: [root, '--disable-gpu'], cwd: root, env })
const errors = []
try {
  const win = await app.firstWindow()
  win.on('pageerror', (error) => errors.push(error.message))
  await win.setViewportSize({ width: 1440, height: 1000 })
  await win.waitForSelector('.nav-item', { timeout: 30000 })
  const pause = (ms = 350) => win.waitForTimeout(ms)
  const set = async (patch) => {
    await win.evaluate((value) => globalThis.vizor.invoke('settings:update', value), patch)
    await pause()
  }
  const nav = async (label) => {
    await win.locator('.nav-item').filter({ hasText: new RegExp(`^${label}$`) }).click()
    await pause(650)
    await win.locator('.page').waitFor()
    if (label === 'Doctor') await win.locator('.doctor-summary').waitFor({ timeout: 60000 })
    if (label === 'Game boost') await win.waitForFunction(() => [...globalThis.document.querySelectorAll('button')].some((button) => button.textContent?.includes('Recommended setup') && !button.disabled), undefined, { timeout: 60000 })
    await win.locator('main').evaluate((el) => { el.scrollTop = 0 })
    if (errors.length) throw new Error(errors.join('\n'))
  }
  const shot = async (name) => {
    await pause()
    await win.screenshot({ path: path.join(outDir, `${name}.png`), animations: 'disabled', timeout: 60000 })
    console.log('saved', name)
  }
  const pages = [
    ['dashboard', 'Dashboard', true], ['games', 'Games', true], ['library', 'Library', false],
    ['boost', 'Game boost', true], ['network', 'Network', false], ['bypass', 'Bypass', true],
    ['screen', 'Screen', true], ['overlay', 'Overlay', true], ['crosshair', 'Crosshair', true], ['gamma', 'Gamma light', false],
    ['audio', 'Audio', true], ['battery', 'Battery', true], ['doctor', 'Doctor', true], ['tools', 'Tools', false], ['sessions', 'Sessions', false], ['settings', 'Settings', true]
  ]
  const looks = [
    ['warm-stone', { theme: 'warm-stone', uiStyle: 'soft', uiSize: 'normal' }],
    ['light', { theme: 'light-blue', uiStyle: 'soft', uiSize: 'normal' }],
    ['hud-large', { theme: 'nvidia', uiStyle: 'hud', uiSize: 'large' }]
  ]
  for (const [look, settings] of looks) {
    await set(settings)
    for (const level of ['basic', 'advanced']) {
      await set({ uiLevel: level, uiDebug: false })
      for (const [slug, label, basic] of pages) {
        if (level === 'basic' && !basic) continue
        if (process.argv.includes('--resume') && fs.existsSync(path.join(outDir, `${slug}-${level}-${look}.png`))) continue
        await nav(label)
        await shot(`${slug}-${level}-${look}`)
      }
    }
  }
  await set({ theme: 'warm-stone', uiStyle: 'soft', uiSize: 'normal', uiLevel: 'advanced' })
  await nav('Screen')
  await win.getByRole('button', { name: 'Resolution', exact: true }).click()
  await shot('screen-resolution')
  await nav('Audio')
  for (const tab of ['Soundboard', 'App volumes', 'Routing and devices', 'Hotkeys', 'Voice changer']) {
    await win.locator('.audio-tabs').getByRole('button', { name: tab, exact: true }).click()
    await pause(700)
    await shot(`audio-${tab.toLowerCase().replaceAll(' ', '-')}`)
  }
  await nav('Dashboard')
  await set({ navLayout: 'rail' })
  await shot('navigation-rail')
  await set({ navLayout: 'grouped', uiLevel: 'basic' })
  await win.keyboard.press('Control+k')
  await win.keyboard.type('overlay')
  await shot('search')
  await win.keyboard.press('Escape')
  await win.evaluate(() => globalThis.dispatchEvent(new Event('vizor:show-wizard')))
  await win.waitForSelector('.wizard')
  for (const step of ['language', 'look', 'level', 'requirements', 'games', 'startup']) {
    await pause(500)
    await shot(`wizard-${step}`)
    await win.locator('.wizard-foot').getByRole('button', { name: 'Skip this step', exact: true }).click()
  }
  await shot('wizard-done')
  if (errors.length) throw new Error(errors.join('\n'))
} finally {
  await app.close()
  fs.rmSync(dataDir, { recursive: true, force: true })
}
