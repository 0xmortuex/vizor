/**
 * Is the exe the admin helper task runs safe from ordinary programs? The task runs that exe with admin rights
 * and no prompt, so if a program running as the normal user can change the exe, a DLL beside it or the app
 * files (resources\app.asar; the app folder in development), it gets admin rights through the task.
 *
 * The check reads each path's owner and DACL (GetNamedSecurityInfoW, as SDDL) and errs on the side of "writable":
 * any allow entry with a write, delete or permission-change right for anyone other than SYSTEM, Administrators
 * or TrustedInstaller counts, deny entries are ignored, and so is who the user is. An installed copy in Program
 * Files passes; a build in the user's folders does not.
 */
import fs from 'node:fs'
import path from 'node:path'
import koffi from 'koffi'

const TRUSTED_INSTALLER = 'S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464'
/** Who may write without that being a way up: SYSTEM, Administrators, TrustedInstaller, CREATOR OWNER (it never matches a token). */
const PRIVILEGED = new Set(['SY', 'S-1-5-18', 'BA', 'S-1-5-32-544', TRUSTED_INSTALLER, 'CO', 'S-1-3-0'])

/** SDDL right names and their bits. */
const RIGHTS: Record<string, number> = {
  GA: 0x10000000, GR: 0x80000000, GW: 0x40000000, GX: 0x20000000,
  RC: 0x20000, SD: 0x10000, WD: 0x40000, WO: 0x80000,
  RP: 0x10, WP: 0x20, CC: 0x1, DC: 0x2, LC: 0x4, SW: 0x8, LO: 0x80, DT: 0x40, CR: 0x100,
  FA: 0x1f01ff, FR: 0x120089, FW: 0x120116, FX: 0x1200a0,
  KA: 0xf003f, KR: 0x20019, KW: 0x20006, KX: 0x20019
}
/** Write data / add file, append / add folder, delete child, DELETE, WRITE_DAC, WRITE_OWNER, GENERIC_ALL, GENERIC_WRITE. */
const WRITE_BITS = 0x2 | 0x4 | 0x40 | 0x10000 | 0x40000 | 0x80000 | 0x10000000 | 0x40000000
/**
 * On a folder above the install: what lets a program rename, delete or take over an entry, so the install
 * could be swapped for another tree. Delete child, DELETE, WRITE_DAC, WRITE_OWNER, GENERIC_ALL. Adding a new
 * folder (C:\ allows that to everyone) does not.
 */
export const REPLACE_BITS = 0x40 | 0x10000 | 0x40000 | 0x80000 | 0x10000000

function rightsMask(text: string): number {
  if (/^0x[0-9a-f]+$/i.test(text)) return parseInt(text, 16)
  if (text === '' || text.length % 2 !== 0) return WRITE_BITS // unknown form: assume the worst
  let mask = 0
  for (let i = 0; i < text.length; i += 2) mask |= RIGHTS[text.slice(i, i + 2)] ?? WRITE_BITS
  return mask
}

/**
 * Who, other than SYSTEM/Administrators/TrustedInstaller, can change the object this SDDL describes: e.g.
 * "BU" or "owner S-1-5-21-...". null when nobody else can.
 */
export function sddlWriter(sddl: string, bits: number = WRITE_BITS): string | null {
  const owner = /^O:(S-1-[0-9-]+|[A-Z]{2})/.exec(sddl)?.[1]
  if (owner === undefined) return 'unknown owner'
  // The owner can always rewrite the permissions.
  if (!PRIVILEGED.has(owner)) return `owner ${owner}`
  const d = sddl.indexOf('D:')
  if (d < 0) return 'no DACL (everyone)'
  const s = sddl.indexOf('S:', d)
  const dacl = sddl.slice(d + 2, s < 0 ? undefined : s)
  if (/^[A-Z]*NO_ACCESS_CONTROL/.test(dacl)) return 'no DACL (everyone)'
  for (const m of dacl.matchAll(/\(([^)]*)\)/g)) {
    const [type = '', flags = '', rights = '', , , sid = ''] = (m[1] as string).split(';')
    if (!['A', 'OA', 'XA', 'ZA'].includes(type)) continue
    if (flags.match(/.{2}/g)?.includes('IO')) continue // inherit-only: not for this object
    if ((rightsMask(rights) & bits) === 0) continue
    if (sid === 'OW' && PRIVILEGED.has(owner)) continue // owner rights, and the owner is privileged
    if (!PRIVILEGED.has(sid)) return sid
  }
  return null
}

