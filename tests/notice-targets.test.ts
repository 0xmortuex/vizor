/**
 * uxfix: a click on any Vizor notification opens the page (and game, and element) it is about.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { NOTICE_ABOUT, noticeTarget } from '../src/shared/notice-targets'
import { PAGE_IDS } from '../src/shared/nav'
import { ToastKeeper, type ToastLike } from '../src/main/toast-keeper'

describe('notification click targets', () => {
  it('maps each notification to its page, game and element', () => {
    expect(noticeTarget('boost-ready', 'roblox')).toEqual({ page: 'boost', gameId: 'roblox', anchor: 'boost.game' })
    expect(noticeTarget('weak-game', 'g')).toEqual({ page: 'games', gameId: 'g' })
    expect(noticeTarget('bypass-failed', 'g')).toEqual({ page: 'bypass', anchor: 'p.perf.bypass.bypass.page.profiles' })
    expect(noticeTarget('refresh-failed', 'g')).toEqual({ page: 'games', gameId: 'g' })
    expect(noticeTarget('crosshair-failed')).toEqual({ page: 'crosshair', anchor: 'p.display.crosshair.crosshair.stateTitle' })
    expect(noticeTarget('scene', 'g')).toEqual({ page: 'games', gameId: 'g' })
    expect(noticeTarget('profile', 'g')).toEqual({ page: 'games', gameId: 'g', anchor: 'games.profile' })
    expect(noticeTarget('gate', 'g')).toEqual({ page: 'games', gameId: 'g' })
    expect(noticeTarget('drivers')).toEqual({ page: 'doctor' })
    expect(noticeTarget('bypass-stopped', 'g')).toEqual({ page: 'games', gameId: 'g' })
    expect(noticeTarget('risky-skipped', 'g')).toEqual({ page: 'games', gameId: 'g' })
    expect(noticeTarget('recap')).toEqual({ page: 'dashboard', anchor: 'recap.card' })
    expect(noticeTarget('battery')).toEqual({ page: 'battery' })
    expect(noticeTarget('auto-backup')).toEqual({ page: 'settings', anchor: 'settings.autobackup' }) // autobackup
    expect(noticeTarget('kill-clip')).toEqual({ page: 'settings', anchor: 'cs2clips.card' }) // cs2clips
    expect(noticeTarget('drift')).toEqual({ page: 'doctor', anchor: 'drift.card' }) // drift
    expect(noticeTarget('weekly')).toEqual({ page: 'dashboard', anchor: 'recap.week' }) // weekly
    expect(noticeTarget('shader-driver')).toEqual({ page: 'tools', anchor: 'p.devices.toolscleaner.tools.clean.junkTitle' }) // shaderdriver
    expect(noticeTarget('crash')).toEqual({ page: 'sessions' }) // crash
  })

  it('every target is a real page and every anchor is set on a page', () => {
    const root = path.join(__dirname, '..', 'src', 'renderer', 'src')
    const files = [...fs.readdirSync(path.join(root, 'pages'), { recursive: true }).map((f) => path.join(root, 'pages', String(f))), path.join(root, 'components', 'ds.tsx')]
    const text = files.filter((f) => /\.tsx$/.test(f)).map((f) => fs.readFileSync(f, 'utf8')).join('\n')
    for (const about of NOTICE_ABOUT) {
      const to = noticeTarget(about, 'g')
      expect(PAGE_IDS).toContain(to.page)
      if (!to.anchor) continue
      expect(text.includes(`searchId="${to.anchor}"`) || text.includes(`data-search-id="${to.anchor}"`) || text.includes(`'${to.anchor}'`), `${about}: ${to.anchor}`).toBe(true)
    }
  })

  it('every notification in the main process names what its click opens', () => {
    const src = (f: string): string => fs.readFileSync(path.join(__dirname, '..', 'src', 'main', f), 'utf8')
    // the controller's notifications all pass a click
    for (const line of src('controller.ts').split('\n').filter((l) => l.includes('this.d.ui.notify('))) {
      expect(line, line.trim()).toMatch(/this\.opens\(|onClick, /) // notifprefs: the kind follows the click
    }
    // the app shows notifications only through the keeper (which keeps them so the click is not lost)
    expect(src('app.ts')).not.toMatch(/new Notification\(\{[^)]*\}\)\.show\(\)/)
    expect(src('app.ts').match(/new Notification\(/g)).toHaveLength(1)
  })
})

describe('ToastKeeper', () => {
  function fake(): ToastLike & { fire(e: 'click' | 'failed', err?: string): void; shown: boolean } {
    const handlers: Record<string, ((ev: never, err: string) => void)[]> = {}
    return {
      shown: false,
      on(e: string, l: (ev: never, err: string) => void) {
        ;(handlers[e] ??= []).push(l)
        return this
      },
      show() {
        this.shown = true
      },
      fire(e, err) {
        for (const l of handlers[e] ?? []) l({} as never, err ?? '')
      }
    }
  }

  it('holds a shown notification until it is clicked, then runs the click', () => {
    const made: ReturnType<typeof fake>[] = []
    const keeper = new ToastKeeper({ make: () => { const n = fake(); made.push(n); return n }, failed: () => undefined, allowed: () => true })
    let clicked = 0
    keeper.show('recap', 't', 'b', () => clicked++)
    expect(made[0]?.shown).toBe(true)
    expect(keeper.size).toBe(1)
    made[0]?.fire('click')
    expect(clicked).toBe(1)
    expect(keeper.size).toBe(0)
  })

  it('reports a failed notification and lets it go; keeps only the newest ones', () => {
    const made: ReturnType<typeof fake>[] = []
    const failed: string[] = []
    const keeper = new ToastKeeper({ make: () => { const n = fake(); made.push(n); return n }, failed: (title, e) => failed.push(`${title}: ${e}`), allowed: () => true, limit: 2 })
    keeper.show('recap', 'a', 'b', () => undefined)
    made[0]?.fire('failed', 'no toast service')
    expect(failed).toEqual(['a: no toast service'])
    expect(keeper.size).toBe(0)
    for (const x of ['1', '2', '3']) keeper.show('recap', x, 'b', () => undefined)
    expect(keeper.size).toBe(2)
  })
})
