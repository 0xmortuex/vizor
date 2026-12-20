import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { helperLogFile, secureAdminDir, type SecureDirDeps } from '../src/helper/admin-folder'
import { HelperHandlers, winwsGateDeps } from '../src/helper/handlers'
import { openHelperLog } from '../src/helper/main'
import { lockDownGrants } from '../src/helper/presentmon-deps'
import { winwsBinDir } from '../src/main/bypass/winws-args'
import { manifestPin, prepareWinws, WinwsRefusedError, type WinwsGateDeps } from '../src/main/bypass/winws-gate'
import { sddlWriter } from '../src/main/helper/folder-acl'
import { newSession, takeSession, writeSession } from '../src/main/helper/session'

const dirs: string[] = []
function tmp(prefix = 'vizor-files-'): string {
  const d = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)))
  dirs.push(d)
  return d
}
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})
const sha = (data: string | Buffer): string => crypto.createHash('sha256').update(data).digest('hex')

/** What lockDownDirectory leaves: owner Administrators, SYSTEM + Administrators full, nothing inherited (PAI). */
const LOCKED = 'O:BAD:PAI(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)'
const LOCKED_LOG = `${LOCKED}(A;OICI;0x1200a9;;;BU)`
/** A folder a normal user made (owner that user, inherited write for users). */
const USER_MADE = 'O:S-1-5-21-1-2-3-1001D:AI(A;OICIID;FA;;;SY)(A;OICIID;FA;;;BA)(A;OICIID;0x1301bf;;;BU)'

