// planc: screenshots for option C (docs/vizor-plan-c.md), step by step. Step 0: the new Slider and Segmented
// on the pages with sliders, in Warm Stone and a light theme, English and Turkish, and the small window.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder
//    (scripts/demo-data.json). Nothing on this PC is changed.
//  - Closes the app it started, by its PID.
// Step 1: the live bar (full and compact) and the tinted sidebar, plus the chip-fit check: it fails (exit 1) when any
// chip's text is cut off or the bar overflows, in EN and TR, at 980x640 and 1100x700, in full and compact.
// Step 2: Home as rows, the readiness ring (before and after a Doctor scan) and the fold at Advanced.
// Step 3: the Games list as rows, a game's own page at Basic, its fold at Advanced, Turkish at 980x640, a light theme.
// Step 4: Audio's side list; the Microphone view at Basic, its folds at Advanced, Voice changer, Limiter (fold at Advanced),
// Turkish at 980x640, a light theme. Logs the rows in each fold.
// Run: node scripts/planc-screenshots.mjs [--step 0|1|2|3|4|5|6a|6b|6c] [--out <dir>]   (default step 1, out/planc-screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'out', 'planc-screenshots')
const si = process.argv.indexOf('--step')
const step = si >= 0 ? process.argv[si + 1] : '1'
if (!['0', '1', '2', '3', '4', '5', '6a', '6b', '6c'].includes(step)) throw new Error(`--step must be 0, 1, 2, 3, 4, 5, 6a, 6b or 6c, got ${step}`)
const misfits = []
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-planc-'))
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
  const set = async (patch) => {
    await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
    await sleep(900)
  }
  const open = async (page) => {
    await win.locator(`.nav-item[data-nav="${page === 'dashboard' ? 'games' : 'dashboard'}"]`).first().click()
    await sleep(600)
    await win.locator(`.nav-item[data-nav="${page}"]`).first().click()
    await sleep(1800)
  }
  const shot = async (name, w = 1440, hgt = 900) => {
    await win.setViewportSize({ width: w, height: hgt })
    await sleep(700)
    await win.screenshot({ path: path.join(outDir, `step${step}-${name}.png`) })
    console.log('saved', name)
  }
  // the first slider on the page in view, so the shot shows it
  const toSlider = async () => {
    await win.evaluate(() => globalThis.document.querySelector('input.slider')?.scrollIntoView({ block: 'center' }))
    await sleep(500)
  }
  const sliders = async () => win.evaluate(() => globalThis.document.querySelectorAll('input.slider').length)

  // every chip text cut off (ellipsis) and a bar wider than its box, as readable lines
  const fit = async () =>
    win.evaluate(() => {
      const bad = []
      const bar = globalThis.document.querySelector('.live-bar')
      if (!bar) return ['no .live-bar on the page']
      if (bar.scrollWidth > bar.clientWidth) bad.push(`bar overflows: ${bar.scrollWidth} > ${bar.clientWidth}`)
      for (const el of bar.querySelectorAll('.live-chip-label, .live-chip-sub')) {
        if (el.offsetParent !== null && el.scrollWidth > el.clientWidth) bad.push(`cut off: "${el.textContent}" ${el.scrollWidth} > ${el.clientWidth}`)
      }
      return bad
    })

  if (step === '1') {
    await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'en', theme: 'warm-stone', liveBar: 'full' })
    await open('dashboard')
    await shot('home-en-warmstone-full')
    await set({ theme: 'light-blue' })
    await shot('home-en-lightblue-full')
    await set({ theme: 'warm-stone' })
    await open('settings')
    await win.evaluate(() => globalThis.document.querySelector('[data-search-id="settings.liveBar"]')?.scrollIntoView({ block: 'center' }))
    await shot('settings-en-livebar-setting')
    await open('dashboard')
    for (const language of ['en', 'tr']) {
      for (const liveBar of ['full', 'compact']) {
        await set({ language, liveBar })
        for (const [w, hgt] of [[980, 640], [1100, 700]]) {
          await shot(`fit-${language}-${liveBar}-${w}`, w, hgt)
          for (const m of await fit()) misfits.push(`${language} ${liveBar} ${w}x${hgt}: ${m}`)
        }
      }
    }
    await set({ liveBar: 'hidden' })
    await shot('home-tr-hidden')
    await set({ language: 'en', liveBar: 'full' })
    // the Doctor opens on the newest saved scan and runs nothing; Check again saves one to the History tab
    await set({ language: 'en' })
    await open('doctor')
    await shot('doctor-en-never-run')
    await win.locator('.lyt-hero button.btn.primary, .lyt-hero button').first().click()
    await win.waitForSelector('.doctor-summary', { timeout: 60000 })
    await sleep(1500)
    await shot('doctor-en-after-check')
    await win.locator('.subnav-item[data-view="history"]').click()
    await sleep(800)
    await win.locator('details.checkup > summary').first().click()
    await sleep(1200)
    await shot('doctor-en-history-open')
    await open('doctor') // reopened: the saved scan, no new one
    const count = await win.locator('details.checkup').count()
    await shot('doctor-en-reopened')
    console.log('check-ups kept after reopening:', count)
  }

  // step 2: Home as rows, the readiness ring (empty, then after a Doctor scan), the fold at Advanced
  if (step === '2') {
    const top = async () => win.evaluate(() => globalThis.document.getElementById('main')?.scrollTo(0, 0))
    const scrollTo = async (sel) => win.evaluate((s) => globalThis.document.querySelector(s)?.scrollIntoView({ block: 'start' }), sel)
    await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'en', theme: 'warm-stone', liveBar: 'full' })
    await open('dashboard')
    await shot('home-en-basic-never-run')
    await open('doctor')
    await win.locator('.lyt-hero button').first().click()
    await win.waitForSelector('.doctor-summary', { timeout: 60000 })
    await open('dashboard')
    await shot('home-en-basic-ring')
    await scrollTo('[data-search-id="p.play.dashboard.dashboard.games.title"]')
    await shot('home-en-basic-rows')
    await set({ uiLevel: 'advanced' })
    await scrollTo('.lyt-fold')
    await win.locator('.lyt-fold > summary').first().click()
    await sleep(600)
    await shot('home-en-advanced-fold')
    console.log('fold rows at Advanced:', await win.locator('.lyt-fold .ds-setting-row').count())
    await set({ uiLevel: 'basic', language: 'tr' })
    await top()
    await shot('home-tr-basic')
    await scrollTo('[data-search-id="p.play.dashboard.dashboard.games.title"]')
    await shot('home-tr-basic-rows')
    await top()
    await shot('home-tr-small', 980, 640)
    await set({ language: 'en', theme: 'light-blue' })
    await top()
    await shot('home-en-lightblue')
    await set({ theme: 'warm-stone' })
  }

  // step 3: the Games list as rows, a game's own page (Basic), its "More options" fold (Advanced), Turkish small, light
  if (step === '3') {
    const top = async () => win.evaluate(() => globalThis.document.getElementById('main')?.scrollTo(0, 0))
    const scrollTo = async (sel) => win.evaluate((s) => globalThis.document.querySelector(s)?.scrollIntoView({ block: 'start' }), sel)
    // the Games page remembers an open game; its "Games" crumb goes back to the list
    const toList = async () => {
      const back = win.locator('.lyt-crumbs button').first()
      if ((await back.count()) > 0) {
        await back.click()
        await sleep(800)
      }
    }
    const openFirst = async () => {
      await win.locator('.game-row-open').first().click()
      await win.locator('.lyt-crumbs [aria-current="page"]').waitFor({ timeout: 15000 })
      await sleep(1500)
      await top()
    }
    // the demo data has two games (scripts/demo-data.json); safe mode adds none
    await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'en', theme: 'warm-stone', liveBar: 'full' })
    await open('games')
    await toList()
    await shot('games-en-list')
    await openFirst()
    await shot('game-en-basic')
    await scrollTo('[data-search-id="games.profile"]')
    await shot('game-en-basic-profile')
    console.log('fold rows at Basic:', await win.locator('.lyt-fold .ds-setting-row').count())
    await set({ uiLevel: 'advanced' })
    await scrollTo('.lyt-fold')
    if ((await win.locator('.lyt-fold').first().getAttribute('open')) === null) await win.locator('.lyt-fold > summary').first().click()
    await sleep(600)
    await shot('game-en-advanced-fold')
    console.log('fold rows at Advanced:', await win.locator('.lyt-fold .ds-setting-row').count())
    await set({ uiLevel: 'basic', language: 'tr' })
    await top()
    await shot('game-tr-small', 980, 640)
    await toList()
    await shot('games-tr-list-small', 980, 640)
    await set({ language: 'en', theme: 'light-blue' })
    await openFirst()
    await shot('game-en-lightblue')
    await set({ theme: 'warm-stone' })
  }

  // step 4: Audio as one side list; the Microphone view (Basic), its folds at Advanced, Voice changer, Limiter
  if (step === '4') {
    const top = async () => win.evaluate(() => globalThis.document.getElementById('main')?.scrollTo(0, 0))
    const scrollTo = async (sel) => win.evaluate((s) => globalThis.document.querySelector(s)?.scrollIntoView({ block: 'start' }), sel)
    const view = async (id) => {
      await win.locator(`.audio-views .subnav-item[data-view="${id}"]`).click()
      await sleep(1500)
      await top()
    }
    // rows in each fold of the view, in page order (the Microphone view has the mic fold, then push to talk)
    const foldRows = async () =>
      win.evaluate(() => [...globalThis.document.querySelectorAll('.lyt-fold')].map((f) => f.querySelectorAll('.ds-setting-row').length))
    const openFold = async () => {
      await scrollTo('.lyt-fold')
      if ((await win.locator('.lyt-fold').first().getAttribute('open')) === null) await win.locator('.lyt-fold > summary').first().click()
      await sleep(600)
    }
    await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'en', theme: 'warm-stone', liveBar: 'full' })
    await open('audio')
    await view('microphone')
    await shot('mic-en-basic')
    console.log('mic fold rows at Basic:', (await foldRows()).join(', '))
    await set({ uiLevel: 'advanced' })
    await openFold()
    await shot('mic-en-advanced-fold')
    console.log('mic fold rows at Advanced:', (await foldRows()).join(', '))
    await set({ uiLevel: 'basic' })
    await view('voicefx')
    await shot('voicefx-en-basic')
    console.log('voice changer fold rows at Basic:', (await foldRows()).join(', '))
    await view('limiter')
    await shot('limiter-en-basic')
    await set({ uiLevel: 'advanced' })
    await openFold()
    await shot('limiter-en-advanced-fold')
    console.log('limiter fold rows at Advanced:', (await foldRows()).join(', '))
    await set({ uiLevel: 'basic', language: 'tr' })
    await view('microphone')
    await shot('mic-tr-small', 980, 640)
    await set({ language: 'en', theme: 'light-blue' })
    await top()
    await shot('mic-en-lightblue')
    await set({ theme: 'warm-stone' })
  }

  // step 5: the Doctor's Check-up view: ring and counts, findings with the fix on the right, passed checks folded at Advanced
  if (step === '5') {
    const top = async () => win.evaluate(() => globalThis.document.getElementById('main')?.scrollTo(0, 0))
    const scrollTo = async (sel) => win.evaluate((s) => globalThis.document.querySelector(s)?.scrollIntoView({ block: 'start' }), sel)
    await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'en', theme: 'warm-stone', liveBar: 'full' })
    await open('doctor')
    await win.locator('.lyt-hero button').first().click()
    await win.waitForSelector('.doctor-summary', { timeout: 60000 })
    await sleep(1500)
    await shot('doctor-en-basic')
    console.log('findings:', await win.locator('.doctor-find').count(), '| fail:', await win.locator('.doctor-find.fail').count(), '| disabled "no fix":', await win.locator('.doctor-acts button[disabled]').count())
    await scrollTo('.doctor-finds')
    await shot('doctor-en-basic-findings')
    await set({ uiLevel: 'advanced' })
    await scrollTo('.doctor-passed')
    await win.locator('.doctor-passed > summary').click()
    await sleep(600)
    await shot('doctor-en-advanced-passed')
    console.log('passed rows in the fold:', await win.locator('.doctor-passed .doctor-row').count())
    await set({ uiLevel: 'basic', language: 'tr' })
    await top()
    await shot('doctor-tr-small', 980, 640)
    await scrollTo('.doctor-finds')
    await shot('doctor-tr-small-findings', 980, 640)
    await set({ language: 'en', theme: 'light-blue' })
    await top()
    await shot('doctor-en-lightblue')
    await set({ theme: 'warm-stone' })
  }

  // step 6a: Game boost (rows + "More options" fold at Advanced), Bypass (Save at Basic), Overlay, Crosshair (Options fold)
  if (step === '6a') {
    const top = async () => win.evaluate(() => globalThis.document.getElementById('main')?.scrollTo(0, 0))
    const scrollTo = async (sel) => win.evaluate((s) => globalThis.document.querySelector(s)?.scrollIntoView({ block: 'start' }), sel)
    const foldRows = async () => win.evaluate(() => [...globalThis.document.querySelectorAll('.lyt-fold')].map((f) => f.querySelectorAll('.ds-setting-row').length))
    const openFold = async () => {
      await scrollTo('.lyt-fold')
      if ((await win.locator('.lyt-fold').first().getAttribute('open')) === null) await win.locator('.lyt-fold > summary').first().click()
      await sleep(600)
    }
    await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'en', theme: 'warm-stone', liveBar: 'full' })
    for (const page of ['boost', 'bypass', 'overlay', 'crosshair']) {
      await open(page)
      await top()
      await shot(`${page}-en-basic`)
      await win.evaluate(() => globalThis.document.getElementById('main')?.scrollBy(0, 700))
      await sleep(500)
      await shot(`${page}-en-basic-lower`)
      console.log(`${page} folds at Basic:`, (await foldRows()).join(', ') || 'none shown')
    }
    console.log('bypass Save buttons at Basic:', await (async () => { await open('bypass'); return win.getByRole('button', { name: 'Save', exact: true }).count() })())
    await set({ uiLevel: 'advanced' })
    for (const page of ['boost', 'crosshair']) {
      await open(page)
      await openFold()
      await shot(`${page}-en-advanced-fold`)
      console.log(`${page} fold rows at Advanced:`, (await foldRows()).join(', '))
    }
    await set({ uiLevel: 'basic', language: 'tr' })
    for (const page of ['boost', 'overlay']) {
      await open(page)
      await top()
      await shot(`${page}-tr-small`, 980, 640)
    }
    await set({ language: 'en', theme: 'light-blue' })
    await open('boost')
    await top()
    await shot('boost-en-lightblue')
    await set({ theme: 'warm-stone' })
  }

  // step 6b: Soundboard (toolbar More menu, overlay rows), Screen (folds), Gamma light (hotkey section), Network Basic (status rows)
  if (step === '6b') {
    const top = async () => win.evaluate(() => globalThis.document.getElementById('main')?.scrollTo(0, 0))
    const scrollTo = async (sel) => win.evaluate((s) => globalThis.document.querySelector(s)?.scrollIntoView({ block: 'start' }), sel)
    const foldRows = async () => win.evaluate(() => [...globalThis.document.querySelectorAll('.lyt-fold')].map((f) => f.querySelectorAll('.ds-setting-row').length))
    await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'en', theme: 'warm-stone', liveBar: 'full' })
    await open('audio')
    await win.locator('.audio-views .subnav-item[data-view="soundboard"]').click()
    await sleep(1500)
    await shot('soundboard-en-basic')
    await win.locator('.snd-toolbar').scrollIntoViewIfNeeded()
    await win.evaluate(() => globalThis.document.getElementById('main')?.scrollBy(0, 300))
    await win.locator('.snd-more > summary').click()
    await sleep(500)
    await shot('soundboard-en-more-open')
    await win.locator('.snd-more > summary').click()
    await scrollTo('[data-search-id="sboverlay.toggle"]')
    await shot('soundboard-en-overlay-rows')
    await open('screen')
    await top()
    await shot('screen-en-basic')
    console.log('screen folds at Basic:', (await foldRows()).join(', ') || 'none shown')
    await open('network')
    await top()
    await shot('network-en-basic')
    await set({ uiLevel: 'advanced' })
    await open('screen')
    await win.locator('.subnav-item[data-view="picture"]').click()
    await sleep(800)
    await scrollTo('.lyt-fold')
    await shot('screen-en-advanced-filter-fold')
    console.log('screen picture fold rows at Advanced:', (await foldRows()).join(', '))
    await win.locator('.subnav-item[data-view="eye"]').click()
    await sleep(800)
    await scrollTo('.lyt-fold')
    await shot('screen-en-advanced-eye-fold')
    console.log('screen eye fold rows at Advanced:', (await foldRows()).join(', '))
    await open('gamma')
    await top()
    await win.evaluate(() => globalThis.document.getElementById('main')?.scrollBy(0, 600))
    await sleep(500)
    await shot('gamma-en-advanced-lower')
    await set({ uiLevel: 'basic', language: 'tr' })
    await open('network')
    await top()
    await shot('network-tr-small', 980, 640)
    await open('audio')
    await shot('soundboard-tr-small', 980, 640)
    await set({ language: 'en', theme: 'light-blue' })
    await shot('soundboard-en-lightblue')
    await set({ theme: 'warm-stone' })
  }

  // step 6c: Library › a game with the new header and crumbs; Settings helper row + fold, Zapret folder row
  if (step === '6c') {
    const scrollTo = async (sel) => win.evaluate((s) => globalThis.document.querySelector(s)?.scrollIntoView({ block: 'start' }), sel)
    await set({ uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'en', theme: 'warm-stone', liveBar: 'full' })
    await open('settings')
    await win.locator('.subnav-item[data-view="general"]').click()
    await sleep(800)
    await scrollTo('[data-search-id="settings.helper"]')
    await shot('settings-en-basic-helper')
    console.log('helper folds at Basic:', await win.locator('.lyt-fold').count())
    await set({ uiLevel: 'advanced', uiDebug: true })
    await scrollTo('[data-search-id="settings.helper"]')
    if ((await win.locator('.lyt-fold').first().getAttribute('open')) === null) await win.locator('.lyt-fold > summary').first().click()
    await sleep(600)
    await shot('settings-en-debug-helper-fold')
    console.log('helper fold rows at Debug:', await win.locator('.lyt-fold .ds-setting-row').count())
    await win.locator('.subnav-item[data-view="advanced"]').click()
    await sleep(800)
    await scrollTo('[data-search-id="settings.zapret"]')
    await shot('settings-en-zapret-row')
    await set({ uiDebug: false })
    await open('library')
    await win.locator('.lib-card').first().click()
    await win.locator('.lyt-crumbs button').first().waitFor({ timeout: 15000 })
    await win.evaluate(() => globalThis.document.getElementById('main')?.scrollTo(0, 0))
    await sleep(800)
    await shot('librarydetail-en')
    await win.locator('.lyt-crumbs button').first().click()
    await sleep(800)
    console.log('back to the library list:', await win.locator('.lib-grid').count() > 0)
    await set({ language: 'tr' })
    await win.locator('.lib-card').first().click()
    await sleep(1200)
    await shot('librarydetail-tr-small', 980, 640)
    await set({ language: 'en', uiLevel: 'basic' })
  }

  if (step === '0') {
  await set({ uiLevel: 'advanced', uiDebug: false, navLayout: 'grouped', language: 'en', theme: 'warm-stone' })
  for (const page of ['overlay', 'gamma', 'crosshair']) {
    await open(page)
    console.log(page, 'sliders:', await sliders())
    await toSlider()
    await shot(`${page}-en-warmstone`)
  }
  await set({ theme: 'light-blue' })
  await open('overlay')
  await toSlider()
  await shot('overlay-en-lightblue')
  await set({ theme: 'warm-stone', language: 'tr' })
  await open('gamma')
  await toSlider()
  await shot('gamma-tr-warmstone')
  await open('settings')
  await shot('settings-tr-warmstone-segmented')
  await open('crosshair')
  await toSlider()
  await shot('crosshair-tr-small', 980, 640)
  await set({ language: 'en' })
  }
} finally {
  await app.close().catch((e) => console.error('close failed:', e.message))
  await sleep(1500)
  if (pid !== undefined && isAlive(pid)) {
    console.log('app still running, stopping PID', pid)
    process.kill(pid)
  }
  fs.rmSync(dataDir, { recursive: true, force: true })
}
if (misfits.length > 0) {
  console.error('chip-fit check FAILED:\n' + misfits.join('\n'))
  process.exit(1)
}
console.log('chip-fit check passed' + (step === '1' ? '' : ' (not run in this step)'))
