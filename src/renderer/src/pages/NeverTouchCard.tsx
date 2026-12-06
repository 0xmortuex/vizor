/**
 * The Never touch list (src/shared/never-touch.ts): programs Optimize my PC never suggests turning off at
 * sign-in and the game boost never closes or pauses.
 *
 * - `NeverTouchCard`: Settings, Advanced. The list with Remove, the programs Vizor always leaves alone
 *   (read-only), and in Debug how matching works.
 * - `NeverTouchLink`: the Optimize card's "Apps Vizor leaves alone (N)" (Basic); opens the same list in a
 *   dialog.
 * - `BoostAppRow`: a program in a game's boost suggestions (Library) with "Never close this".
 * - `useNeverTouch`: add / remove, saved in data.json settings through settings:update.
 */
import { useState, type ReactNode } from 'react'
import { EyeOff, ShieldOff, Trash2 } from 'lucide-react'
import {
  ALWAYS_LEFT_ALONE_EXES,
  ANTI_CHEAT_PREFIXES,
  SHARED_LAUNCHER_EXES,
  addNeverTouch,
  entryForProgram,
  matchProgram,
  neverTouchOf,
  removeNeverTouch,
  type NeverTouchEntry
} from '../../../shared/never-touch'
import { invoke } from '../api'
import { useI18n } from '../i18n'
import { Level } from '../levels'
import { useApp } from '../state'
import { Badge, Button, Card, CheckRow, Modal } from '../components/ui'
import './never-touch.css'

export interface NeverTouchApi {
  list: readonly NeverTouchEntry[]
  /** Adds the entry; resolves true when it was saved (a failure is shown as an error toast). */
  add: (entry: NeverTouchEntry) => Promise<boolean>
  remove: (index: number) => Promise<boolean>
}

export function useNeverTouch(): NeverTouchApi {
  const { t } = useI18n()
  const { data, run, setData } = useApp()
  const list = neverTouchOf(data.settings)
  const save = async (label: string, next: () => NeverTouchEntry[], okText: string): Promise<boolean> => {
    const saved = await run(label, () => invoke('settings:update', { neverTouch: next() }), okText)
    if (saved) setData(saved)
    return saved !== undefined
  }
  return {
    list,
    add: (entry) => save(t('nevertouch.adding'), () => addNeverTouch(list, entry, t), t('nevertouch.addedToast', { name: entry.name })),
    remove: (index) => save(t('nevertouch.removing'), () => removeNeverTouch(list, index, t), t('nevertouch.removed', { name: list[index]?.name ?? '' }))
  }
}

function EntryList({ api }: { api: NeverTouchApi }): ReactNode {
  const { t, fmt } = useI18n()
  if (api.list.length === 0) return <p className="small muted">{t('nevertouch.empty')}</p>
  return (
    <ul className="nevertouch-list">
      {api.list.map((e, i) => (
        <li key={`${e.startupId ?? ''}|${e.exe ?? ''}`} className="nevertouch-row">
          <div className="nevertouch-text">
            <span className="nevertouch-name">{e.name}</span>
            <span className="small muted">
              {e.startupId !== null ? t('nevertouch.kind.startup') : t('nevertouch.kind.program')}
              {e.exe !== null && e.exe !== e.name ? ` · ${e.exe}` : ''}
              {' · '}
              {t('nevertouch.added', { when: fmt.date(new Date(e.added)) })}
            </span>
            <Level min="debug">
              <span className="small mono muted">{t('nevertouch.debug.entry', { exe: e.exe ?? '-', id: e.startupId ?? '-' })}</span>
            </Level>
          </div>
          <Button size="small" variant="ghost" icon={Trash2} aria-label={t('nevertouch.removeAria', { name: e.name })} onClick={() => void api.remove(i)}>
            {t('nevertouch.remove')}
          </Button>
        </li>
      ))}
    </ul>
  )
}