describe('the admin-only folders (DACL read back as SDDL)', () => {
  it('the DACL lockDownDirectory sets is admin-only; with usersRead Users only read', () => {
    expect(sddlWriter(LOCKED)).toBeNull()
    expect(sddlWriter(LOCKED_LOG)).toBeNull()
    expect(sddlWriter(USER_MADE)).not.toBeNull()
    expect(lockDownGrants(false)).toEqual(['*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F'])
    expect(lockDownGrants(true)).toEqual(['*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F', '*S-1-5-32-545:(OI)(CI)RX'])
  })

  // The folders above Vizor-helper, as Windows sets them (C:\\ read from a real Windows 11 PC): users may add folders to C:\ but not rename or delete.
  const ABOVE: Record<string, string[]> = {
    'C:\\': ['O:S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464G:S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464D:PAI(A;;LC;;;AU)(A;OICIIO;SDGXGWGR;;;AU)(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;0x1200a9;;;BU)(A;;0x1000a1;;;S-1-15-3-65536-1888954469-739942743-1668119174-2468466756-4239452838-1296943325-355587736-700089176)'],
    'C:\\PF': [LOCKED]
  }
  const fakeDirs = (sddl: Record<string, string[]>, existing: string[] = []): SecureDirDeps & { hardened: string[]; made: string[] } => {
    const made: string[] = []
    const hardened: string[] = []
    return {
      made,
      hardened,
      exists: (d) => existing.includes(d) || made.includes(d),
      mkdir: (d) => void made.push(d),
      harden: (d) => {
        hardened.push(d)
        return Promise.resolve()
      },
      // each read takes the next SDDL in the list for that path (the last one repeats)
      readSddl: (d) => {
        const list = { ...ABOVE, ...sddl }[d]
        if (!list) throw new Error(`no permissions for ${d}`)
        return (list.length > 1 ? list.shift() : list[0]) as string
      }
    }
  }

  it('a new folder is made and given the explicit DACL, then checked', async () => {
    const deps = fakeDirs({ 'C:\\PF\\Vizor-helper': [LOCKED], 'C:\\PF\\Vizor-helper\\logs': [LOCKED_LOG] })
    await secureAdminDir('C:\\PF\\Vizor-helper\\logs', true, deps)
    expect(deps.made).toEqual(['C:\\PF\\Vizor-helper\\logs'])
    expect(deps.hardened).toEqual(['C:\\PF\\Vizor-helper\\logs'])
  })

  it('an existing admin-only folder is left as it is', async () => {
    const deps = fakeDirs({ 'C:\\PF\\Vizor-helper': [LOCKED], 'C:\\PF\\Vizor-helper\\zapret': [LOCKED] }, ['C:\\PF\\Vizor-helper\\zapret'])
    await secureAdminDir('C:\\PF\\Vizor-helper\\zapret', false, deps)
    expect(deps.hardened).toEqual([])
  })

  it('an existing folder a user can write is locked down again; still writable afterwards = refused', async () => {
    const fixed = fakeDirs({ 'C:\\PF\\Vizor-helper': [LOCKED], 'C:\\PF\\Vizor-helper\\zapret': [USER_MADE, LOCKED] }, ['C:\\PF\\Vizor-helper\\zapret'])
    await secureAdminDir('C:\\PF\\Vizor-helper\\zapret', false, fixed)
    expect(fixed.hardened).toEqual(['C:\\PF\\Vizor-helper\\zapret'])
    const stuck = fakeDirs({ 'C:\\PF\\Vizor-helper': [LOCKED], 'C:\\PF\\Vizor-helper\\zapret': [USER_MADE] }, ['C:\\PF\\Vizor-helper\\zapret'])
    await expect(secureAdminDir('C:\\PF\\Vizor-helper\\zapret', false, stuck)).rejects.toThrow(/can still be changed by owner S-1-5-21-1-2-3-1001/)
  })

  it('a parent a user can change, or permissions that cannot be read, refuse', async () => {
    const parent = fakeDirs({ 'C:\\PF\\Vizor-helper': [USER_MADE], 'C:\\PF\\Vizor-helper\\logs': [LOCKED_LOG] })
    await expect(secureAdminDir('C:\\PF\\Vizor-helper\\logs', true, parent)).rejects.toThrow(/Vizor-helper can be changed by/)
    expect(parent.hardened).toEqual([])
    const unreadable = fakeDirs({ 'C:\\PF\\Vizor-helper': [LOCKED] })
    await expect(secureAdminDir('C:\\PF\\Vizor-helper\\logs', true, unreadable)).rejects.toThrow(/no permissions for/)
  })

  it('a folder further up that a user can rename things in refuses too (the tree could be swapped)', async () => {
    const deps = fakeDirs({ 'C:\\PF': [USER_MADE], 'C:\\PF\\Vizor-helper': [LOCKED], 'C:\\PF\\Vizor-helper\\logs': [LOCKED_LOG] })
    await expect(secureAdminDir('C:\\PF\\Vizor-helper\\logs', true, deps)).rejects.toThrow(/C:\\PF can be changed by owner S-1-5-21/)
    expect(deps.hardened).toEqual([])
  })
})

describe('helper.log location', () => {
  it('the elevated helper logs under Program Files, never in the data folder', async () => {
    expect(helperLogFile({ ProgramFiles: 'D:\\PF' })).toBe('D:\\PF\\Vizor-helper\\logs\\helper.log')
    const secured: string[] = []
    const log = await openHelperLog('C:\\Users\\me\\AppData\\Roaming\\vizor', true, (d) => {
      secured.push(d)
      return Promise.resolve()
    })
    expect(log.file).toBe(helperLogFile())
    expect(secured).toEqual([path.dirname(helperLogFile())])
  })

  it('a log folder that cannot be secured stops the elevated helper; a helper that is not elevated logs in the data folder', async () => {
    await expect(openHelperLog('C:\\d', true, () => Promise.reject(new Error('icacls failed')))).rejects.toThrow(/icacls failed/)
    expect((await openHelperLog('C:\\d', false, () => Promise.reject(new Error('not called')))).file).toBe('C:\\d\\helper.log')
  })
})

