// Exercise Games rows in an isolated safe-mode app. Simulated running-game clicks
// use a stub handler; this script never changes a real process or power setting.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { _electron as electron } from 'playwright-core'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-games-check-'))
if (!path.resolve(dir).startsWith(path.join(os.tmpdir(), 'vizor-games-check-'))) throw new Error('Unexpected temporary directory')
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts/demo-data.json'), 'utf8'))
Object.assign(demo.settings, { language: 'en', theme: 'warm-stone', uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', startMinimized: false })
fs.writeFileSync(path.join(dir, 'data.json'), JSON.stringify(demo))
const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dir }
delete env.ELECTRON_RENDERER_URL
const app = await electron.launch({ executablePath: process.env.VIZOR_CHECK_EXE ?? path.join(root, 'node_modules/electron/dist/electron.exe'), args: process.env.VIZOR_CHECK_EXE ? ['--disable-gpu'] : [root, '--disable-gpu'], cwd: root, env })
try {
  const win = await app.firstWindow()
  const errors = []
  win.on('pageerror', e => errors.push(e.message))
  await win.setViewportSize({ width: 1440, height: 1000 })
  await win.waitForSelector('.nav-item')
  await win.locator('.nav-item').filter({ hasText: /^Games$/ }).click()
  await win.waitForSelector('.game-row')
  // planc step 3: Open (.game-row-open) is never disabled; Play and Boost are until the game runs
  await win.waitForFunction(() => [...globalThis.document.querySelectorAll('.game-row-action .btn:not(.game-row-open)')].every(b => b.disabled))
  assert.equal(await win.locator('.preset-cards').count(), 0)
  assert.equal(await win.locator('.game-row-reason').first().textContent(), 'Start this game to boost it')
  const first = win.locator('.game-row').first()
  // planc step 3: Open shows the game's own page (crumbs Games › name) with the preset cards
  await first.locator('.game-row-open').click()
  await win.locator('.preset-card').first().waitFor()
  assert.equal(await win.locator('.lyt-crumbs [aria-current="page"]').textContent(), demo.games[0].name)
  await win.waitForFunction(() => !globalThis.document.querySelector('.preset-card')?.disabled)
  await win.locator('.preset-card').nth(1).click()
  await win.waitForFunction(() => globalThis.document.querySelectorAll('.preset-card')[1]?.getAttribute('aria-checked') === 'true')
  const gameId = demo.games[0].id
  const opts = await win.evaluate(() => globalThis.vizor.invoke('boost2:overview'))
  assert.ok(opts.configs[gameId].tweaks.includes('power.usbSuspendOff'))
  await win.locator('.lyt-crumbs button').click()
  await win.locator('.game-row-open').nth(1).click()
  assert.equal(await win.locator('.lyt-crumbs [aria-current="page"]').textContent(), demo.games[1].name)
  assert.equal(await win.locator('.game-row').count(), 0)
  await win.locator('.lyt-crumbs button').click()
  await win.getByRole('textbox', { name: 'Find a game' }).fill(demo.games[0].name)
  assert.equal(await win.locator('.game-row').count(), 1)
  await win.getByRole('textbox', { name: 'Find a game' }).fill('')
  await win.screenshot({ path: path.join(root, 'docs/screenshots/games-rows-warm-stone.png'), animations: 'disabled' })
  // Stub only the manual apply handler, while keeping real local config persistence.
  const status = await win.evaluate(() => globalThis.vizor.invoke('status:get'))
  await app.evaluate(({ ipcMain, BrowserWindow }, { game, status }) => {
    globalThis.__gamesStatus = status
    globalThis.__gamesBoostClicks = []
    ipcMain.removeHandler('boost2:apply')
    ipcMain.handle('boost2:apply', (_event, id) => { globalThis.__gamesBoostClicks.push(id); return { session: null } })
    const window = BrowserWindow.getAllWindows().find(w => w.isVisible())
    globalThis.__gamesStatusTimer = setInterval(() => {
      window.webContents.send('status', { ...globalThis.__gamesStatus, runningGames: [{ gameId: game.id, name: game.name, exe: game.exe, pids: [12345] }] })
    }, 100)
  }, { game: demo.games[0], status })
  await win.waitForFunction(() => !globalThis.document.querySelector('.game-row-action .btn')?.disabled)
  await first.getByRole('button', { name: 'Boost', exact: true }).click()
  await win.waitForTimeout(500)
  const clicks = await app.evaluate(() => globalThis.__gamesBoostClicks)
  assert.deepEqual(clicks, [gameId])
  await app.evaluate(() => clearInterval(globalThis.__gamesStatusTimer))
  await win.evaluate(() => globalThis.vizor.invoke('settings:update', { language: 'tr' }))
  await win.waitForFunction(() => globalThis.document.querySelector('.games-page h1')?.textContent === 'Oyunlar')
  await win.screenshot({ path: path.join(root, 'docs/screenshots/games-rows-turkish.png'), animations: 'disabled' })
  assert.deepEqual(errors, [])
  console.log('Passed: disabled reasons, one game page at a time, preset persistence, filtering, immediate Boost call, Turkish rendering')
} finally {
  await app.close()
  fs.rmSync(dir, { recursive: true, force: true })
}
