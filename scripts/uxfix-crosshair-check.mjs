// Checks (uxfix) that the Crosshair page's share-code "Show on screen" in Basic keeps showing the decoded
// crosshair: before the fix the page's sync sent its own design to the screen ~150 ms later.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder.
//  - Records every 'crosshair:spec' message the main process sends to the crosshair window, pastes a share
//    code of a stock crosshair that differs from the page's design, clicks "Show on screen", waits 1.5 s and
//    compares the last spec on the screen with the decoded one. Exit code 1 when they differ.
//  - Closes the app it started, by its PID.
// Run: node scripts/uxfix-crosshair-check.mjs
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-uxfix-xh-'))
fs.writeFileSync(path.join(dataDir, 'data.json'), fs.readFileSync(path.join(root, 'scripts', 'demo-data.json')))
const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir }
delete env.ELECTRON_RENDERER_URL
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [root], env, cwd: root })
const pid = app.process().pid
let failed
try {
  const win = await app.firstWindow()
  await win.setViewportSize({ width: 1440, height: 1000 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(2000)
  await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), { language: 'en', uiLevel: 'basic', uiDebug: false })
  await sleep(700)
  // every spec the main process sends to the crosshair window
  await app.evaluate(({ webContents }) => {
    const proto = Object.getPrototypeOf(webContents.getAllWebContents()[0])
    globalThis.__xhSent = []
    const send = proto.send
    proto.send = function (channel, ...args) {
      if (channel === 'crosshair:spec') globalThis.__xhSent.push(JSON.stringify(args[0]?.spec ?? null))
      return send.call(this, channel, ...args)
    }
  })
  await win.locator('.nav-item[data-nav="crosshair"]').first().click()
  await win.waitForSelector('#xh-import', { timeout: 20000 })
  await sleep(800)
  // a stock crosshair that differs from the page's current design
  const pageSpec = await win.evaluate(() => globalThis.vizor.invoke('crosshair:list'))
  const list = pageSpec.filter((e) => e.stock)
  const target = list[list.length - 1]
  const code = await win.evaluate((s) => globalThis.vizor.invoke('crosshair:encode', s), target.spec)
  const decoded = await win.evaluate((c) => globalThis.vizor.invoke('crosshair:decode', c), code)
  await win.fill('#xh-import', code)
  await win.getByRole('button', { name: 'Read the code' }).click()
  await win.getByRole('button', { name: 'Show on screen' }).click()
  await sleep(1500)
  const sent = await app.evaluate(() => globalThis.__xhSent)
  const last = sent[sent.length - 1]
  console.log('specs sent to the crosshair window:', sent.length)
  console.log('decoded:', JSON.stringify(decoded.spec))
  console.log('last on screen:', last)
  failed = last !== JSON.stringify(decoded.spec)
  console.log(failed ? 'FAIL: the screen does not show the decoded crosshair' : 'OK: the screen shows the decoded crosshair')
} finally {
  await app.close().catch(() => undefined)
  await sleep(1000)
  try {
    process.kill(pid)
  } catch {
    // already closed
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
process.exit(failed ? 1 : 0)
