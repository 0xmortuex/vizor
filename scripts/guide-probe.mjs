/* global document -- used inside page.evaluate callbacks, which run in the app page */
// Drives the setup wizard (it replaced the getting-started tour and the Dashboard's "Set up" card) and the
// Game boost checklist in a real window, and takes docs/screenshots/guide-*.png. Rules: docs/DESIGN.md
// "Setup wizard", src/shared/wizard.ts.
//
//  - Starts the BUILT app (`pnpm build:app` first; electron-vite preview --skipBuild) with VIZOR_SAFE_MODE=1
//    and a throwaway data folder. In safe mode every system change is only logged, so nothing on this PC is
//    changed. VIZOR_SHOW_WIZARD=1 lets the wizard open by itself in safe mode (it is shut otherwise).
//  - Start 1 (a new install, data.json already on the levels): the wizard opens by itself. It is walked
//    through all seven steps: language, look (layout switched live), level (Advanced chosen through the
//    UI), requirements, games, startup and the summary with its "finish later" links. Finishing is
//    remembered in guide.json; Settings and the header search open it again; Esc closes it.
//    Then the Game boost checklist (an Advanced part of the page), with two dummy "games": copies of
//    PING.EXE named DemoShooterGame.exe and DemoRacerGame.exe in a temp folder (a third profile, Demo Idle,
//    is never started). Each dummy is stopped by its exact PID, after its live path is read again.
//  - Start 2 (same folder): a finished wizard is not offered again.
//  - Start 3 (a new folder): Esc on the first screen is remembered as skipped.
//  - Start 4 (an existing install that was offered the banner): the banner shows instead of the wizard;
//    "Open the setup" opens the wizard and "Not now" is remembered.
//  - Attaches over the DevTools protocol and clicks inside the page only. No OS-level input.
//  - Ends what it started with scripts/lib/probe-stop.mjs (each PID's live path and command line are read
//    again first; no tree kill, nothing by name). Does not touch dist\ (the installed copy).
//
// A failed check is printed and the walk goes on where it can; the exit code is 1 when any check failed.
// Run: pnpm build:app && node scripts/guide-probe.mjs [--out <dir>] [--port 9361]
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { endPidIfExe, stopDevApp } from './lib/probe-stop.mjs'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const argValue = (name) => {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : undefined
}
const outDir = argValue('--out') ?? path.join(root, 'docs', 'screenshots')
const basePort = Number(argValue('--port') ?? 9361)
fs.mkdirSync(outDir, { recursive: true })
if (!fs.existsSync(path.join(root, 'out', 'main', 'index.js'))) throw new Error('out/ is missing: run `pnpm build:app` first')
const tempDirs = []
const tempDir = (name) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), `vizor-guide-${name}-`))
  tempDirs.push(d)
  return d
}
const dummyDir = tempDir('dummy')

const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
demo.games[0].exe = 'DemoShooterGame.exe'
demo.games[0].name = 'Demo Shooter'
demo.games[1].exe = 'DemoRacerGame.exe'
demo.games[1].name = 'Demo Racer'
demo.games[1].boost = { ...demo.games[0].boost, enabled: false, auto: false, closeApps: [], suspendApps: [] }
demo.games.push({ ...structuredClone(demo.games[1]), id: 'demo-idle', name: 'Demo Idle', exe: 'DemoIdleGame.exe' })
// a data.json written by this version (it has uiLevel), so the folder counts as a new install
demo.settings.uiLevel = 'basic'
demo.settings.uiDebug = false
const shooterId = demo.games[0].id
const racerId = demo.games[1].id

/** A throwaway data folder with data.json and, when given, guide.json. */
function dataFolder(name, guide) {
  const d = tempDir(name)
  fs.writeFileSync(path.join(d, 'data.json'), JSON.stringify(demo, null, 2))
  if (guide) fs.writeFileSync(path.join(d, 'guide.json'), JSON.stringify(guide, null, 2))
  return d
}

