// Drives the friendly layer in a real window and takes docs/screenshots/friendly-*.png.
//
//  - Starts the app from the build (`pnpm build:app` first, then electron-vite preview --skipBuild) with VIZOR_SAFE_MODE=1 and a throwaway
//    data folder, attaches over the DevTools protocol and clicks inside the page only. No OS-level input.
//  - Run 1 is a NEW install (empty data folder): Basic (the Advanced pages out of the sidebar, reachable
//    from the header search), the Ready check, the header search (Ctrl+K), glossary terms and the detail
//    level switch in the sidebar footer (docs/DESIGN.md).
//  - Run 2 is an EXISTING install (scripts/demo-data.json, which has no level): it must stay Advanced with
//    every page in the sidebar, and safe mode never puts it through the setup wizard.
//  - Does NOT build the app and does not touch dist\ (the installed copy).
//  - Stops only what it started: the processes below its own PID, each re-read (path and command line)
//    before it is stopped, by PID, never by name.
//
// Run: node scripts/friendly-probe.mjs [--out <dir>] [--port 9381]
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const argValue = (name) => {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : undefined
}
const outDir = argValue('--out') ?? path.join(root, 'docs', 'screenshots')
const port = Number(argValue('--port') ?? 9381)
fs.mkdirSync(outDir, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
function check(cond, what) {
  if (!cond) throw new Error(`CHECK FAILED: ${what}`)
  console.log('ok:', what)
}

const cli = path.join(root, 'node_modules', 'electron-vite', 'bin', 'electron-vite.js')
let child = null
let log = ''
let browser = null

function startApp(dataDir) {
  const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir }
  child = spawn(process.execPath, [cli, 'preview', '--skipBuild', '--', `--remote-debugging-port=${port}`], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
  console.log('started dev app, PID', child.pid, 'data folder', dataDir)
  child.stdout.on('data', (d) => (log += d))
  child.stderr.on('data', (d) => (log += d))
}

/** Snapshot of the process table through CIM (path and command line included). */
function processTable() {
  const r = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,ExecutablePath,@{n='CommandLine';e={$_.CommandLine -replace '\\p{Cc}',' '}} | ConvertTo-Json -Compress"],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
  )
  const parsed = JSON.parse(r.stdout)
  return Array.isArray(parsed) ? parsed : [parsed]
}

async function stopApp() {
  if (browser) {
    await browser.close().catch(() => undefined)
    browser = null
  }
  if (!child || child.pid === undefined) return
  const rootPid = child.pid
  child = null
  const table = processTable()
  const byPid = new Map(table.map((p) => [p.ProcessId, p]))
  const rootProc = byPid.get(rootPid)
  if (!rootProc) return
  // The root must still be the node process this script started for this worktree and this port.
  const rootCmd = rootProc.CommandLine ?? ''
  if (!rootCmd.includes(root) || !rootCmd.includes(`--remote-debugging-port=${port}`)) {
    console.log('NOT stopping PID', rootPid, 'its command line is not ours:', rootCmd.slice(0, 200))
    return
  }
  // Descendants of that PID only (children first), each one checked to live under a node_modules folder.
  const order = []
  const walk = (pid) => {
    for (const p of table) if (p.ParentProcessId === pid && p.ProcessId !== pid) walk(p.ProcessId)
    order.push(pid)
  }
  walk(rootPid)
  for (const pid of order) {
    const p = byPid.get(pid)
    const exe = p?.ExecutablePath ?? ''
    const ours = pid === rootPid || exe.toLowerCase().includes('node_modules')
    if (!ours) {
      console.log('skipping PID', pid, exe)
      continue
    }
    try {
      process.kill(pid)
      console.log('stopped PID', pid, path.basename(exe))
    } catch (e) {
      console.log('PID', pid, 'was already gone', e.code ?? '')
    }
  }
}