function AlwaysLeftAlone(): ReactNode {
  const { t } = useI18n()
  return (
    <section className="nevertouch-always" aria-label={t('nevertouch.always.title')}>
      <h3 className="nevertouch-h">{t('nevertouch.always.title')}</h3>
      <p className="small muted">{t('nevertouch.always.intro')}</p>
      <ul className="nevertouch-chips" aria-label={t('nevertouch.always.title')}>
        {ALWAYS_LEFT_ALONE_EXES.map((n) => (
          <li key={n} className="nevertouch-chip mono small">
            {n}
          </li>
        ))}
      </ul>
      <p className="small muted">{t('nevertouch.always.antiCheat', { list: ANTI_CHEAT_PREFIXES.join(', ') })}</p>
    </section>
  )
}

function HowMatching(): ReactNode {
  const { t } = useI18n()
  return (
    <section className="nevertouch-debug" aria-label={t('nevertouch.debug.title')}>
      <h3 className="nevertouch-h">{t('nevertouch.debug.title')}</h3>
      <ul className="small muted">
        <li>{t('nevertouch.debug.exe')}</li>
        <li>{t('nevertouch.debug.startup')}</li>
        <li>{t('nevertouch.debug.shared', { list: [...SHARED_LAUNCHER_EXES].map((n) => `${n}.exe`).join(', ') })}</li>
      </ul>
    </section>
  )
}

function NeverTouchBody(): ReactNode {
  const { t } = useI18n()
  const api = useNeverTouch()
  return (
    <div className="stack">
      <p className="small muted">{t('nevertouch.intro')}</p>
      <EntryList api={api} />
      <AlwaysLeftAlone />
      <Level min="debug">
        <HowMatching />
      </Level>
    </div>
  )
}

export function NeverTouchCard(): ReactNode {
  const { t } = useI18n()
  return (
    <Card min="advanced" searchId="settings.neverTouch" title={t('nevertouch.title')} icon={ShieldOff}>
      <NeverTouchBody />
    </Card>
  )
}

/** "Apps Vizor leaves alone (N)": opens the list in a dialog, at any detail level. */
export function NeverTouchLink(): ReactNode {
  const { t } = useI18n()
  const { data } = useApp()
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button size="small" variant="ghost" icon={ShieldOff} onClick={() => setOpen(true)}>
        {t('nevertouch.link', { count: neverTouchOf(data.settings).length })}
      </Button>
      {open && (
        <Modal title={t('nevertouch.title')} onClose={() => setOpen(false)} footer={<Button onClick={() => setOpen(false)}>{t('nevertouch.close')}</Button>}>
          <NeverTouchBody />
        </Modal>
      )}
    </>
  )
}

/**
 * One program in a game's boost suggestions (Library): the tick, plus "Never close this" / "Never pause
 * this". A program on the list cannot be ticked; the boost leaves it alone anyway.
 */
export function BoostAppRow({ exe, kind, desc, checked, onChange }: { exe: string; kind: 'close' | 'suspend'; desc: ReactNode; checked: boolean; onChange: (v: boolean) => void }): ReactNode {
  const { t } = useI18n()
  const api = useNeverTouch()
  const listed = matchProgram(api.list, exe) !== null
  const add = async (): Promise<void> => {
    if (await api.add(entryForProgram(exe, new Date().toISOString()))) onChange(false)
  }
  return (
    <div className="nevertouch-app">
      <CheckRow label={exe} mono desc={desc} checked={checked && !listed} disabled={listed} onChange={onChange} />
      <div className="nevertouch-action">
        {listed ? (
          <Badge>{t('nevertouch.onList')}</Badge>
        ) : (
          <Button
            size="small"
            variant="ghost"
            icon={EyeOff}
            aria-label={kind === 'close' ? t('nevertouch.neverCloseAria', { name: exe }) : t('nevertouch.neverPauseAria', { name: exe })}
            onClick={() => void add()}
          >
            {kind === 'close' ? t('nevertouch.neverClose') : t('nevertouch.neverPause')}
          </Button>
        )}
      </div>
    </div>
  )
}
