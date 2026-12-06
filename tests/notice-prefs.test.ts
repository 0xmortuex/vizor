/**
 * notifprefs: one on/off switch per kind of Windows notification, gated in the toast keeper; turned-off
 * notifications still go to the notification centre; every kind has a setting; old data.json files
 * (without `notices`) show everything.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { NOTICE_ABOUT, type NoticeAbout } from '../src/shared/notice-targets'
import { DEFAULT_NOTICE_PREFS, NOTICE_GROUPS, NOTICE_PREFS, noticeAllowed, noticeKindOn, noticeKindsOf, noticePrefsSchema, withNoticeKind, withNoticesAll } from '../src/shared/notice-prefs'
import { ToastKeeper, type ToastLike } from '../src/main/toast-keeper'
import { createNotifprefsHandlers, noticeExample, notifprefsIpcArgSchemas } from '../src/main/notice-example'
import { loadAppData } from '../src/main/data-migration'
import { applySettingsPatch, createDefaultData } from '../src/main/store'
import { appDataSchema, settingsPatchSchema } from '../src/shared/schemas'
import { en } from '../src/shared/i18n/en'
import { tr } from '../src/shared/i18n/tr'
import { legacyDefaultData } from './legacy-data'

const read = (...p: string[]): string => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8')

function keeperWith(allowed: (about: NoticeAbout) => boolean): { keeper: ToastKeeper; shown: string[] } {
  const shown: string[] = []
  const make = (title: string): ToastLike => ({
    on() {
      return this
    },
    show() {
      shown.push(title)
    }
  })
  return { keeper: new ToastKeeper({ make, failed: () => undefined, allowed }), shown }
}

describe('notification switches: gating', () => {
  it('shows everything with no prefs (a file from before the switches)', () => {
    for (const about of NOTICE_ABOUT) expect(noticeAllowed(undefined, about)).toBe(true)
    expect(DEFAULT_NOTICE_PREFS).toEqual({ all: true, off: [] })
  })

  it('a kind turned off is not shown; the others are', () => {
    const prefs = withNoticeKind(undefined, 'recap', false)
    expect(prefs).toEqual({ all: true, off: ['recap'] })
    const { keeper, shown } = keeperWith((about) => noticeAllowed(prefs, about))
    expect(keeper.show('recap', 'recap title', 'b', () => undefined)).toBe(false)
    expect(keeper.show('battery', 'battery title', 'b', () => undefined)).toBe(true)
    expect(shown).toEqual(['battery title'])
    expect(keeper.size).toBe(1)
  })

  it('the master switch off shows nothing, and each kind keeps its own switch for later', () => {
    const one = withNoticeKind(undefined, 'gate', false)
    const allOff = withNoticesAll(one, false)
    expect(allOff).toEqual({ all: false, off: ['gate'] })
    for (const about of NOTICE_ABOUT) expect(noticeAllowed(allOff, about)).toBe(false)
    expect(noticeKindOn(allOff, 'recap')).toBe(true)
    const back = withNoticesAll(allOff, true)
    expect(noticeAllowed(back, 'recap')).toBe(true)
    expect(noticeAllowed(back, 'gate')).toBe(false)
    expect(withNoticeKind(back, 'gate', true)).toEqual({ all: true, off: [] })
  })

  it('turning a kind off twice lists it once; an id from a newer Vizor is kept and changes nothing', () => {
    const p = withNoticeKind(withNoticeKind({ all: true, off: ['some-future-kind'] }, 'scene', false), 'scene', false)
    expect(p.off).toEqual(['some-future-kind', 'scene'])
    expect(noticePrefsSchema.parse(p)).toEqual(p)
    for (const about of NOTICE_ABOUT) expect(noticeAllowed(p, about)).toBe(about !== 'scene')
  })

  it('"Show an example" is shown even when its kind is off', () => {
    const { keeper, shown } = keeperWith(() => false)
    keeper.showExample('example', 'b', () => undefined)
    expect(shown).toEqual(['example'])
  })

  it('the example handler shows the kind in the current language, and refuses in safe mode', () => {
    const shown: string[] = []
    const h = createNotifprefsHandlers({ safeMode: false, show: (about, title) => shown.push(`${about}: ${title}`) })
    void h['notifprefs:example']('battery')
    expect(shown).toEqual([`battery: ${en.notifprefs['ex.battery.title']}`])
    const safe = createNotifprefsHandlers({ safeMode: true, show: () => shown.push('no') })
    expect(() => safe['notifprefs:example']('battery')).toThrow(en.notifprefs.safeMode)
    expect(shown).toHaveLength(1)
    expect(notifprefsIpcArgSchemas['notifprefs:example'].safeParse(['nope']).success).toBe(false)
    expect(notifprefsIpcArgSchemas['notifprefs:example'].safeParse(['gate']).success).toBe(true)
  })

  it('the app gates at the keeper and records every notification in the bell first', () => {
    const app = read('src', 'main', 'app.ts')
    expect(app).toContain('allowed: (about) => noticeAllowed(store.get().settings.notices, about)')
    // every toasts.show names its kind (a literal or the `about` the controller passed)
    const shows = app.split('\n').filter((l) => l.includes('toasts.show('))
    expect(shows.length).toBeGreaterThanOrEqual(4)
    for (const l of shows) expect(l, l.trim()).toMatch(/toasts\.show\((about|'[a-z-]+'), /)
    // the controller's notifications: recorded in the notification centre before the (gated) toast
    const notify = app.slice(app.indexOf('notify: (title, body, onClick, about) => {'))
    expect(notify.indexOf('recordNotice(')).toBeGreaterThan(-1)
    expect(notify.indexOf('recordNotice(')).toBeLessThan(notify.indexOf('toasts.show(about'))
  })

  it("each of the controller's notifications names the same kind it opens", () => {
    const lines = read('src', 'main', 'controller.ts').split('\n').filter((l) => l.includes('this.d.ui.notify('))
    expect(lines.length).toBeGreaterThan(10)
    for (const l of lines) {
      const kind = /, '([a-z-]+)'\)$/.exec(l)?.[1]
      expect(kind, l.trim()).toBeDefined()
      expect(NOTICE_ABOUT).toContain(kind)
      const opens = /this\.opens\('([a-z-]+)'/.exec(l)?.[1]
      if (opens) expect(opens, l.trim()).toBe(kind)
    }
  })
})

describe('notification switches: every kind has a setting', () => {
  it('NOTICE_PREFS has exactly the kinds of notice-targets (a new kind without a setting fails here)', () => {
    expect(Object.keys(NOTICE_PREFS).sort()).toEqual([...NOTICE_ABOUT].sort())
    // each kind is in exactly one group, and every group has a kind
    expect(NOTICE_GROUPS.flatMap((g) => noticeKindsOf(g)).sort()).toEqual([...NOTICE_ABOUT].sort())
    for (const g of NOTICE_GROUPS) expect(noticeKindsOf(g).length, g).toBeGreaterThan(0)
  })

  it('every kind has a title, a plain line and an example in both languages; safety kinds say what is lost', () => {
    const card = read('src', 'renderer', 'src', 'pages', 'NotificationsCard.tsx')
    for (const lang of [en, tr]) {
      const c = lang.notifprefs as Record<string, unknown>
      for (const about of NOTICE_ABOUT) {
        for (const k of ['title', 'desc']) expect(c[`kind.${about}.${k}`], `kind.${about}.${k}`).toBeTruthy()
        for (const k of ['title', 'body']) expect(c[`ex.${about}.${k}`], `ex.${about}.${k}`).toBeTruthy()
        expect(Boolean(c[`kind.${about}.lost`]), `kind.${about}.lost`).toBe(NOTICE_PREFS[about].safety)
      }
      for (const g of NOTICE_GROUPS) expect(c[`group.${g}`]).toBeTruthy()
    }
    for (const about of NOTICE_ABOUT) {
      if (NOTICE_PREFS[about].safety) expect(card, about).toContain(`'notifprefs.kind.${about}.lost'`)
      expect(noticeExample(about).title.length).toBeGreaterThan(0)
    }
    // the ones the task names as safety-relevant
    expect(NOTICE_PREFS.gate.safety).toBe(true)
    expect(NOTICE_PREFS['bypass-failed'].safety).toBe(true)
  })
})

describe('notification switches: stored in data.json settings', () => {
  const dirs: string[] = []
  afterEach(() => {
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
  })
  const tmp = (): string => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-notifprefs-'))
    dirs.push(d)
    return d
  }

  it('a current file without `notices` loads unchanged and shows every kind', () => {
    const file = path.join(tmp(), 'data.json')
    fs.writeFileSync(file, JSON.stringify(legacyDefaultData(), null, 2))
    const r = loadAppData(file)
    expect(r?.migratedFrom).toBeNull()
    expect(r?.data.settings.notices).toBeUndefined()
    for (const about of NOTICE_ABOUT) expect(noticeAllowed(r?.data.settings.notices, about)).toBe(true)
  })

  it('a version 1 file migrates with every kind on', () => {
    const d = legacyDefaultData()
    const settings: Record<string, unknown> = { ...d.settings }
    delete settings['crosshair']
    const file = path.join(tmp(), 'data.json')
    fs.writeFileSync(file, JSON.stringify({ version: 1, settings, bypassProfiles: d.bypassProfiles, games: d.games }))
    const r = loadAppData(file)
    expect(r?.migratedFrom).toBe(1)
    for (const about of NOTICE_ABOUT) expect(noticeAllowed(r?.data.settings.notices, about)).toBe(true)
  })

  it('a new install has every kind on; a patch from Settings is validated and saved', () => {
    const data = createDefaultData('C:\\zapret')
    for (const about of NOTICE_ABOUT) expect(noticeAllowed(data.settings.notices, about)).toBe(true)
    const patch = settingsPatchSchema.strict().parse({ notices: withNoticeKind(undefined, 'drivers', false) })
    const next = applySettingsPatch(data, patch)
    expect(appDataSchema.parse(next).settings.notices).toEqual({ all: true, off: ['drivers'] })
    expect(noticeAllowed(next.settings.notices, 'drivers')).toBe(false)
    expect(settingsPatchSchema.safeParse({ notices: { all: true } }).success).toBe(false)
    expect(settingsPatchSchema.safeParse({ notices: { all: true, off: ['Not An Id'] } }).success).toBe(false)
  })
})