describe('the session file is read and deleted without following links', () => {
  it('a data folder that is a junction is refused and the file behind it is left alone', () => {
    const root = tmp()
    const elsewhere = path.join(root, 'elsewhere')
    writeSession(elsewhere, newSession())
    const data = path.join(root, 'vizor')
    fs.symlinkSync(elsewhere, data, 'junction')
    expect(() => takeSession(data)).toThrow(/link or junction/)
    expect(fs.existsSync(path.join(elsewhere, 'helper-session.json'))).toBe(true)
  })

  it('a folder above the data folder that is a junction is refused too', () => {
    const root = tmp()
    const real = path.join(root, 'real')
    writeSession(path.join(real, 'vizor'), newSession())
    fs.symlinkSync(real, path.join(root, 'Roaming'), 'junction')
    expect(() => takeSession(path.join(root, 'Roaming', 'vizor'))).toThrow(/link or junction/)
    expect(fs.existsSync(path.join(real, 'vizor', 'helper-session.json'))).toBe(true)
  })
})

describe('NV_Cache deletes by the helper', () => {
  const handlers = (nvCacheDir: string): HelperHandlers => new HelperHandlers({ zapretDir: null, zapretPin: null, elevated: true, emit: () => undefined, nvCacheDir })

  it('deletes a plain file; refuses when NV_Cache itself is a junction (the target stays)', async () => {
    const root = tmp()
    const nv = path.join(root, 'NV_Cache')
    fs.mkdirSync(nv)
    fs.writeFileSync(path.join(nv, 'a.bin'), 'aaaa')
    const rows = (await handlers(nv).handle({ type: 'cleaner.nvCacheDelete', paths: [path.join(nv, 'a.bin')] })) as { rows: { removed: boolean }[] }
    expect(rows.rows[0]?.removed).toBe(true)
    expect(fs.existsSync(path.join(nv, 'a.bin'))).toBe(false)

    const target = path.join(root, 'System32-ish')
    fs.mkdirSync(target)
    fs.writeFileSync(path.join(target, 'b.bin'), 'keep')
    const linked = path.join(root, 'linked', 'NV_Cache')
    fs.mkdirSync(path.dirname(linked))
    fs.symlinkSync(target, linked, 'junction')
    await expect(handlers(linked).handle({ type: 'cleaner.nvCacheDelete', paths: [path.join(linked, 'b.bin')] })).rejects.toThrow()
    expect(fs.readFileSync(path.join(target, 'b.bin'), 'utf8')).toBe('keep')
  })
})

