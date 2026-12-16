/**
 * notifprefs: which kinds of Windows notification Vizor shows. One switch per kind (`NoticeAbout`, the
 * list in ./notice-targets.ts) plus a master switch, kept in data.json settings as `notices`.
 *
 * - Absent `notices` (every file written before this existed, and a new install): everything is on.
 *   No data version bump is needed: the field is optional, like `uiFont` or `uiLevel`.
 * - Only the Windows toast is gated (src/main/toast-keeper.ts, the single place toasts are shown). A
 *   notification that is turned off still goes to the in-app notification centre (the bell).
 * - `off` lists the kinds turned off, by id. An id this version does not know (written by a newer Vizor)
 *   is kept as it is and has no effect here.
 * - `NOTICE_PREFS` is a Record over every kind, so adding a kind without a setting is a type error;
 *   tests/notice-prefs.test.ts checks it at run time as well.
 */
import { z } from 'zod'
import type { NoticeAbout } from './notice-targets'

export const NOTICE_GROUPS = ['games', 'display', 'network', 'anticheat', 'devices'] as const
export type NoticeGroup = (typeof NOTICE_GROUPS)[number]

export interface NoticePref {
  group: NoticeGroup
  /**
   * Turning it off loses something that matters for safety (what Vizor did or did not do around an
   * anti-cheat or the bypass). It can still be turned off; the card says what is lost.
   */
  safety: boolean
}

export const NOTICE_PREFS: Readonly<Record<NoticeAbout, NoticePref>> = {
  'boost-ready': { group: 'games', safety: false },
  profile: { group: 'games', safety: false },
  scene: { group: 'games', safety: false },
  'weak-game': { group: 'games', safety: false },
  recap: { group: 'games', safety: false },
  'refresh-failed': { group: 'display', safety: false },
  'crosshair-failed': { group: 'display', safety: false },
  'bypass-failed': { group: 'network', safety: true },
  'bypass-stopped': { group: 'network', safety: true },
  gate: { group: 'anticheat', safety: true },
  'risky-skipped': { group: 'anticheat', safety: false },
  drivers: { group: 'anticheat', safety: false },
  battery: { group: 'devices', safety: false },
  'auto-backup': { group: 'devices', safety: false }, // autobackup
  'kill-clip': { group: 'games', safety: false }, // cs2clips
  drift: { group: 'devices', safety: false }, // drift
  'bypass-auto': { group: 'network', safety: false }, // dashwarn
  weekly: { group: 'games', safety: false }, // weekly
  'shader-driver': { group: 'devices', safety: false }, // shaderdriver
  crash: { group: 'games', safety: false }, // crash
  'shader-warmup': { group: 'games', safety: false }, // warmup
  'start-fail': { group: 'games', safety: false }, // startfail
}

export const noticePrefsSchema = z
  .object({
    /** The master switch: off shows no Windows notification at all. */
    all: z.boolean(),
    /** The kinds turned off (ids of NoticeAbout). */
    off: z.array(z.string().regex(/^[a-z][a-z-]{0,39}$/)).max(64)
  })
  .strict()
export type NoticePrefs = z.infer<typeof noticePrefsSchema>

export const DEFAULT_NOTICE_PREFS: NoticePrefs = { all: true, off: [] }

/** The kinds of one group, in the order of NOTICE_PREFS. */
export function noticeKindsOf(group: NoticeGroup): NoticeAbout[] {
  return (Object.keys(NOTICE_PREFS) as NoticeAbout[]).filter((about) => NOTICE_PREFS[about].group === group)
}

/** Whether this kind of notification is shown in Windows. Absent prefs: yes. */
export function noticeAllowed(prefs: NoticePrefs | undefined, about: NoticeAbout): boolean {
  const p = prefs ?? DEFAULT_NOTICE_PREFS
  return p.all && !p.off.includes(about)
}

/** Whether the kind's own switch is on (the master switch aside). */
export function noticeKindOn(prefs: NoticePrefs | undefined, about: NoticeAbout): boolean {
  return !(prefs ?? DEFAULT_NOTICE_PREFS).off.includes(about)
}

/** The prefs with one kind turned on or off. */
export function withNoticeKind(prefs: NoticePrefs | undefined, about: NoticeAbout, on: boolean): NoticePrefs {
  const p = prefs ?? DEFAULT_NOTICE_PREFS
  const off = p.off.filter((id) => id !== about)
  return { all: p.all, off: on ? off : [...off, about] }
}

/** The prefs with the master switch set; each kind keeps its own switch. */
export function withNoticesAll(prefs: NoticePrefs | undefined, all: boolean): NoticePrefs {
  const p = prefs ?? DEFAULT_NOTICE_PREFS
  return { all, off: [...p.off] }
}
