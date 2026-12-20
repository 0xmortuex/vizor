import { describe, expect, it } from 'vitest'
import { desiredShortcut, ensureStartShortcut, type ShortcutShell } from '../src/main/start-shortcut'

const EXE = 'C:\\Apps\\Vizor\\Vizor.exe'
const ID = 'com.example.vizor'
const LNK = 'C:\\Start\\Vizor.lnk'

function fake(current: { target?: string; appUserModelId?: string } | null, writeOk = true) {
  const writes: Array<{ path: string; op: string; id: string }> = []
  const shell: ShortcutShell = {
    readShortcutLink: () => {
      if (!current) throw new Error('unreadable')
      return current
    },
    writeShortcutLink: (path, op, d) => {
      writes.push({ path, op, id: d.appUserModelId })
      return writeOk
    }
  }
  return { shell, writes }
}

describe('start menu shortcut', () => {
  it('describes the exe, its folder, its icon and the app identity', () => {
    expect(desiredShortcut(EXE, ID, 'Vizor')).toEqual({ target: EXE, cwd: 'C:\\Apps\\Vizor', description: 'Vizor', icon: EXE, iconIndex: 0, appUserModelId: ID })
  })

  it('creates it when missing', () => {
    const f = fake(null)
    expect(ensureStartShortcut(f.shell, () => false, LNK, desiredShortcut(EXE, ID, 'Vizor'))).toBe('created')
    expect(f.writes).toEqual([{ path: LNK, op: 'create', id: ID }])
  })

  it('creates none while the shortcut the installer made for all users fits, and one when that is another app', () => {
    const ALL = 'C:\\All\\Vizor.lnk'
    const f = fake({ target: EXE, appUserModelId: ID })
    expect(ensureStartShortcut(f.shell, (p) => p === ALL, LNK, desiredShortcut(EXE, ID, 'Vizor'), ALL)).toBe('unchanged')
    expect(f.writes).toEqual([])
    const other = fake({ target: 'C:\\old\\Vizor.exe', appUserModelId: ID })
    expect(ensureStartShortcut(other.shell, (p) => p === ALL, LNK, desiredShortcut(EXE, ID, 'Vizor'), ALL)).toBe('created')
  })

  it('leaves a correct shortcut alone (the path is compared without regard to case)', () => {
    const f = fake({ target: EXE.toUpperCase(), appUserModelId: ID })
    expect(ensureStartShortcut(f.shell, () => true, LNK, desiredShortcut(EXE, ID, 'Vizor'))).toBe('unchanged')
    expect(f.writes).toEqual([])
  })

  it('repairs a shortcut without the app identity or pointing elsewhere', () => {
    expect(ensureStartShortcut(fake({ target: EXE }).shell, () => true, LNK, desiredShortcut(EXE, ID, 'Vizor'))).toBe('updated')
    expect(ensureStartShortcut(fake({ target: 'C:\\old\\electron.exe', appUserModelId: ID }).shell, () => true, LNK, desiredShortcut(EXE, ID, 'Vizor'))).toBe('updated')
  })

  it('replaces an unreadable shortcut', () => {
    const f = fake(null)
    expect(ensureStartShortcut(f.shell, () => true, LNK, desiredShortcut(EXE, ID, 'Vizor'))).toBe('created')
    expect(f.writes).toEqual([{ path: LNK, op: 'replace', id: ID }])
  })

  it('raises when Windows refuses the write', () => {
    expect(() => ensureStartShortcut(fake(null, false).shell, () => false, LNK, desiredShortcut(EXE, ID, 'Vizor'))).toThrow(/would not write/)
  })
})