describe('winws runs only from a verified admin-only copy', () => {
  /** A Zapret folder with winws, its libraries and a list, and the gate's real disk operations in temp folders (no icacls). */
  function setup(): { zapretDir: string; bin: string; target: string; deps: WinwsGateDeps; pin: string } {
    const zapretDir = tmp('vizor-zapret-')
    const bin = winwsBinDir(zapretDir)
    fs.mkdirSync(bin, { recursive: true })
    const files: Record<string, string> = { 'winws.exe': 'winws', 'WinDivert.dll': 'divert', 'WinDivert64.sys': 'driver', 'cygwin1.dll': 'cyg' }
    for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(bin, name), body)
    fs.writeFileSync(path.join(bin, 'list.txt'), 'roblox.com\n')
    const target = tmp('vizor-pf-')
    const deps = { ...winwsGateDeps(target), secureDir: (d: string) => Promise.resolve(void fs.mkdirSync(d, { recursive: true })) }
    const pin = manifestPin(Object.entries(files).map(([name, body]) => ({ name, sha256: sha(body) })))
    return { zapretDir, bin, target, deps, pin }
  }

  it('copies every binary, checks the copies, and runs winws there with the list copied too', async () => {
    const { zapretDir, target, deps, pin } = setup()
    const cmd = await prepareWinws(deps, { zapretDir, zapretPin: pin, outdated: false }, ['--wf-tcp=443', '--hostlist=list.txt', '--dpi-desync=fake'])
    const dir = path.join(target, pin.slice(0, 16))
    expect(cmd.exe).toBe(path.join(dir, 'winws.exe'))
    expect(cmd.cwd).toBe(dir)
    expect(fs.readdirSync(dir).sort()).toEqual(['WinDivert.dll', 'WinDivert64.sys', 'cygwin1.dll', 'data', 'winws.exe'])
    const list = path.join(dir, 'data', '0-list.txt')
    expect(cmd.args).toEqual(['--wf-tcp=443', `--hostlist=${list}`, '--dpi-desync=fake'])
    expect(fs.readFileSync(list, 'utf8')).toBe('roblox.com\n')
  })

  it('a library next to winws that differs from the pin is refused before anything is copied', async () => {
    const { zapretDir, bin, target, deps, pin } = setup()
    fs.writeFileSync(path.join(bin, 'WinDivert.dll'), 'planted')
    await expect(prepareWinws(deps, { zapretDir, zapretPin: pin, outdated: false }, ['--wf-tcp=443'])).rejects.toThrow(/differ from the ones pinned/)
    fs.writeFileSync(path.join(bin, 'WinDivert.dll'), 'divert')
    fs.writeFileSync(path.join(bin, 'version.dll'), 'an extra library winws would load')
    await expect(prepareWinws(deps, { zapretDir, zapretPin: pin, outdated: false }, ['--wf-tcp=443'])).rejects.toThrow(WinwsRefusedError)
    expect(fs.readdirSync(target)).toEqual([])
  })

  it('a file swapped between the copy and the check is refused (the check runs on the copy)', async () => {
    const { zapretDir, deps, pin } = setup()
    const tampering: WinwsGateDeps = {
      ...deps,
      copy: (from, to) => {
        deps.copy(from, to)
        if (path.basename(to).startsWith('cygwin1.dll')) fs.writeFileSync(to, 'swapped after the copy')
      }
    }
    await expect(prepareWinws(tampering, { zapretDir, zapretPin: pin, outdated: false }, ['--wf-tcp=443'])).rejects.toThrow(/cygwin1\.dll does not match the pinned file/)
  })

  it('a copy changed later in the admin folder is copied again from the verified source', async () => {
    const { zapretDir, target, deps, pin } = setup()
    await prepareWinws(deps, { zapretDir, zapretPin: pin, outdated: false }, ['--wf-tcp=443'])
    fs.writeFileSync(path.join(target, pin.slice(0, 16), 'WinDivert.dll'), 'stale')
    await prepareWinws(deps, { zapretDir, zapretPin: pin, outdated: false }, ['--wf-tcp=443'])
    expect(fs.readFileSync(path.join(target, pin.slice(0, 16), 'WinDivert.dll'), 'utf8')).toBe('divert')
  })

  it('a list file reached through a junction is not given to winws', async () => {
    const { zapretDir, bin, deps, pin } = setup()
    const secret = tmp('vizor-secret-')
    fs.writeFileSync(path.join(secret, 'list.txt'), 'admin-only data')
    fs.symlinkSync(secret, path.join(bin, 'lists'), 'junction')
    await expect(prepareWinws(deps, { zapretDir, zapretPin: pin, outdated: false }, ['--hostlist=lists\\list.txt'])).rejects.toThrow(/will not give winws the file of --hostlist.*link or junction/)
  })

  it('no pin, or an older version\'s winws-only pin, refuses with what to do', async () => {
    const { deps } = setup()
    await expect(prepareWinws(deps, { zapretDir: null, zapretPin: null, outdated: false }, ['--wf-tcp=443'])).rejects.toThrow(/Zapret is not set up yet.*Download it on the Bypass page/)
    await expect(prepareWinws(deps, { zapretDir: null, zapretPin: null, outdated: true }, ['--wf-tcp=443'])).rejects.toThrow(/older version of Vizor.*Set up again/)
  })

  it('winws.exe missing from the pinned folder is named', async () => {
    const { zapretDir, bin, deps, pin } = setup()
    fs.rmSync(path.join(bin, 'winws.exe'))
    await expect(prepareWinws(deps, { zapretDir, zapretPin: pin, outdated: false }, ['--wf-tcp=443'])).rejects.toThrow(/winws\.exe is missing/)
  })
})