// ---- the dummy games --------------------------------------------------------------------------------
function startDummy(name) {
  const exe = path.join(dummyDir, name)
  fs.copyFileSync('C:\\Windows\\System32\\PING.EXE', exe)
  const child = spawn(exe, ['-n', '2000', '127.0.0.1'], { windowsHide: true, stdio: 'ignore' })
  console.log('started dummy game', name, 'PID', child.pid)
  return { exe, pid: child.pid }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const failures = []
function check(cond, what) {
  if (cond) console.log('ok:', what)
  else {
    console.log('FAILED:', what)
    failures.push(what)
  }
}
/** A check the rest of the walk depends on: stops the run. */
function must(cond, what) {
  if (!cond) throw new Error(`CHECK FAILED: ${what}`)
  console.log('ok:', what)
}

const cli = path.join(root, 'node_modules', 'electron-vite', 'bin', 'electron-vite.js')
function launch(port, dataDir) {
  const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir, VIZOR_SHOW_WIZARD: '1' }
  delete env.ELECTRON_RENDERER_URL
  const child = spawn(process.execPath, [cli, 'preview', '--skipBuild', '--', `--remote-debugging-port=${port}`], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
  const app = { pid: child.pid, port, dataDir, log: '', browser: null, stopped: false }
  child.stdout.on('data', (d) => (app.log += d))
  child.stderr.on('data', (d) => (app.log += d))
  console.log('started app, PID', app.pid, 'port', port, 'data folder', dataDir)
  return app
}

const stoppedPids = []
const leftPids = []
async function stopApp(app) {
  if (app.stopped) return
  app.stopped = true
  await app.browser?.close().catch(() => undefined)
  const r = stopDevApp({ pid: app.pid, port: app.port, cli, dataDir: app.dataDir, root })
  stoppedPids.push(...r.stopped)
  leftPids.push(...r.notKilled)
}

async function attach(app) {
  let up = false
  for (let i = 0; i < 120 && !up; i++) {
    try {
      up = (await fetch(`http://127.0.0.1:${app.port}/json/version`)).ok
    } catch {
      await sleep(500)
    }
  }
  if (!up) throw new Error(`the app did not open the debugging port ${app.port} in time.\n${app.log.slice(-2000)}`)
  app.browser = await chromium.connectOverCDP(`http://127.0.0.1:${app.port}`)
  const context = app.browser.contexts()[0]
  const isMain = (p) => !/overlay|crosshair|sounds/.test(p.url())
  let page = context.pages().find(isMain)
  for (let i = 0; i < 40 && !page; i++) {
    await sleep(500)
    page = context.pages().find(isMain)
  }
  if (!page) throw new Error('no app window found')
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.waitForSelector('.nav-item', { timeout: 30000 })
  return page
}

const readJson = (dir, name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'))
const readGuide = (dir) => (fs.existsSync(path.join(dir, 'guide.json')) ? readJson(dir, 'guide.json') : null)
/** guide.json is written through the app's async save: wait for the value instead of reading once. */
async function guideMark(dir, want) {
  let got
  for (let i = 0; i < 20; i++) {
    got = readGuide(dir)?.wizard
    if (got === want) return got
    await sleep(250)
  }
  return got
}
const active = (page) =>
  page.evaluate(() => {
    const e = document.activeElement
    return e ? { tag: e.tagName, label: e.getAttribute('aria-label') ?? '', inWizard: !!e.closest('.wizard'), text: (e.innerText || '').trim().slice(0, 60) } : null
  })

let pageForShots = null
const shot = async (name, locator) => {
  await sleep(500)
  const file = path.join(outDir, `guide-${name}.png`)
  if (locator) await locator.screenshot({ path: file })
  else await pageForShots.screenshot({ path: file })
  console.log('saved', path.relative(root, file))
}

const apps = []
const dummies = []
try {
  // ======================= start 1: a new install, the wizard opens by itself ======================
  const dir1 = dataFolder('new')
  const app1 = launch(basePort, dir1)
  apps.push(app1)
  const page = await attach(app1)
  pageForShots = page
  const pageErrors = []
  page.on('pageerror', (e) => pageErrors.push(e.message))

  const wizard = page.locator('.wizard[role="dialog"]')
  await wizard.waitFor({ timeout: 30000 })
  const heading = () => wizard.locator('h1').innerText()
  const count = () => wizard.locator('.wizard-count').innerText()
  const foot = wizard.locator('.wizard-foot')
  const next = () => foot.getByRole('button', { name: 'Next', exact: true }).click()
  const skip = () => foot.getByRole('button', { name: 'Skip this step', exact: true }).click()
  const dot = (n, name) => foot.getByRole('button', { name: `Step ${n}: ${name}`, exact: true })

  must((await heading()) === 'Which language would you like?', 'the wizard opens by itself on the first start, at the language step')
  check((await count()) === 'Step 1 of 7', `it says "Step 1 of 7" (saw "${await count()}")`)
  check(await foot.getByRole('button', { name: 'Back', exact: true }).isDisabled(), 'Back is disabled on the first step')
  check((await active(page))?.tag === 'H1', 'the step heading has focus, so a screen reader reads the question')
  check((await page.locator('[data-nav="library"]').count()) === 0, 'Basic (the level of this data.json) leaves Library out of the sidebar')

  // Tab stays inside the wizard (both directions)
  let inside = true
  for (let i = 0; i < 14; i++) {
    await page.keyboard.press('Tab')
    inside = inside && (await active(page))?.inWizard === true
  }
  for (let i = 0; i < 14; i++) {
    await page.keyboard.press('Shift+Tab')
    inside = inside && (await active(page))?.inWizard === true
  }
  check(inside, 'Tab and Shift+Tab stay inside the wizard')

  // 1 language: English stays chosen
  const english = wizard.getByRole('group', { name: 'Language' }).getByRole('button', { name: 'English' })
  check((await english.getAttribute('aria-pressed')) === 'true', 'English is the chosen language')
  await shot('wizard-language')
  await next()

  // 2 look: the layout switches live
  must((await heading()) === 'Pick your look', 'Next goes to the look step')
  check((await dot(1, 'Language').getAttribute('data-outcome')) === 'done', 'the language dot is marked done')
  const layouts = wizard.getByRole('group', { name: 'Navigation layout' })
  await layouts.getByRole('button', { name: /Icon rail and panel/ }).click()
  await page.locator('.shell[data-layout="rail"]').waitFor({ timeout: 10000 })
  check(readJson(dir1, 'data.json').settings.navLayout === 'rail', 'choosing the rail layout is saved (settings.navLayout = rail) and the shell switches live')
  await shot('wizard-look')
  await layouts.getByRole('button', { name: /Sidebar with groups/ }).click()
  await page.locator('.shell[data-layout="grouped"]').waitFor({ timeout: 10000 })
  check(readJson(dir1, 'data.json').settings.navLayout === 'grouped', 'and back to the grouped sidebar')
  // Back and Next keep the place
  await foot.getByRole('button', { name: 'Back', exact: true }).click()
  check((await heading()) === 'Which language would you like?', 'Back returns to the language step')
  await next()
  await next()

  // 3 level: Advanced, through the UI
  must((await heading()) === 'How much do you want to see?', 'the level step')
  const levels = wizard.getByRole('group', { name: 'Detail level' })
  check((await levels.getByRole('button', { name: /^Basic/ }).getAttribute('aria-pressed')) === 'true', 'Basic is the chosen level')
  await levels.getByRole('button', { name: /^Advanced/ }).click()
  await page.locator('[data-nav="library"]').waitFor({ state: 'attached', timeout: 10000 })
  check(readJson(dir1, 'data.json').settings.uiLevel === 'advanced', 'choosing Advanced is saved (uiLevel = advanced) and Library joins the sidebar')
  await shot('wizard-level')
  await next()

  // 4 requirements
  must((await heading()) === 'Extras some features need', 'the requirements step')
  for (const name of ['VB-Audio Virtual Cable', 'Admin helper', 'Zapret (for the bypass)', 'LibreHardwareMonitor']) {
    check((await wizard.getByRole('region', { name, exact: true }).count()) === 1, `the requirements list ${name}`)
  }
  const helper = wizard.getByRole('region', { name: 'Admin helper', exact: true })
  const helperBtn = helper.getByRole('button', { name: 'Set up the admin helper' })
  if ((await helperBtn.count()) > 0) {
    check(await helperBtn.isDisabled(), 'the admin helper cannot be set up in safe mode')
    check(await helper.getByText('Safe mode: nothing is installed.').isVisible(), '... and it says why')
  } else check(true, 'the admin helper already counts as installed (no setup button)')
  const zapret = wizard.getByRole('region', { name: 'Zapret (for the bypass)', exact: true })
  const yes = zapret.getByRole('button', { name: 'Yes, I need it' })
  check((await yes.getAttribute('aria-pressed')) === 'false', 'Zapret asks first: nothing is chosen')
  await yes.click()
  await sleep(600)
  check((await yes.getAttribute('aria-pressed')) === 'true', '"Yes, I need it" is chosen and its install card opens')
  await shot('wizard-requirements')
  await zapret.getByRole('button', { name: 'No', exact: true }).click()
  await skip()

  // 5 games: detection ends with a list or "none found"
  must((await heading()) === 'Which games do you play?', 'the games step')
  await wizard.locator('.wizard-games li').first().or(wizard.getByText('No games were found.', { exact: false })).waitFor({ timeout: 30000 })
  const listed = await wizard.locator('.wizard-games li').count()
  const none = await wizard.getByText('No games were found.', { exact: false }).count()
  check(listed > 0 || none === 1, `game detection finished (${listed} listed${none ? ', "none found" shown' : ''})`)
  await shot('wizard-games')
  await skip()

  // 6 startup: start with Windows is locked in safe mode
  must((await heading()) === 'When your PC starts', 'the startup step')
  const withWindows = wizard.getByRole('switch', { name: 'Start with Windows' })
  if ((await withWindows.count()) > 0) check(await withWindows.isDisabled(), 'Start with Windows cannot be changed in safe mode')
  check(await wizard.getByText('Safe mode: start-up is not changed.').isVisible(), '... and it says why')
  await shot('wizard-startup')
  await skip()

  // 7 done: the summary
  must((await heading()) === 'You are set', 'the summary step')
  const row = (name) => wizard.locator('.wizard-summary li', { hasText: name })
  for (const name of ['Language', 'Look', 'Detail level']) check((await row(name).getAttribute('data-outcome')) === 'done', `the summary says ${name}: set up`)
  for (const name of ['Requirements', 'Your games', 'Startup']) check((await row(name).getAttribute('data-outcome')) === 'skipped', `the summary says ${name}: skipped, with a "finish now" link`)
  check((await foot.getByRole('button', { name: 'Skip this step' }).count()) === 0, 'the last step has no Skip')
  await shot('wizard-done')
  await wizard.getByRole('button', { name: 'Finish Startup now' }).click()
  check((await heading()) === 'When your PC starts', '"Finish Startup now" goes back to that step')
  await dot(7, 'Done').click()
  check((await heading()) === 'You are set', 'the progress dot goes to the summary')
  await foot.getByRole('button', { name: 'Start playing', exact: true }).click()
  await wizard.waitFor({ state: 'detached', timeout: 5000 })
  check((await guideMark(dir1, 'done')) === 'done', 'guide.json remembers the wizard as done after "Start playing"')

  // Settings opens it again; Esc closes it, focus returns, "done" is kept
  await page.locator('[data-nav="settings"]').first().click()
  const reopen = page.getByRole('button', { name: 'Open the setup wizard' })
  await reopen.waitFor({ timeout: 10000 })
  await shot('settings-card', page.locator('.card', { hasText: 'Setup wizard' }).first())
  await reopen.focus()
  await reopen.click()
  await wizard.waitFor({ timeout: 5000 })
  check((await heading()) === 'Which language would you like?', 'Settings › Open the setup wizard starts it from the first step')
  await page.keyboard.press('Escape')
  await wizard.waitFor({ state: 'detached', timeout: 5000 })
  const back = await active(page)
  check(back?.text === 'Open the setup wizard', `Esc closes it and focus returns to the Settings button (it is on ${back?.tag} "${back?.text}")`)
  check((await guideMark(dir1, 'done')) === 'done', 'closing it again does not undo a finished setup')

  // the header search opens it too
  await page.keyboard.press('Control+k')
  await page.keyboard.type('setup wizard', { delay: 30 })
  const option = page.getByRole('option', { name: /Open the setup wizard/ }).first()
  await option.waitFor({ timeout: 5000 })
  await option.click()
  await wizard.waitFor({ timeout: 5000 })
  check(true, 'searching "setup wizard" and choosing "Open the setup wizard" opens it')
  await wizard.getByRole('button', { name: 'Close the setup' }).click()
  await wizard.waitFor({ state: 'detached', timeout: 5000 })

  // ======================= the Game boost checklist (Advanced) =====================================
  dummies.push(startDummy('DemoShooterGame.exe'), startDummy('DemoRacerGame.exe'))
  await page.setViewportSize({ width: 1280, height: 1500 })
  await page.locator('[data-nav="boost"]').first().click()
  await page.getByRole('heading', { name: 'How to use this page' }).waitFor({ timeout: 30000 })
  const group = page.getByRole('group', { name: 'Game' })
  await group.getByRole('button', { name: 'Demo Idle' }).click()
  const banner = page.locator('.notice', { hasText: 'Nothing is applied' })
  await banner.first().waitFor({ timeout: 30000 })
  const idleText = (await banner.first().innerText()).replace(/\s+/g, ' ')
  console.log('banner (idle game):', idleText)
  check(/Nothing is applied\. Demo Idle is not running\./.test(idleText), 'a game that is not running says so, and that nothing is applied')
  check(/Choose a preset, then start the game/.test(idleText), '... and what to do first')
  await page.setViewportSize({ width: 1280, height: 1300 })
  await shot('boost-top', page.locator('.page').first())

  // the game the dummy processes stand for is detected by the watcher every 2 s
  await group.getByRole('button', { name: 'Demo Racer' }).click()
  await page.locator('.guide-step').first().waitFor({ timeout: 30000 })
  const stepsText = async () => (await page.locator('.guide-step').allInnerTexts()).map((t) => t.replace(/\s+/g, ' '))
  let steps = await stepsText()
  console.log(steps.join('\n'))
  check(steps.length === 5, 'five steps are listed')
  check(/Pick the game.*Not yet.*switched off/.test(steps[0]), 'step 1: the selected game is named and its boost is off')
  check(/Choose a preset.*Not yet/.test(steps[1]), 'step 2: not done')
  check(/Preview.*Blocked.*Choose a preset first/.test(steps[2]), 'step 3: blocked with the reason')
  check(/Blocked.*Choose a preset first/.test(steps[3]), 'step 4: blocked with the reason')
  check(/Check it helped.*Blocked.*overlay is off.*Compare needs its readings/.test(steps[4]), 'step 5: blocked because the overlay is off, in words')

  // recommended setup
  await page.getByRole('button', { name: 'Recommended setup' }).click()
  const rec = page.getByRole('dialog', { name: /Recommended setup for Demo Racer/ })
  await rec.waitFor({ timeout: 5000 })
  const autoBox = rec.getByRole('checkbox', { name: /Apply when the game starts/ })
  check(!(await autoBox.isChecked()), 'in the recommended-setup dialog, auto-apply is OFF by default')
  await shot('recommended-dialog')
  await rec.getByRole('button', { name: 'Set it up' }).click()
  await rec.waitFor({ state: 'detached', timeout: 15000 })
  await page.getByText('Recommended setup is done for Demo Racer.').waitFor({ timeout: 15000 })
  await sleep(500)
  const cfg = readJson(dir1, 'boost2.json').games[racerId]
  check(JSON.stringify([...cfg.tweaks].sort()) === JSON.stringify(['capture.gameDvrOff', 'capture.gameModeOn', 'game.ecoQosOff', 'power.minProcessor']), 'boost2.json holds exactly the Safe preset')
  check(cfg.auto === false, 'auto-apply stayed OFF')
  const games = readJson(dir1, 'data.json').games
  check(games.find((g) => g.id === racerId).boost.enabled === true, "the game's boost was switched on through the normal save")
  check(games.find((g) => g.id === shooterId).boost.enabled === true && games.length === 3, 'no other game was changed')
  steps = await stepsText()
  check(/Pick the game.*Done/.test(steps[0]) && /Choose a preset.*Done.*Safe preset is on/.test(steps[1]), 'steps 1 and 2 are now done')
  await shot('recommended-done', page.locator('.guide-card'))

  // preview from the guide
  await page.locator('.guide-step').nth(2).getByRole('button', { name: 'Preview' }).click()
  await page.getByLabel('Advanced boost preview').waitFor({ timeout: 30000 })
  await sleep(500)
  steps = await stepsText()
  check(/Preview what will change.*Done.*Nothing has changed yet/.test(steps[2]), 'step 3 is done after a preview, and says nothing changed yet')
  console.log('"already on" explanation shown:', (await page.locator('.already-on-hint').count()) > 0)
  await shot('preview')

  // apply from the guide (the dummy must have been seen as running)
  const applyBtn = page.locator('.guide-step').nth(3).getByRole('button', { name: 'Apply now' })
  await applyBtn.waitFor({ timeout: 30000 })
  await applyBtn.click()
  const applied = page.locator('.notice', { hasText: 'Applied now to Demo Racer' })
  await applied.first().waitFor({ timeout: 30000 })
  const appliedText = (await applied.first().innerText()).replace(/\s+/g, ' ')
  console.log('banner (applied):', appliedText)
  check(/Applied now to Demo Racer \(running\)\./.test(appliedText), 'the banner names the game it was applied to')
  steps = await stepsText()
  check(/Done.*Applied now to Demo Racer/.test(steps[3]), 'step 4 is done')

  // applied to one game, editing another
  await group.getByRole('button', { name: 'Demo Idle' }).click()
  const other = page.locator('.notice', { hasText: 'Applied now to Demo Racer (running). You are editing Demo Idle (not running).' })
  await other.first().waitFor({ timeout: 30000 })
  check(true, 'the banner says: Applied now to Demo Racer (running). You are editing Demo Idle (not running).')
  steps = await stepsText()
  check(/Blocked.*Demo Racer/.test(steps[3]) || /Choose a preset first/.test(steps[3]), 'for the other game, step 4 says why it is blocked')
  await shot('banner-two-games', other.first())

  // the details disclosure
  await group.getByRole('button', { name: 'Demo Racer' }).click()
  const table = page.getByRole('list', { name: 'Advanced boost tweaks' })
  await table.waitFor({ timeout: 30000 })
  check((await table.locator('li.tweak-item').count()) === 11, 'the list still shows all 11 tweaks')
  check((await table.locator('details[open]').count()) === 0, "every tweak's Details is collapsed by default")
  const longText = 'On the ACTIVE power plan'
  check(!(await table.getByText(longText).first().isVisible()), 'the long paragraph is hidden until Details is opened')
  await table.getByText('Details', { exact: true }).first().click()
  check(await table.getByText(longText).first().isVisible(), 'opening Details shows the long text')
  await shot('tweak-details', page.locator('.card', { hasText: 'Advanced boost for' }).first())

  // restore, then collapse the checklist and prove it is remembered
  await page.getByRole('button', { name: 'Restore everything now' }).click()
  await page.getByText(/Nothing is applied yet\. Demo Racer is running/).waitFor({ timeout: 30000 })
  check(!fs.existsSync(path.join(dir1, 'boost2-session.json')), 'the restore record is gone after "Restore everything now"')
  await page.getByRole('button', { name: 'Hide steps' }).click()
  await sleep(500)
  check(readJson(dir1, 'guide.json').boostGuideOpen === false, 'guide.json remembers the checklist as closed')
  check(await page.getByRole('button', { name: 'Show steps' }).isVisible(), 'the button now says Show steps')
  await page.reload()
  await page.waitForSelector('.nav-item', { timeout: 30000 })
  check((await page.locator('.wizard').count()) === 0, 'a reload does not open the finished wizard again')
  await page.locator('[data-nav="boost"]').first().click()
  await page.getByRole('button', { name: 'Show steps' }).waitFor({ timeout: 15000 })
  check((await page.locator('.guide-step').count()) === 0, 'after a reload the checklist is still collapsed')
  await shot('collapsed', page.locator('.guide-card'))
  await page.getByRole('button', { name: 'Show steps' }).click()
  await page.locator('.guide-step').first().waitFor({ timeout: 10000 })
  check(readJson(dir1, 'guide.json').boostGuideOpen === true, 'and it opens again')

  check(pageErrors.length === 0, `no page errors (${pageErrors.join(' | ')})`)
  await stopApp(app1)

  // ======================= start 2: a finished wizard is not offered again =========================
  await sleep(1500)
  const app2 = launch(basePort + 1, dir1)
  apps.push(app2)
  const page2 = await attach(app2)
  await sleep(2500)
  check((await page2.locator('.wizard').count()) === 0, 'on the next start (even with the wizard forced in safe mode) a finished wizard is not offered again')
  check((await page2.locator('.wizard-banner').count()) === 0, '... and no banner either')
  check(readGuide(dir1)?.wizard === 'done', 'guide.json still says done')
  await stopApp(app2)

  // ======================= start 3: Esc on the first screen counts as skipped ======================
  await sleep(1500)
  const dir3 = dataFolder('skip')
  const app3 = launch(basePort + 2, dir3)
  apps.push(app3)
  const page3 = await attach(app3)
  await page3.locator('.wizard').waitFor({ timeout: 30000 })
  await page3.keyboard.press('Escape')
  await page3.locator('.wizard').waitFor({ state: 'detached', timeout: 5000 })
  check((await guideMark(dir3, 'skipped')) === 'skipped', 'Esc on the first start closes the wizard and guide.json remembers it as skipped')
  await stopApp(app3)

  // ======================= start 4: an existing install gets the banner, never the wizard ==========
  await sleep(1500)
  const dir4 = dataFolder('banner', { version: 1, boostGuideOpen: false, tourSeenVersion: 1, setupClosed: true, wizard: 'banner' })
  const app4 = launch(basePort + 3, dir4)
  apps.push(app4)
  const page4 = await attach(app4)
  pageForShots = page4
  await sleep(3000)
  check((await page4.locator('.wizard').count()) === 0, 'an existing install (offered the banner before) is not put through the wizard')
  const offerBanner = page4.getByRole('region', { name: 'New: a quick setup' })
  // docs/DESIGN.md: safe mode shows nothing "unless VIZOR_SHOW_WIZARD=1", and wizardOffer() answers 'banner' here
  if ((await offerBanner.count()) === 0) {
    check(false, 'the existing-install banner shows with VIZOR_SHOW_WIZARD=1 in safe mode (it does not: WizardBanner is hidden whenever safe mode is on, see bannerShown in components/Wizard.tsx)')
  } else {
    check(true, 'the existing-install banner shows')
    await shot('wizard-banner', offerBanner)
    await offerBanner.getByRole('button', { name: 'Open the setup' }).click()
    await page4.locator('.wizard').waitFor({ timeout: 5000 })
    check(true, '"Open the setup" opens the wizard')
    // a reload drops the open wizard without remembering anything, so the banner is offered again
    await page4.reload()
    await page4.waitForSelector('.nav-item', { timeout: 30000 })
    await offerBanner.waitFor({ timeout: 10000 })
    await offerBanner.getByRole('button', { name: 'Not now' }).click()
    await offerBanner.waitFor({ state: 'detached', timeout: 5000 })
    check((await guideMark(dir4, 'skipped')) === 'skipped', '"Not now" hides the banner and guide.json remembers it as skipped')
  }
  await stopApp(app4)
} catch (err) {
  console.error(String(err))
  console.error('app output tail:\n' + apps.at(-1)?.log.slice(-1500))
  process.exitCode = 1
} finally {
  for (const a of apps) await stopApp(a)
  for (const d of dummies) {
    const r = endPidIfExe(d.pid, d.exe)
    console.log('dummy game PID', d.pid, r.reason)
    if (r.ended) stoppedPids.push(d.pid)
  }
  await sleep(500)
  for (const d of tempDirs) fs.rmSync(d, { recursive: true, force: true })
  console.log('stopped PIDs:', [...new Set(stoppedPids)].join(', ') || '(none)')
  if (leftPids.length > 0) console.log('PIDs left running, check them by hand:', [...new Set(leftPids)].join(', '))
  if (failures.length > 0) {
    console.log(`\n${failures.length} check(s) failed:\n - ${failures.join('\n - ')}`)
    process.exitCode = 1
  } else if (process.exitCode !== 1) console.log('\nPASS')
}
