/** "Before you uninstall Vizor": which changes are listed, and what is said to have gone back. */
import { describe, expect, it } from 'vitest'
import { i18nFor } from '../src/shared/i18n'
import type { PutBackItem, UndoBatchResult, UndoOutcome } from '../src/shared/restore'
import { leftovers, undoLeftovers, type LeftoverInput, type UndoOps } from '../src/shared/uninstall'

const t = i18nFor('en').t

const item = (p: Partial<PutBackItem>): PutBackItem => ({ entryId: 'a', what: 'A change', source: 'tweaks', verdict: 'will-restore', reason: 'why', state: null, ...p }) as PutBackItem

function input(p: Partial<LeftoverInput> = {}, items: PutBackItem[] = []): LeftoverInput {
  const eq = { eapo: { status: 'ready', problem: null }, includePresent: false, configProblem: null }
  return {
    preview: { items, willRestore: 0, cannot: 0, changedSince: 0 },
    footeq: { ...eq, file: { connected: false } } as unknown as LeftoverInput['footeq'],
    hpeq: { ...eq, file: { enabled: false } } as unknown as LeftoverInput['hpeq'],
    bypass: { registered: false, detail: null, profileId: null },
    nvidiaAdded: [],
    ...p
  }
}

const batch = (outcomes: Partial<UndoOutcome>[], entries: { id: string; status: string }[] = []): UndoBatchResult => ({ outcomes, restored: 0, skipped: 0, failed: 0, snapshot: { entries } }) as unknown as UndoBatchResult

function ops(p: Partial<UndoOps> = {}): UndoOps & { calls: string[] } {
  const calls: string[] = []
  const wrap = <T>(name: string, fn: () => Promise<T>) => (): Promise<T> => (calls.push(name), fn())
  return {
    calls,
    journal: wrap('journal', p.journal ?? (async () => batch([]))),
    footeq: wrap('footeq', p.footeq ?? (async () => undefined)),
    hpeq: wrap('hpeq', p.hpeq ?? (async () => undefined)),
    bypass: wrap('bypass', p.bypass ?? (async () => undefined))
  }
}

describe('what is still on', () => {
  it('nothing on: an empty list', () => {
    expect(leftovers(input(), t)).toEqual([])
  })

  it('lists journal changes with what they go back to, a restart and the admin helper', () => {
    const state = { before: 'Automatic', after: '1.1.1.1', now: '1.1.1.1' } as unknown as PutBackItem['state']
    const rows = leftovers(input({}, [item({ entryId: 'dns', source: 'dns', state }), item({ entryId: 'msi', source: 'msimode' }), item({ entryId: 'gone', verdict: 'already-back' })]), t)
    expect(rows).toEqual([
      { key: 'dns', undo: 'journal', what: 'A change', backTo: 'Automatic', reason: null, restart: false, helper: true },
      { key: 'msi', undo: 'journal', what: 'A change', backTo: null, reason: null, restart: true, helper: true }
    ])
  })

  it('a change that cannot be undone, was changed since or cannot be read stays, with its reason', () => {
    for (const verdict of ['cannot-undo', 'changed-since', 'unreadable'] as const) {
      expect(leftovers(input({}, [item({ verdict })]), t)).toMatchObject([{ undo: null, reason: 'why', backTo: null }])
    }
  })

  it('adds the Equalizer APO lines, the bypass task and NVIDIA resolutions', () => {
    const base = input()
    const rows = leftovers(
      input({
        footeq: { ...base.footeq, includePresent: true },
        hpeq: { ...base.hpeq, includePresent: true },
        bypass: { ...base.bypass, registered: true },
        nvidiaAdded: [{ width: 1720, height: 1080 }]
      }),
      t
    )
    expect(rows.map((r) => [r.key, r.undo])).toEqual([
      ['extra:footeq', 'footeq'],
      ['extra:hpeq', 'hpeq'],
      ['extra:bypass', 'bypass'],
      ['extra:nvidia:1720 x 1080', null]
    ])
    expect(rows[3]?.reason).toContain('NVIDIA Control Panel')
  })

  it('an Equalizer APO file that could not be read is said, not taken as off', () => {
    const footeq = { ...input().footeq, includePresent: null, configProblem: 'no access', file: { connected: true } } as unknown as LeftoverInput['footeq']
    expect(leftovers(input({ footeq }), t)).toMatchObject([{ key: 'extra:footeq', undo: null, reason: 'no access' }])
  })
})

describe('what went back', () => {
  const rows = leftovers(input({}, [item({ entryId: 'a' }), item({ entryId: 'b' }), item({ entryId: 'c' }), item({ entryId: 'd' })]), t)

  it('only a restored change counts; the others keep their reason, or say there was no result', async () => {
    const journal = async (): Promise<UndoBatchResult> =>
      batch(
        [
          { entryId: 'a', result: 'restored', reason: null },
          { entryId: 'b', result: 'failed', reason: 'access denied' } as Partial<UndoOutcome>,
          { entryId: 'c', result: 'not-active', reason: 'not active' } as Partial<UndoOutcome>
        ],
        [{ id: 'c', status: 'restored' }]
      )
    expect(await undoLeftovers(rows, ops({ journal }), t)).toEqual({ b: 'access denied', d: t('uninstall.noAnswer') })
  })

  it('one failure does not stop the rest, and only what is listed is undone', async () => {
    const on = [...rows, ...leftovers(input({ footeq: { ...input().footeq, includePresent: true }, bypass: { registered: true, detail: null, profileId: 'x' }, nvidiaAdded: [{ width: 1720, height: 1080 }] }), t)]
    const o = ops({
      journal: () => Promise.reject(new Error('journal broke')),
      footeq: () => Promise.reject(new Error('file in use'))
    })
    const failed = await undoLeftovers(on, o, t)
    expect(o.calls).toEqual(['journal', 'footeq', 'bypass'])
    expect(failed).toEqual({ a: 'journal broke', b: 'journal broke', c: 'journal broke', d: 'journal broke', 'extra:footeq': 'file in use' })
  })
})