let api: {
  GetNamedSecurityInfoW: (name: string, type: number, info: number, o: null, g: null, d: null, s: null, sd: unknown[]) => number
  ConvertSecurityDescriptorToStringSecurityDescriptorW: (sd: unknown, rev: number, info: number, out: unknown[], len: Uint32Array) => number
  LocalFree: (p: unknown) => unknown
  GetLastError: () => number
} | null = null

/** The owner and DACL of a file or folder as SDDL. Throws when Windows does not give it. */
export function readSddl(target: string): string {
  if (!api) {
    const advapi = koffi.load('advapi32.dll')
    const kernel = koffi.load('kernel32.dll')
    api = {
      GetNamedSecurityInfoW: advapi.func('uint32_t __stdcall GetNamedSecurityInfoW(str16 name, int type, uint32_t info, void *o, void *g, void *d, void *s, _Out_ void **sd)'),
      ConvertSecurityDescriptorToStringSecurityDescriptorW: advapi.func(
        'int __stdcall ConvertSecurityDescriptorToStringSecurityDescriptorW(void *sd, uint32_t rev, uint32_t info, _Out_ void **out, _Out_ uint32_t *len)'
      ),
      LocalFree: kernel.func('void * __stdcall LocalFree(void *p)'),
      GetLastError: kernel.func('uint32_t __stdcall GetLastError()')
    } as unknown as NonNullable<typeof api>
  }
  const a = api
  const INFO = 0x1 | 0x4 // owner, DACL
  const sd: unknown[] = [null]
  const rc = a.GetNamedSecurityInfoW(target, 1 /* SE_FILE_OBJECT */, INFO, null, null, null, null, sd)
  if (rc !== 0) throw new Error(`could not read the permissions of ${target} (Windows error ${rc})`)
  try {
    const out: unknown[] = [null]
    const len = new Uint32Array(1)
    if (!a.ConvertSecurityDescriptorToStringSecurityDescriptorW(sd[0], 1, INFO, out, len)) {
      throw new Error(`could not read the permissions of ${target} (Windows error ${a.GetLastError()})`)
    }
    try {
      return (koffi.decode(out[0], 'char16_t', len[0] ?? 0) as string).replace(/\0+$/, '')
    } finally {
      a.LocalFree(out[0])
    }
  } finally {
    a.LocalFree(sd[0])
  }
}

/** The files and folders that decide what the helper task runs: the exe, its folder, the app files. */
export function installPaths(exePath: string, appPath: string | null, exists: (p: string) => boolean = fs.existsSync): string[] {
  const dir = path.dirname(exePath)
  const resources = path.join(dir, 'resources')
  const asar = path.join(resources, 'app.asar')
  return [exePath, dir, ...[resources, asar].filter(exists), ...(appPath === null ? [] : [appPath])]
}

/** Every folder above `p`, up to the drive root. */
export function ancestors(p: string): string[] {
  const out: string[] = []
  for (let d = path.win32.dirname(p); ; d = path.win32.dirname(d)) {
    out.push(d)
    if (path.win32.dirname(d) === d) return out
  }
}

/**
 * The first of those paths a normal program could change, with who can, or null when none. Also every folder
 * above them (one a program could rename would let it swap the whole install), and all of it again for the real
 * path when the exe is reached through a link or junction. A path whose permissions cannot be read counts as
 * writable (fail closed).
 */
export function writableInstallPath(
  exePath: string,
  appPath: string | null,
  read: (p: string) => string = readSddl,
  exists: (p: string) => boolean = fs.existsSync,
  realPath: (p: string) => string = (p) => fs.realpathSync.native(p)
): { path: string; who: string } | null {
  const check = (p: string, bits: number): { path: string; who: string } | null => {
    let who: string | null
    try {
      who = sddlWriter(read(p), bits)
    } catch (err) {
      who = (err as Error).message
    }
    return who === null ? null : { path: p, who }
  }
  let real: string
  try {
    real = realPath(exePath)
  } catch (err) {
    return { path: exePath, who: (err as Error).message }
  }
  const exes = real.toLowerCase() === exePath.toLowerCase() ? [exePath] : [exePath, real]
  for (const exe of exes) {
    const paths = installPaths(exe, appPath, exists)
    for (const p of paths) {
      const hit = check(p, WRITE_BITS)
      if (hit) return hit
    }
    const above = [...new Set(paths.flatMap((p) => ancestors(p)).filter((a) => !paths.some((q) => q.toLowerCase() === a.toLowerCase())))]
    for (const a of above) {
      const hit = check(a, REPLACE_BITS)
      if (hit) return hit
    }
  }
  return null
}
