// Screenshots of the quick panel (quickpanel): the panel window over a striped fake game in three looks (Warm Stone,
// a light theme, OLED with the HUD style), in Turkish, and its card on the Overlay page (Basic, Advanced + Debug).
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder seeded with
//    the demo data, like scripts/foundation-screenshots.mjs. Safe mode registers no hotkey, so the panel is opened with
//    the page's "Show the panel" (quickpanel:open) and a tile is clicked in the panel window itself.
//  - The "game" is the panel window's own transparent background painted with stripes, the window made larger
//    around the card. Nothing outside the app's windows is captured.
//  - Closes the app it started, by its PID.
// Run: node scripts/quickpanel-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-quickpanel-'))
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

const PAD = 56

/** The open panel window: stripes behind the card, the window grown by PAD on each side, captured, put back. */
async function capturePanel(name) {
  const b64 = await app.evaluate(
    async ({ BrowserWindow }, pad) => {
      const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('quickpanel.html'))
      if (!w) throw new Error('the quick panel window did not open')
      if (!w.isVisible()) throw new Error('the quick panel window is not visible')
      if (w.isFocusable()) throw new Error('the quick panel window can take the focus')
      const b = w.getBounds()
      await w.webContents.executeJavaScript(`(() => {
        const c = document.querySelector('.qp-card')
        c.style.width = c.offsetWidth + 'px'
        c.style.height = c.offsetHeight + 'px'
        document.getElementById('root').style.padding = '${pad}px'
        document.body.style.background = 'repeating-linear-gradient(60deg, #f4f4f4 0 22px, #121212 22px 44px, #d9a33a 44px 66px, #2f6bd8 66px 88px, #3aa35a 88px 110px)'
        return 0
      })()`)
      w.setBounds({ x: b.x - pad, y: b.y - pad, width: b.width + 2 * pad, height: b.height + 2 * pad })
      await new Promise((r) => setTimeout(r, 600))
      const png = (await w.webContents.capturePage()).toPNG().toString('base64')
      await w.webContents.executeJavaScript(`(() => {
        const c = document.querySelector('.qp-card')
        c.style.width = ''
        c.style.height = ''
        document.getElementById('root').style.padding = ''
        document.body.style.background = ''
        return 0
      })()`)
      w.setBounds(b)
      return png
    },
    PAD
  )
  fs.writeFileSync(path.join(outDir, `quickpanel-${name}.png`), Buffer.from(b64, 'base64'))
  console.log('saved', name)
}

try {
  const win = await app.firstWindow()
  await win.setViewportSize({ width: 1440, height: 900 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(3000)
  await win.keyboard.press('Escape') // the wizard or its banner may be up in a fresh data folder
  const invoke = (channel, ...args) => win.evaluate(([c, a]) => globalThis.vizor.invoke(c, ...a), [channel, args])
  const set = async (patch) => {
    await invoke('settings:update', patch)
    await sleep(800)
  }
  const shot = async (name) => {
    await sleep(600)
    await win.screenshot({ path: path.join(outDir, `quickpanel-${name}.png`) })
    console.log('saved', name)
  }

  await set({ language: 'tr', uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', theme: 'warm-stone', uiStyle: 'soft' })
  // Two saved crosshairs (for "Next crosshair") and eye protection on (a tile in its "on" state).
  const stock = (await invoke('crosshair:list')).filter((c) => c.stock)
  await invoke('crosshair:save', { id: 'qp-dot', name: 'Nokta', spec: stock[0].spec })
  await invoke('crosshair:save', { id: 'qp-cross', name: 'Artı', spec: stock[1].spec })
  await invoke('screen:eyeSet', { on: true })
  await invoke('quickpanel:set', { enabled: true })

  // The Overlay page's card.
  await win.locator('.nav-item', { hasText: 'Oyun içi gösterge' }).first().click()
  await sleep(1500)
  await win.locator('[data-search-id="quickpanel.key"]').first().scrollIntoViewIfNeeded()
  await shot('card-basic')
  await set({ uiLevel: 'advanced', uiDebug: true })
  await win.locator('[data-search-id="quickpanel.tiles"]').first().scrollIntoViewIfNeeded()
  await shot('card-advanced')

  // The panel in three looks.
  await invoke('quickpanel:open', true)
  await sleep(1500)
  // Click a tile in the panel window (the mouse path: preload -> main -> ScreenColorService.setFilterOn).
  const panel = app.windows().find((p) => p.url().includes('quickpanel.html'))
  if (!panel) throw new Error('no page for the quick panel window')
  await panel.getByRole('button', { name: /^Görüntü filtresi/ }).click()
  await panel.locator('.qp-tile.is-busy').waitFor({ state: 'detached', timeout: 10000 })
  await sleep(600)
  const filterLabel = await panel.getByRole('button', { name: /^Görüntü filtresi/ }).getAttribute('aria-label')
  if (!/Açık/.test(filterLabel ?? '')) throw new Error(`the screen filter tile did not turn on: ${filterLabel}`)
  await capturePanel('warm-stone')
  await set({ theme: 'light-blue' })
  await sleep(800)
  await capturePanel('light')
  await set({ theme: 'oled', uiStyle: 'hud' })
  await sleep(800)
  await capturePanel('hud')
  await win.locator('[data-search-id="quickpanel.debug"]').first().scrollIntoViewIfNeeded()
  await shot('card-debug')
  await invoke('quickpanel:open', false)
  await invoke('screen:filterSet', false)
  await invoke('screen:eyeSet', { on: false })
} finally {
  await app.close().catch(() => undefined)
  await sleep(1500)
  if (isAlive(pid)) {
    process.kill(pid)
    console.log('killed leftover app PID', pid)
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
