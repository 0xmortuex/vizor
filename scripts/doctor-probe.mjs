// Drives the Doctor page in a real window and takes docs/screenshots/doctor-*.png.
//
//  - Starts the app from the build (`pnpm build:app` first, then electron-vite preview --skipBuild) with VIZOR_SAFE_MODE=1, a throwaway
//    data folder and VIZOR_DOCTOR_DIR (safe mode only): the Save dialog is replaced by a file in a
//    throwaway folder, so the diagnostics report is written there and no native dialog opens.
//  - The old Doctor backup / restore flow (.gcc-backup.json) is not driven here any more: the
//    "Back up my settings" card replaced it and scripts/g-backup-screenshots.mjs covers it.
//  - The checks read this PC (read-only): audio endpoints, power plan, Game Mode, disk space, tasks.
//  - Attaches over the DevTools protocol and clicks inside the page only. No OS-level input.
//  - Does NOT build the app and does not touch dist\ (the installed copy).
//  - Closes what it started by its exact PID (and that process's own children).
//
// Run: node scripts/doctor-probe.mjs [--out <dir>] [--port 9371]
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { openDetails, setLevel } from './lib/probe-ui.mjs'
import { stopLikeTaskkill } from './lib/probe-stop.mjs'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const argValue = (name) => {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : undefined
}
const outDir = argValue('--out') ?? path.join(root, 'docs', 'screenshots')
const port = Number(argValue('--port') ?? 9371)
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-doctor-probe-'))
const docDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-doctor-files-'))
fs.copyFileSync(path.join(root, 'scripts', 'demo-data.json'), path.join(dataDir, 'data.json'))

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
function check(cond, what) {
  if (!cond) throw new Error(`CHECK FAILED: ${what}`)
  console.log('ok:', what)
}

const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir, VIZOR_DOCTOR_DIR: docDir }
const cli = path.join(root, 'node_modules', 'electron-vite', 'bin', 'electron-vite.js')

let child = null
let log = ''
let browser = null

