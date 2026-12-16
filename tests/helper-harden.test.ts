/**
 * The admin helper's defences against a program running as the same user:
 *  - it talks only to a pipe served by its own exe (checkPipeServer, behind injectable deps here);
 *  - dns.set takes only Vizor's DNS presets, checked in the helper's handler;
 *  - it refuses to be set up or to run from an exe that normal programs can change (SDDL decision).
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { checkPipeServer, PipeServerRefusedError, sameExePath, type PipeConnection } from '../src/helper/pipe-client'
import { connectToApp } from '../src/helper/link'
import { HelperHandlers } from '../src/helper/handlers'
import { runHelper } from '../src/helper/main'
import { HelperLog } from '../src/main/helper/log'
import { newSession, writeSession } from '../src/main/helper/session'
import { isOfferedDns } from '../src/main/network/dns'
import { installPaths, sddlWriter, writableInstallPath } from '../src/main/helper/folder-acl'
import { installFolderProblem } from '../src/main/helper/install'
import { HelperConnection } from '../src/main/helper/connection'

const pipeName = (): string => `\\\\.\\pipe\\vizor-harden-test-${crypto.randomBytes(6).toString('hex')}`

describe('pipe server check (the helper talks only to its own exe)', () => {
  it('compares exe paths case-insensitively, after resolving and without a \\\\?\\ prefix', () => {
    expect(sameExePath('C:\\Program Files\\Vizor\\Vizor.exe', 'c:\\program files\\vizor\\VIZOR.EXE')).toBe(true)
    expect(sameExePath('\\\\?\\C:\\Program Files\\Vizor\\Vizor.exe', 'C:\\Program Files\\Vizor\\Vizor.exe')).toBe(true)
    expect(sameExePath('C:\\Program Files\\Vizor\\..\\Vizor\\Vizor.exe', 'C:/Program Files/Vizor/Vizor.exe')).toBe(true)
    expect(sameExePath('C:\\Users\\me\\AppData\\Local\\Temp\\Vizor.exe', 'C:\\Program Files\\Vizor\\Vizor.exe')).toBe(false)
    expect(sameExePath('C:\\Program Files\\Vizor\\Vizor.exe.bak', 'C:\\Program Files\\Vizor\\Vizor.exe')).toBe(false)
    expect(sameExePath('', '')).toBe(false)
  })

  it('accepts its own exe and refuses another one or an unreadable process', () => {
    const own = 'C:\\Program Files\\Vizor\\Vizor.exe'
    expect(() => checkPipeServer(42, own, () => 'C:\\PROGRAM FILES\\VIZOR\\Vizor.exe')).not.toThrow()
    expect(() => checkPipeServer(42, own, () => 'C:\\Users\\me\\evil.exe')).toThrow(PipeServerRefusedError)
    expect(() => checkPipeServer(42, own, () => 'C:\\Users\\me\\evil.exe')).toThrow(/served by C:\\Users\\me\\evil\.exe \(PID 42\)/)
    expect(() =>
      checkPipeServer(42, own, () => {
        throw new Error('access denied')
      })
    ).toThrow(/could not read which program serves it \(PID 42\): access denied/)
  })

  it('never sends the token to a pipe served by another program, and does not retry', async () => {
    const pipe = pipeName()
    const received: string[] = []
    const server = net.createServer((s) => {
      s.setEncoding('utf8')
      s.on('data', (d: string) => received.push(d))
      s.on('error', () => undefined)
    })
    await new Promise<void>((r) => server.listen(pipe, r))
    let opens = 0
    const openPipe = (p: string): Promise<PipeConnection> =>
      new Promise((resolve, reject) => {
        opens++
        const s = net.connect(p)
        s.once('connect', () => resolve({ stream: s, serverPid: 4242 }))
        s.once('error', reject)
      })
    const log: string[] = []
    const err = await connectToApp({
      pipePath: pipe,
      token: 'a'.repeat(64),
      handle: async () => ({}),
      log: (l) => log.push(l),
      connectTimeoutMs: 2000,
      retryDelayMs: 20,
      ownExe: 'C:\\Program Files\\Vizor\\Vizor.exe',
      openPipe,
      imagePathOf: () => 'C:\\Users\\me\\Downloads\\rat.exe'
    }).then(
      () => null,
      (e: unknown) => e as Error
    )
    expect(err).toBeInstanceOf(PipeServerRefusedError)
    expect(err?.message).toMatch(/rat\.exe \(PID 4242\)/)
    expect(opens).toBe(1)
    await new Promise((r) => setTimeout(r, 50))
    expect(received.join('')).toBe('') // the token never left the helper
    await new Promise<void>((r) => server.close(() => r()))
  })
})

describe('dns.set allow-list (in the helper)', () => {
  it('knows exactly the preset lists', () => {
    expect(isOfferedDns(['1.1.1.1', '1.0.0.1'])).toBe(true)
    expect(isOfferedDns(['8.8.8.8', '8.8.4.4'])).toBe(true)
    expect(isOfferedDns(['9.9.9.9', '149.112.112.112'])).toBe(true)
    expect(isOfferedDns(['1.1.1.1'])).toBe(false)
    expect(isOfferedDns(['1.0.0.1', '1.1.1.1'])).toBe(false)
    expect(isOfferedDns(['1.1.1.1', '1.0.0.1', '6.6.6.6'])).toBe(false)
    expect(isOfferedDns(['192.168.1.1'])).toBe(false)
    expect(isOfferedDns([])).toBe(false)
  })

  it('the helper handler refuses other servers before running anything', async () => {
    const h = new HelperHandlers({ zapretDir: null, winwsSha256: null, elevated: true, emit: () => undefined })
    await expect(h.handle({ type: 'dns.set', interfaceIndex: 3, servers: ['6.6.6.6'] })).rejects.toThrow(/refused: 6\.6\.6\.6 is not one of the DNS presets/)
    await expect(h.handle({ type: 'dns.set', interfaceIndex: 3, servers: ['1.1.1.1', '6.6.6.6'] })).rejects.toThrow(/refused/)
  })
})

describe('install folder check (no admin helper from a folder normal programs can change)', () => {
  const TI = 'S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464'
  // Read from this PC: C:\Program Files\Vizor and the Vizor.exe inside it (installed per machine).
  const programFilesDir = `O:BAG:S-1-5-21-1-2-3-513D:AI(A;ID;FA;;;${TI})(A;CIIOID;GA;;;${TI})(A;ID;FA;;;SY)(A;OICIIOID;GA;;;SY)(A;ID;FA;;;BA)(A;OICIIOID;GA;;;BA)(A;ID;0x1200a9;;;BU)(A;OICIIOID;GXGR;;;BU)(A;OICIIOID;GA;;;CO)(A;ID;0x1200a9;;;AC)(A;OICIIOID;GXGR;;;AC)(A;ID;0x1200a9;;;S-1-15-2-2)(A;OICIIOID;GXGR;;;S-1-15-2-2)`
  const programFilesExe = 'O:BAG:S-1-5-21-1-2-3-513D:AI(A;ID;FA;;;SY)(A;ID;FA;;;BA)(A;ID;0x1200a9;;;BU)(A;ID;0x1200a9;;;AC)(A;ID;0x1200a9;;;S-1-15-2-2)'
  // Read from this PC: a build in the user's folder (dist\vizor).
  const userBuild =
    'O:S-1-5-21-1-2-3-1001G:S-1-5-21-1-2-3-513D:AI(A;OICIID;0x1301bf;;;S-1-5-21-1-2-3-1002)(A;OICIID;FA;;;BA)(A;OICIID;FA;;;SY)(A;OICIID;0x1200a9;;;BU)(A;ID;0x1301bf;;;AU)(A;OICIIOID;SDGXGWGR;;;AU)'

  it('passes Program Files and refuses a user-writable build', () => {
    expect(sddlWriter(programFilesDir)).toBeNull()
    expect(sddlWriter(programFilesExe)).toBeNull()
    expect(sddlWriter(userBuild)).toBe('owner S-1-5-21-1-2-3-1001')
    expect(sddlWriter(userBuild.replace('O:S-1-5-21-1-2-3-1001', 'O:BA'))).toBe('S-1-5-21-1-2-3-1002')
  })

  it('reads rights in hex and in letters, skips inherit-only and read-only entries, and fails closed on the unknown', () => {
    expect(sddlWriter('O:SYD:(A;;0x1200a9;;;BU)(A;;FRFX;;;WD)')).toBeNull()
    expect(sddlWriter('O:SYD:(A;;GW;;;BU)')).toBe('BU')
    expect(sddlWriter('O:SYD:(A;;0x2;;;AU)')).toBe('AU') // add file
    expect(sddlWriter('O:SYD:(A;;0x40000;;;IU)')).toBe('IU') // WRITE_DAC
    expect(sddlWriter('O:SYD:(A;;SD;;;BU)')).toBe('BU') // DELETE
    expect(sddlWriter('O:SYD:(A;OICIIO;GA;;;BU)')).toBeNull() // inherit-only: says nothing about this folder
    expect(sddlWriter('O:SYD:(D;;GA;;;BU)')).toBeNull() // deny entries never grant
    expect(sddlWriter('O:SYD:(A;;QQ;;;BU)')).toBe('BU') // unknown right letters count as write
    expect(sddlWriter('O:SYD:NO_ACCESS_CONTROL')).toBe('no DACL (everyone)')
    expect(sddlWriter('O:SYD:PNO_ACCESS_CONTROL')).toBe('no DACL (everyone)')
    expect(sddlWriter('O:SY')).toBe('no DACL (everyone)')
    expect(sddlWriter('garbage')).toBe('unknown owner')
    expect(sddlWriter('O:SYD:(A;;FA;;;OW)')).toBeNull() // owner rights, owner is SYSTEM
    expect(sddlWriter('O:SYD:(A;;FA;;;CO)')).toBeNull() // CREATOR OWNER never matches a token
  })

  it('checks the exe, its folder, the app files that exist and the development app folder; unreadable counts as writable', () => {
    const exe = 'C:\\Program Files\\Vizor\\Vizor.exe'
    expect(installPaths(exe, null, () => true)).toEqual([
      exe,
      'C:\\Program Files\\Vizor',
      'C:\\Program Files\\Vizor\\resources',
      'C:\\Program Files\\Vizor\\resources\\app.asar'
    ])
    expect(installPaths(exe, 'D:\\src\\vizor', () => false)).toEqual([exe, 'C:\\Program Files\\Vizor', 'D:\\src\\vizor'])
    const read = (p: string): string => (p.endsWith('app.asar') ? programFilesExe.replace('(A;ID;0x1200a9;;;BU)', '(A;;FW;;;BU)') : programFilesDir)
    expect(writableInstallPath(exe, null, read, () => true)).toEqual({ path: 'C:\\Program Files\\Vizor\\resources\\app.asar', who: 'BU' })
    expect(writableInstallPath(exe, null, () => programFilesDir, () => true)).toBeNull()
    const unreadable = (): string => {
      throw new Error('could not read the permissions of x (Windows error 5)')
    }
    expect(writableInstallPath(exe, null, unreadable, () => true)).toEqual({ path: exe, who: 'could not read the permissions of x (Windows error 5)' })
  })

  it('checks the folders above the install for rename/delete rights, and the real path behind a link', () => {
    const exe = 'C:\\Program Files\\Vizor\\Vizor.exe'
    // C:\ lets everyone add a folder: that alone does not count
    const root = 'O:S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464D:(A;;FA;;;SY)(A;;FA;;;BA)(A;;0x1200a9;;;BU)(A;;0x4;;;AU)(A;OICIIO;SDGXGWGR;;;AU)'
    const read = (p: string): string => (p === 'C:\\' ? root : programFilesDir)
    expect(writableInstallPath(exe, null, read, () => false, (p) => p)).toBeNull()
    // a parent a user may delete children of: the install could be swapped
    const loose = (p: string): string => (p === 'C:\\Program Files' ? 'O:SYD:(A;;FA;;;SY)(A;;0x40;;;BU)' : read(p))
    expect(writableInstallPath(exe, null, loose, () => false, (p) => p)).toEqual({ path: 'C:\\Program Files', who: 'BU' })
    // reached through a junction: the real tree is checked too
    const viaLink = (p: string): string => (p.startsWith('D:\\') ? userBuild : read(p))
    expect(writableInstallPath(exe, null, viaLink, () => false, () => 'D:\\games\\Vizor\\Vizor.exe')?.path).toBe('D:\\games\\Vizor\\Vizor.exe')
  })

  it.runIf(process.platform === 'win32' && fs.existsSync('C:\\Program Files\\Vizor\\Vizor.exe'))('the installed copy on this PC passes, folders above included (real permissions)', () => {
    expect(writableInstallPath('C:\\Program Files\\Vizor\\Vizor.exe', null)).toBeNull()
  })

  it('the app says plainly why it will not set up or start the helper', async () => {
    const problem = installFolderProblem('C:\\Users\\me\\dist\\Vizor.exe', null, () => userBuild, () => false, (p) => p)
    expect(problem).toMatch(/C:\\Users\\me\\dist\\Vizor\.exe can be changed by ordinary programs \(owner S-1-5-21-1-2-3-1001\)/)
    expect(installFolderProblem('C:\\Program Files\\Vizor\\Vizor.exe', null, () => programFilesDir, () => false, (p) => p)).toBeNull()

    let ran = false
    const conn = new HelperConnection({
      safeMode: false,
      isInstalled: async () => true,
      listen: async () => {
        throw new Error('must not listen')
      },
      writeSession: () => undefined,
      removeSession: () => undefined,
      runTask: async () => {
        ran = true
      },
      logPath: 'helper.log',
      installProblem: () => problem
    })
    await expect(conn.ensure()).rejects.toThrow(/can be changed by ordinary programs/)
    expect(conn.status).toMatchObject({ state: 'error', message: problem })
    expect(ran).toBe(false)
    await conn.refresh()
    expect(conn.status).toMatchObject({ state: 'error', message: problem })
  })
})

describe('helper start refuses an unsafe install folder', () => {
  const dirs: string[] = []
  afterEach(() => {
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
  })

  it('exits 1 before reading the session file, and logs why', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-harden-'))
    dirs.push(dir)
    writeSession(dir, newSession())
    const log = new HelperLog(path.join(dir, 'helper.log'), 'helper')
    const argv = ['x.exe', '--admin-helper', `--data-dir=${dir}`]
    const code = await new Promise<number>((resolve) => {
      void runHelper(argv, resolve, { log, installProblem: () => 'C:\\Users\\me\\dist can be changed by BU', isElevated: async () => true })
    })
    expect(code).toBe(1)
    expect(fs.existsSync(path.join(dir, 'helper-session.json'))).toBe(true) // never taken
    const text = fs.readFileSync(path.join(dir, 'helper.log'), 'utf8')
    expect(text).toContain('helper refused to run: C:\\Users\\me\\dist can be changed by BU')
    expect(text).toContain('helper exiting with code 1: unsafe install folder')
  })

  it('a check that throws refuses too', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-harden-'))
    dirs.push(dir)
    const log = new HelperLog(path.join(dir, 'helper.log'), 'helper')
    const code = await new Promise<number>((resolve) => {
      void runHelper(['x.exe', '--admin-helper', `--data-dir=${dir}`], resolve, {
        log,
        installProblem: () => {
          throw new Error('koffi failed')
        }
      })
    })
    expect(code).toBe(1)
    expect(fs.readFileSync(path.join(dir, 'helper.log'), 'utf8')).toContain('its permissions could not be checked: koffi failed')
  })
})
