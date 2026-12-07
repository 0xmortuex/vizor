/**
 * dnd: "Quiet while I play". While a game runs, toasts are held (not shown) except the safety kinds; the
 * last game closing gives one summary; the switch is off by default and old data.json files load.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { NOTICE_ABOUT, type NoticeAbout } from '../src/shared/notice-targets'
import { NOTICE_PREFS } from '../src/shared/notice-prefs'
import { QUIET_PLAY_EXEMPT } from '../src/shared/quiet-play'
import { QuietPlay } from '../src/main/quiet-play'
import { ToastKeeper, type ToastLike } from '../src/main/toast-keeper'
import { createDefaultData } from '../src/main/store'
import { appDataSchema, settingsPatchSchema } from '../src/shared/schemas'
import { en } from '../src/shared/i18n/en'
import { tr } from '../src/shared/i18n/tr'
import { translate } from '../src/shared/i18n'

function setup(opts: { enabled?: boolean; allowed?: (about: NoticeAbout) => boolean } = {}) {
  const state = { enabled: opts.enabled ?? true, playing: false }
  const summaries: number[] = []
  const quiet = new QuietPlay({ enabled: () => state.enabled, playing: () => state.playing, summary: (n) => summaries.push(n) })
  const shown: string[] = []
  const make = (title: string): ToastLike => ({
    on() {
      return this
    },
    show() {
      shown.push(title)
    }
  })
  const keeper = new ToastKeeper({ make, failed: () => undefined, allowed: opts.allowed ?? (() => true), hold: (about) => quiet.hold(about) })
  const show = (about: NoticeAbout): boolean => keeper.show(about, about, 'body', () => undefined)
  return { state, quiet, keeper, shown, summaries, show }
}

describe('quiet while playing: holding and release', () => {
  it('shows everything while no game runs', () => {
    const s = setup()
    expect(s.show('profile')).toBe(true)
    expect(s.show('recap')).toBe(true)
    expect(s.shown).toEqual(['profile', 'recap'])
    expect(s.quiet.heldCount).toBe(0)
  })

  it('holds non-safety toasts while a game runs and shows them again after it', () => {
    const s = setup()
    s.state.playing = true
    s.quiet.check()
    expect(s.show('profile')).toBe(false)
    expect(s.show('boost-ready')).toBe(false)
    expect(s.show('battery')).toBe(false)
    expect(s.shown).toEqual([])
    expect(s.quiet.heldCount).toBe(3)
    s.state.playing = false
    s.quiet.check()
    expect(s.show('recap')).toBe(true)
    expect(s.shown).toEqual(['recap'])
  })

  it('holds nothing when the switch is off', () => {
    const s = setup({ enabled: false })
    s.state.playing = true
    s.quiet.check()
    expect(s.show('profile')).toBe(true)
    s.state.playing = false
    s.quiet.check()
    expect(s.summaries).toEqual([])
  })

  it('does not count a kind that is turned off (it would not have been shown anyway)', () => {
    const s = setup({ allowed: (about) => about !== 'profile' })
    s.state.playing = true
    s.quiet.check()
    expect(s.show('profile')).toBe(false)
    expect(s.show('scene')).toBe(false)
    expect(s.quiet.heldCount).toBe(1)
  })
})

describe('quiet while playing: safety exceptions', () => {
  it('the explicit list is exactly the safety kinds of the notification settings', () => {
    const safety = NOTICE_ABOUT.filter((about) => NOTICE_PREFS[about].safety).sort()
    expect([...QUIET_PLAY_EXEMPT].sort()).toEqual(safety)
    expect([...QUIET_PLAY_EXEMPT].sort()).toEqual(['bypass-failed', 'bypass-stopped', 'gate'])
  })

  it.each(QUIET_PLAY_EXEMPT)('%s is shown while a game runs and is not counted', (about) => {
    const s = setup()
    s.state.playing = true
    s.quiet.check()
    expect(s.show(about)).toBe(true)
    expect(s.shown).toEqual([about])
    expect(s.quiet.heldCount).toBe(0)
  })

  it('every other kind is held while a game runs', () => {
    for (const about of NOTICE_ABOUT.filter((a) => !QUIET_PLAY_EXEMPT.includes(a))) {
      const s = setup()
      s.state.playing = true
      expect(s.show(about), about).toBe(false)
    }
  })
})

describe('quiet while playing: the summary', () => {
  it('one summary with the count when the last game closes, then the count starts again', () => {
    const s = setup()
    s.state.playing = true
    s.quiet.check()
    s.show('profile')
    s.show('scene')
    s.show('gate') // shown, not counted
    s.show('weak-game')
    s.quiet.check() // still playing (a second game, or any status change): no summary
    expect(s.summaries).toEqual([])
    s.state.playing = false
    s.quiet.check()
    expect(s.summaries).toEqual([3])
    s.quiet.check()
    expect(s.summaries).toEqual([3])
    expect(s.quiet.heldCount).toBe(0)
    s.state.playing = true
    s.quiet.check()
    s.show('profile')
    s.state.playing = false
    s.quiet.check()
    expect(s.summaries).toEqual([3, 1])
  })

  it('no summary when nothing was held', () => {
    const s = setup()
    s.state.playing = true
    s.quiet.check()
    s.show('gate')
    s.state.playing = false
    s.quiet.check()
    expect(s.summaries).toEqual([])
  })

  it('sees the end of the game even when no status change came while it ran', () => {
    const s = setup()
    s.state.playing = true
    s.show('profile') // no check() before
    s.state.playing = false
    s.quiet.check()
    expect(s.summaries).toEqual([1])
  })

  it('still summarises what was held when the switch was turned off during the game', () => {
    const s = setup()
    s.state.playing = true
    s.quiet.check()
    s.show('profile')
    s.state.enabled = false
    expect(s.show('scene')).toBe(true)
    s.state.playing = false
    s.quiet.check()
    expect(s.summaries).toEqual([1])
  })

  it('the summary toast follows the master switch', () => {
    const s = setup()
    expect(s.keeper.showSummary(false, 'sum', 'b', () => undefined)).toBe(false)
    expect(s.keeper.showSummary(true, 'sum', 'b', () => undefined)).toBe(true)
    expect(s.shown).toEqual(['sum'])
  })

  it('a restart (or crash) leaves nothing pending: the count is in memory only and the bell already has everything', () => {
    const s = setup()
    s.state.playing = true
    s.show('profile')
    const fresh = new QuietPlay({ enabled: () => true, playing: () => false, summary: () => expect.unreachable() })
    fresh.check()
    expect(fresh.heldCount).toBe(0)
  })

  it('the summary text in both languages', () => {
    for (const lang of ['en', 'tr'] as const) {
      expect(translate(lang, 'dnd.summary.title', { count: 3 })).toContain('3')
      expect(translate(lang, 'dnd.summary.title', { count: 1 })).toContain('1')
    }
    expect(Object.keys(en.dnd).sort()).toEqual(Object.keys(tr.dnd).sort())
  })
})

describe('quiet while playing: the setting', () => {
  it('is off by default and absent in a new data file', () => {
    expect(createDefaultData('C:\\zapret').settings.quietPlay).toBeUndefined()
  })

  it('is accepted in a settings patch and in data.json', () => {
    expect(settingsPatchSchema.safeParse({ quietPlay: true }).success).toBe(true)
    expect(settingsPatchSchema.safeParse({ quietPlay: 'yes' }).success).toBe(false)
    const data = createDefaultData('C:\\zapret')
    expect(appDataSchema.safeParse({ ...data, settings: { ...data.settings, quietPlay: true } }).success).toBe(true)
  })

  it('the app wires the keeper to the quiet hold and checks on every status change', () => {
    const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'app.ts'), 'utf8')
    expect(app).toContain('hold: (about) => quietPlay.hold(about)')
    expect(app).toContain('quietPlay.check()')
    expect(app).toContain("send(mainWindow, 'notifications:open', null)")
  })
})
