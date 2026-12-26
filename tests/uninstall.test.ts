/** "Before you uninstall Vizor": which changes are listed, what is said to have gone back, and when the uninstaller asks. */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { i18nFor } from '../src/shared/i18n'
import type { PutBackItem, UndoBatchResult, UndoOutcome } from '../src/shared/restore'
import { leftovers, undoLeftovers, wentBack, type Leftover, type LeftoverInput, type UndoOps } from '../src/shared/uninstall'

const t = i18nFor('en').t

const item = (p: Partial<PutBackItem>): PutBackItem => ({ entryId: 'a', what: 'A change', source: 'tweaks', verdict: 'will-restore', reason: 'why', state: null, ...p }) as PutBackItem

function input(p: Partial<LeftoverInput> = {}, items: PutBackItem[] = []): LeftoverInput {
  const eq = { eapo: { status: 'ready', problem: null }, includePresent: false, configProblem: null }
  return {
    preview: { items, willRestore: 0, cannot: 0, changedSince: 0 },
    footeq: { ...eq, file: { connected: false } } as unknown as LeftoverInput['footeq'],
    hpeq: { ...eq, file: { enabled: false } } as unknown as LeftoverInput['hpeq'],
    bypass: { registered: false, detail: null, profileId: null },
    cs2clips: { installed: null, cfg: 'absent', cfgPath: null, loadError: null, findError: null },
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
    bypass: wrap('bypass', p.bypass ?? (async () => undefined)),
    cs2clips: wrap('cs2clips', p.cs2clips ?? (async () => undefined))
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

  it("adds Vizor's file in CS2's folder; a changed, unread or unrecorded one stays, with its reason", () => {
    const cs2 = (p: Partial<LeftoverInput['cs2clips']>): unknown => leftovers(input({ cs2clips: { ...input().cs2clips, ...p } }), t)
    const file = 'D:\\cs2\\cfg\\gamestate_integration_vizor.cfg'
    expect(cs2({ installed: { path: file, file: 'present' } })).toMatchObject([{ key: 'extra:cs2clips', undo: 'cs2clips', reason: null }])
    expect(cs2({ installed: { path: file, file: 'changed' } })).toMatchObject([{ undo: null, reason: expect.stringContaining(file) }])
    expect(cs2({ installed: { path: file, file: null } })).toMatchObject([{ undo: null, reason: t('uninstall.unread') }])
    expect(cs2({ installed: { path: file, file: 'absent' } })).toEqual([])
    // the record was reset, or CS2 moved to another folder with the file in it
    expect(cs2({ cfg: 'changed', cfgPath: file })).toMatchObject([{ undo: null, reason: expect.stringContaining(file) }])
    expect(cs2({ installed: { path: 'C:\\old.cfg', file: 'absent' }, cfg: 'changed', cfgPath: file })).toMatchObject([{ undo: null, reason: expect.stringContaining(file) }])
    expect(cs2({ loadError: 'broken', findError: 'no access' })).toMatchObject([{ undo: null, reason: 'broken' }])
    expect(cs2({ cfg: 'changed', loadError: 'broken' })).toMatchObject([{ undo: null, reason: 'broken' }])
    expect(cs2({ loadError: 'broken' })).toEqual([])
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
    const on = [...rows, ...leftovers(input({ footeq: { ...input().footeq, includePresent: true }, bypass: { registered: true, detail: null, profileId: 'x' }, cs2clips: { ...input().cs2clips, installed: { path: 'x', file: 'present' } }, nvidiaAdded: [{ width: 1720, height: 1080 }] }), t)]
    const o = ops({
      journal: () => Promise.reject(new Error('journal broke')),
      footeq: () => Promise.reject(new Error('file in use'))
    })
    const failed = await undoLeftovers(on, o, t)
    expect(o.calls).toEqual(['journal', 'footeq', 'bypass', 'cs2clips'])
    expect(failed).toEqual({ a: 'journal broke', b: 'journal broke', c: 'journal broke', d: 'journal broke', 'extra:footeq': 'file in use' })
  })
})

describe('wentBack', () => {
  const [a, b] = leftovers(input({}, [item({ entryId: 'a' }), item({ entryId: 'b' })]), t) as [Leftover, Leftover]

  it('only what is gone when it is read again, once, and nothing when it could not be read', () => {
    expect(wentBack([a, b], [b])).toEqual([a])
    expect(wentBack([a, b, a], [])).toEqual([a, b])
    expect(wentBack([a, b], null)).toEqual([])
  })
})

describe('the uninstaller (resources/installer.nsh)', () => {
  const nsh = fs.readFileSync(path.join(__dirname, '..', 'resources', 'installer.nsh'), 'utf8').replace(/\r\n/g, '\n')
  /** The macro's lines with the conditions each one is inside of. */
  const macro = (name: string): { line: string; inside: string[] }[] => {
    const body = new RegExp(`^!macro ${name}\\n([\\s\\S]*?)^!macroend`, 'm').exec(nsh)?.[1]
    if (body === undefined) throw new Error(`no macro ${name}`)
    const inside: string[] = []
    return body.split('\n').map((raw) => {
      const line = raw.trim()
      if (/^\$\{end ?if\}/i.test(line)) inside.pop()
      const out = { line, inside: [...inside] }
      if (/^\$\{if(not)?\}/i.test(line)) inside.push(line)
      else if (/^\$\{(and|or)/i.test(line)) inside.push(`${inside.pop() ?? ''} ${line}`)
      else if (/^\$\{else/i.test(line)) inside.splice(-1, 1, line)
      return out
    })
  }
  const NOT_UPDATE = /^\$\{ifNot\} \$\{isUpdated\}(?!.*\$\{or)/i

  it('an update neither asks, nor quits Vizor, nor removes what Vizor set up', () => {
    const steps: [string, RegExp][] = [
      ['customUnInit', /vzAskUndo|ExecShellAsUser|^Quit$/],
      ['customCheckAppRunning', /vzQuitVizor/],
      ['customUnInstall', /^(RMDir|DeleteRegValue|nsExec::)/]
    ]
    for (const [name, step] of steps) {
      const found = macro(name).filter((l) => step.test(l.line))
      expect(found.length, name).toBeGreaterThan(0)
      for (const l of found) expect(l.inside[0], `${name}: ${l.line}`).toMatch(NOT_UPDATE)
    }
  })

  it('the question and the wizard after it do not open behind Vizor', () => {
    const lines = macro('vzAskUndo').map((l) => l.line).join('\n')
    expect(lines).toMatch(/CreateWindowEx\(i 0x88,.*p \.R7'/)
    expect(lines).toContain("'*(i 96, p R7,")
    expect(lines).toMatch(/TaskDialogIndirect[\s\S]*DestroyWindow\(p R7\)/)
    const wizard = macro('customUnWelcomePage').map((l) => l.line).join('\n')
    expect(wizard).toContain('!define MUI_CUSTOMFUNCTION_UNGUIINIT un.vizorFront')
    expect(wizard).toMatch(/HWNDPARENT, p -1,[\s\S]*BringToFront[\s\S]*HWNDPARENT, p -2,/)
    for (const box of nsh.match(/^ *MessageBox .*$/gm) ?? []) expect(box).toContain('MB_TOPMOST')
  })

  it('a silent uninstall asks nothing, and a real one removes the admin helper folder', () => {
    expect(macro('customUnInit').find((l) => l.line.includes('vzAskUndo'))?.inside[0]).toContain('${andIfNot} ${Silent}')
    expect(macro('customUnInstall').map((l) => l.line)).toContain('RMDir /r "$PROGRAMFILES64\\Vizor-helper"')
  })
})
