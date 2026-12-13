/* global document -- used inside page.waitForFunction callbacks, which run in the app page */
// Small helpers the probe scripts share to move around the redesigned app (docs/DESIGN.md): the
// navigation model (src/shared/nav.ts), the detail levels and the Games page's game pages (planc step 3).
// Everything here clicks inside the page, the way a person would; nothing calls IPC directly.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * Switch the detail level with the switch in the sidebar footer (the section panel in the rail layout):
 * 'basic' | 'advanced', and the Debug switch, which only exists while Advanced is on.
 * @param {import('playwright-core').Page} page
 * @param {'basic' | 'advanced' | 'debug'} want 'debug' = Advanced with Debug on
 */
export async function setLevel(page, want) {
  const seg = page.getByRole('group', { name: 'Detail level' }).first()
  const target = want === 'basic' ? 'Basic' : 'Advanced'
  const btn = seg.getByRole('button', { name: target, exact: true })
  if ((await btn.getAttribute('aria-pressed')) !== 'true') {
    await btn.click()
    await page.waitForFunction((name) => [...document.querySelectorAll('.level-seg button')].some((b) => b.textContent === name && b.getAttribute('aria-pressed') === 'true'), target)
  }
  if (want === 'basic') return
  const debug = page.locator('.level-debug').getByRole('switch', { name: 'Debug details' })
  await debug.waitFor({ timeout: 10000 })
  const on = (await debug.getAttribute('aria-checked')) === 'true'
  if (on !== (want === 'debug')) {
    await debug.click()
    await page.waitForFunction((v) => document.querySelector('.level-debug [role="switch"]')?.getAttribute('aria-checked') === v, String(want === 'debug'))
  }
  await sleep(300)
}

/**
 * Open a page from the sidebar by its id (data-nav, see NAV_GROUPS in src/shared/nav.ts). A page the level
 * leaves out of the sidebar is not there: switch the level first (setLevel).
 * @param {import('playwright-core').Page} page
 * @param {string} id a page id, e.g. 'boost', 'library'
 */
export async function goPage(page, id) {
  const item = page.locator(`[data-nav="${id}"]`).first()
  if ((await item.count()) === 0) throw new Error(`the sidebar has no "${id}" item at this detail level (switch the level first)`)
  await item.click()
  await page.waitForFunction((pid) => document.querySelector(`[data-nav="${pid}"]`)?.getAttribute('aria-current') === 'page', id, { timeout: 10000 })
  await sleep(300)
}

/**
 * Games page: open one game's own page by the game's name (planc step 3: the list row's Open button; a game page
 * that is open already is left through its "Games" crumb first). Returns the page content, which holds its sections.
 * @param {import('playwright-core').Page} page
 * @param {string} name
 */
export async function openGameRow(page, name) {
  const back = page.locator('.lyt-crumbs button').first()
  if ((await back.count()) > 0) await back.click()
  const row = page.locator('section.game-row', { has: page.locator('.game-row-name strong', { hasText: name }) }).first()
  await row.waitFor({ timeout: 15000 })
  await row.locator('.game-row-open').click()
  await page.locator('.lyt-crumbs [aria-current="page"]', { hasText: name }).waitFor({ timeout: 15000 })
  return page.locator('main.content')
}

/**
 * Open a <details> by its summary text inside `scope` (a no-op when it is open already).
 * @param {import('playwright-core').Locator | import('playwright-core').Page} scope
 * @param {string | RegExp} summary
 */
export async function openDetails(scope, summary) {
  const s = scope.locator('summary', { hasText: summary }).first()
  await s.waitFor({ state: 'attached', timeout: 15000 })
  const d = s.locator('xpath=..')
  if ((await d.getAttribute('open')) === null) await s.click()
  return d
}