function startApp() {
  child = spawn(process.execPath, [cli, 'preview', '--skipBuild', '--', `--remote-debugging-port=${port}`], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
  console.log('started dev app, PID', child.pid, 'data folder', dataDir)
  child.stdout.on('data', (d) => (log += d))
  child.stderr.on('data', (d) => (log += d))
}

function stopApp() {
  if (!child || child.pid === undefined) return
  // /T = this PID and the processes it started; nothing is selected by name.
  const r = stopLikeTaskkill(child.pid, { port, dataDir, root })
  console.log('stopped PID', child.pid, (r.stdout || r.stderr || '').trim().split(/\r?\n/)[0] ?? '')
  child = null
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
  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.waitForSelector('.nav-item', { timeout: 30000 })
  return page
}

const today = new Date().toISOString().slice(0, 10)
const diagFile = path.join(docDir, `vizor-diagnostics-${today}.txt`)

try {
  startApp()
  const page = await connect()
  const pageErrors = []
  page.on('pageerror', (e) => pageErrors.push(e.message))
  const shot = async (name, locator) => {
    await sleep(400)
    const file = path.join(outDir, `doctor-${name}.png`)
    if (locator) await locator.screenshot({ path: file })
    else await page.screenshot({ path: file })
    console.log('saved', path.relative(root, file))
  }
  // the Health panel on the same page uses .doctor-row too (with .health-row); the Doctor's own checks do not
  const CHECK_ROW = '.doctor-row:not(.health-row)'
  // ---- 1. the checks ---------------------------------------------------------
  await page.locator('nav .nav-item', { hasText: 'Doctor' }).first().click()
  await page.locator('.doctor-summary', { hasText: 'passed' }).waitFor({ timeout: 60000 })
  // every check is listed at Advanced (Basic hides the passing ones): the rows match the summary's counts
  const rows = await page.locator(CHECK_ROW).count()
  const summary = (await page.locator('.doctor-summary', { hasText: 'passed' }).innerText()).replace(/\s+/g, ' ')
  const total = [/(\d+) passed/, /(\d+) to look at/, /(\d+) failed/].reduce((n, re) => n + Number(re.exec(summary)?.[1] ?? NaN), 0)
  check(rows === total && rows > 0, `the Doctor lists all ${rows} checks of the summary (${summary.trim()})`)
  const badges = await page.locator(`${CHECK_ROW} .badge`).allInnerTexts()
  check(badges.every((b) => /^(PASS|WARN|FAIL)$/.test(b.trim())), 'every row shows PASS, WARN or FAIL as text')
  const helperRow = await page.locator(CHECK_ROW, { hasText: 'Admin helper' }).first().innerText()
  check(/WARN/.test(helperRow) && /Safe mode/i.test(helperRow), 'in safe mode the helper row is a WARN that says safe mode')
  check((await page.locator('.doctor-todo').count()) > 0, 'rows that are not PASS say what to do')
  const dataRows = await page.locator(CHECK_ROW, { hasText: 'data.json' }).first().innerText()
  check(/PASS/.test(dataRows) && /version 3/.test(dataRows), 'data.json is readable and its version is shown')
  await shot('checks', page.locator('main.content'))

  // ---- 2. diagnostics ------------------------------------------------------------
  // the diagnostics report card is a Debug part of the Doctor page
  await setLevel(page, 'debug')
  fs.appendFileSync(path.join(dataDir, 'helper.log'), `\n12:00:00 [probe] opened ${os.homedir()}\\Documents\\x.txt as ${os.userInfo().username}\n12:00:01 [probe] token=${'ab12cd34'.repeat(8)}\n`)
  await page.getByRole('button', { name: 'Save a diagnostics report' }).click()
  await page.getByText('Report saved').waitFor({ timeout: 30000 })
  check(fs.existsSync(diagFile), `the diagnostics report was written (${path.basename(diagFile)})`)
  const diag = fs.readFileSync(diagFile, 'utf8')
  check(/\[PASS\]/.test(diag) && /\[WARN\]/.test(diag), 'the report lists check results')
  check(diag.includes('App version:') && diag.includes('Electron:'), 'the report has versions')
  check(diag.includes('[probe] opened'), 'the report has the log tail')
  // The exact name as a word; the fixed header sentence says "your user profile" in lower case.
  const userName = os.userInfo().username
  const nameRe = new RegExp(`(?<![A-Za-z0-9])${userName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9])`)
  check(!nameRe.test(diag.split('\r\n').slice(4).join('\r\n')), 'the report has no user name')
  check(!diag.includes(os.homedir()), 'the report has no profile path')
  check(!diag.includes('ab12cd34ab12cd34'), 'the report has no token-like text')
  check(diag.includes('%USERPROFILE%'), 'paths under the profile are shown as %USERPROFILE%')
  await shot('diagnostics-saved', page.locator('section', { hasText: 'Diagnostics report' }).first())

  // ---- 3. light theme ---------------------------------------------------------------
  await page.locator('nav .nav-item', { hasText: 'Settings' }).first().click()
  await openDetails(page, /^Theme$/) // the theme cards are folded under Settings › Theme and look since the redesign
  await page.getByRole('button', { name: 'Light', exact: true }).click()
  await sleep(500)
  await page.locator('nav .nav-item', { hasText: 'Doctor' }).first().click()
  await page.locator('.doctor-summary', { hasText: 'passed' }).waitFor({ timeout: 30000 })
  await shot('checks-light', page.locator('main.content'))
  await page.locator('nav .nav-item', { hasText: 'Settings' }).first().click()
  await openDetails(page, /^Theme$/) // the theme cards are folded under Settings › Theme and look since the redesign
  await page.getByRole('button', { name: 'Dark', exact: true }).click()
  check(pageErrors.length === 0, `no uncaught page errors (${pageErrors.join('; ')})`)

} catch (e) {
  console.error('--- app log (tail) ---\n' + log.slice(-3000))
  throw e
} finally {
  if (browser) await browser.close().catch((e) => console.error('disconnect failed:', e.message))
  stopApp()
  await sleep(3000)
  for (const dir of [dataDir, docDir]) {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 })
    } catch (e) {
      console.error(`could not remove the throwaway folder ${dir}: ${e.message}`)
    }
  }
}