async function connect() {
  let ws = null
  for (let i = 0; i < 120 && ws === null; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`)
      if (res.ok) ws = (await res.json()).webSocketDebuggerUrl
    } catch {
      await sleep(500)
    }
  }
  if (ws === null) throw new Error(`the app did not open the debugging port ${port} in time.\n${log.slice(-2000)}`)
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`)
  const context = browser.contexts()[0]
  let page = context.pages().find((p) => !p.url().includes('overlay'))
  for (let i = 0; i < 40 && !page; i++) {
    await sleep(500)
    page = context.pages().find((p) => !p.url().includes('overlay'))
  }
  if (!page) throw new Error('no app window found')
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.waitForSelector('.nav-item', { timeout: 30000 })
  return page
}

const shot = async (page, name) => {
  await sleep(400)
  const file = path.join(outDir, `friendly-${name}.png`)
  await page.screenshot({ path: file })
  console.log('saved', path.relative(root, file))
}

const navIds = (page) => page.locator('nav [data-nav]').evaluateAll((els) => els.map((e) => e.getAttribute('data-nav')))
// The pages Basic leaves out of the sidebar, read from the navigation model (src/shared/nav.ts).
const ADVANCED_PAGES = [...fs.readFileSync(path.join(root, 'src', 'shared', 'nav.ts'), 'utf8').matchAll(/\{ id: '([a-z]+)', icon: '[a-z-]+', min: 'advanced' \}/g)].map((m) => m[1])
const BASIC_PAGES = ['dashboard', 'games', 'boost', 'bypass', 'screen', 'overlay', 'crosshair', 'audio', 'battery', 'doctor', 'settings']
if (ADVANCED_PAGES.length < 3) throw new Error(`could not read the Advanced pages from src/shared/nav.ts (${ADVANCED_PAGES.join(', ')})`)
const searchBox = (page) => page.getByRole('combobox', { name: 'Search settings, features and games' })
/** Ctrl+K and a query; returns the result ids in the order shown (e.g. "page:network"). */
async function search(page, query) {
  await page.keyboard.press('Control+K')
  await searchBox(page).fill(query)
  await page.getByRole('region', { name: 'Search results' }).waitFor({ timeout: 5000 })
  await page.locator('[role="option"]').first().waitFor({ timeout: 5000 })
  return page.locator('[role="option"]').evaluateAll((els) => els.map((e) => e.id.replace(/^.*?-(?=(page|setting|feature|game|fc|nl):)/, '')))
}
/** Arrow keys down to a result, then Enter. */
async function chooseWithKeys(page, ids, want) {
  const at = ids.indexOf(want)
  if (at < 0) throw new Error(`no result ${want} in ${ids.join(', ')}`)
  for (let i = 0; i < at; i++) await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
}

const dirs = []
try {
  // ---- run 1: a new install --------------------------------------------------
  const dir1 = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-friendly-new-'))
  dirs.push(dir1)
  startApp(dir1)
  let page = await connect()
  const pageErrors = []
  page.on('pageerror', (e) => pageErrors.push(e.message))

  let ids = await navIds(page)
  check(ADVANCED_PAGES.every((m) => !ids.includes(m)), `Basic: the Advanced pages (${ADVANCED_PAGES.join(', ')}) are not in the sidebar`)
  for (const m of BASIC_PAGES) check(ids.includes(m), `Basic: ${m} is in the sidebar`)
  check((await page.getByRole('group', { name: 'Detail level' }).getByRole('button', { name: 'Basic', exact: true }).getAttribute('aria-pressed')) === 'true', 'a new install starts at Basic')

  const ready = page.locator('.ready-card')
  await ready.waitFor({ timeout: 20000 })
  const state = await ready.getAttribute('data-state')
  check(['ready', 'almost', 'attention'].includes(state ?? ''), `the Ready check shows a state (${state})`)
  check((await ready.locator('.btn.primary').count()) <= 1, 'the Ready check has at most one main button')
  // Safe mode switches the helper and the hotkeys off on purpose, so there is nothing to fix there.
  check(state !== 'attention', 'in safe mode the Ready check does not ask for attention')
  console.log('Ready check:', state, (await ready.innerText()).replace(/\s+/g, ' ').trim())
  check((await page.locator('.setup-card, .setup-step').count()) === 0, 'the old Set up card is gone (the setup wizard replaced it)')
  await shot(page, 'dashboard-basic')

  // a page Basic leaves out is reached from the header search, and listed while it is open
  let res = await search(page, 'network')
  check(res.includes('page:network'), 'the header search finds the Network page in Basic')
  await chooseWithKeys(page, res, 'page:network')
  await page.waitForSelector('h1:has-text("Network")', { timeout: 10000 })
  check((await page.locator('nav [data-nav="network"][aria-current="page"]').count()) === 1, 'while it is open, Network is listed in its group and highlighted')
  await shot(page, 'hidden-page')
  await page.locator('nav [data-nav="dashboard"]').click()
  await page.waitForSelector('h1:has-text("Dashboard")', { timeout: 10000 })
  check(!(await navIds(page)).includes('network'), 'once left, Network is out of the Basic sidebar again')

  // header search (it replaced the Ctrl+K quick find)
  res = await search(page, 'crosshair')
  check(res.filter((r) => r.startsWith('page:'))[0] === 'page:crosshair', 'Ctrl+K: "crosshair" lists the Crosshair page first among the pages')
  await shot(page, 'search')
  await chooseWithKeys(page, res, 'page:crosshair')
  await page.waitForSelector('h1:has-text("Crosshair")', { timeout: 10000 })
  check(true, 'arrow keys and Enter open the page from the search')
  res = await search(page, 'dns')
  check(res.includes('page:network'), 'a keyword ("dns") finds the Network page')
  await page.keyboard.press('Escape')
  await page.getByRole('region', { name: 'Search results' }).waitFor({ state: 'detached', timeout: 5000 })
  check(true, 'Esc closes the search results')

  // glossary term
  await page.locator('nav [data-nav="overlay"]').click()
  await page.waitForSelector('h1:has-text("Overlay")', { timeout: 10000 })
  const term = page.locator('button.term', { hasText: 'PresentMon' }).first()
  await term.focus()
  await page.locator('[role="tooltip"]').waitFor({ timeout: 5000 })
  check((await page.locator('[role="tooltip"]').innerText()).toLowerCase().includes('frames'), 'a glossary term explains itself on focus')
  await shot(page, 'glossary')
  await page.keyboard.press('Escape')

  // the detail level switch in the sidebar footer: Advanced lists every page
  const levels = page.getByRole('group', { name: 'Detail level' })
  await levels.getByRole('button', { name: 'Advanced', exact: true }).click()
  await page.locator('nav [data-nav="library"]').waitFor({ timeout: 10000 })
  ids = await navIds(page)
  check(ADVANCED_PAGES.every((m) => ids.includes(m)) && ids.length >= 16, `Advanced: every page is in the sidebar (${ids.length})`)
  check(JSON.parse(fs.readFileSync(path.join(dir1, 'data.json'), 'utf8')).settings.uiLevel === 'advanced', 'the level is saved in data.json')
  await shot(page, 'level-advanced')
  await levels.getByRole('button', { name: 'Basic', exact: true }).click()
  await page.locator('nav [data-nav="library"]').waitFor({ state: 'detached', timeout: 10000 })

  // the level is remembered across a restart
  check(pageErrors.length === 0, `no page errors (${pageErrors.join(' | ')})`)
  await stopApp()
  startApp(dir1)
  page = await connect()
  ids = await navIds(page)
  check(!ids.includes('library'), 'Basic is remembered after a restart')
  await stopApp()

  // ---- run 2: an existing install -------------------------------------------
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-friendly-old-'))
  dirs.push(dir2)
  fs.copyFileSync(path.join(root, 'scripts', 'demo-data.json'), path.join(dir2, 'data.json'))
  startApp(dir2)
  page = await connect()
  ids = await navIds(page)
  check(ids.length >= 16 && ADVANCED_PAGES.every((m) => ids.includes(m)), 'an existing install (data.json without a level) keeps every page in the sidebar (Advanced)')
  await page.locator('.ready-card').waitFor({ timeout: 20000 })
  check((await page.locator('.wizard').count()) === 0, 'an existing install is not put through the setup wizard')
  await shot(page, 'dashboard-advanced')
  await stopApp()
  console.log('ALL CHECKS PASSED')
} catch (err) {
  console.error(err)
  process.exitCode = 1
} finally {
  await stopApp().catch((e) => console.error('cleanup:', e))
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 })
}
