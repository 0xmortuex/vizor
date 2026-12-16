/**
 * Reading and deleting a file in a folder a normal user can write to, from the ELEVATED helper, without being
 * redirected: the user could make the file a link or turn a folder on its way into a junction, and an admin
 * read or delete would follow it elsewhere.
 *
 * The file is opened once (CreateFileW with FILE_FLAG_OPEN_REPARSE_POINT, so a link is opened as itself), and
 * on that same handle Windows is asked what it really is: no reparse point, no folder, and the full path it
 * resolves to (GetFinalPathNameByHandleW) must be exactly the path asked for, so no folder on the way was a
 * link or junction either. Only then is it read, and deleted through that handle (FileDispositionInfo), so the
 * file deleted is the one checked. Node gives no access to a file's HANDLE, hence koffi.
 */
import path from 'node:path'
import koffi from 'koffi'

const GENERIC_READ = 0x80000000
const DELETE = 0x10000
const FILE_SHARE_READ = 0x1
const OPEN_EXISTING = 3
const FILE_FLAG_OPEN_REPARSE_POINT = 0x00200000
const FILE_ATTRIBUTE_DIRECTORY = 0x10
const FILE_ATTRIBUTE_REPARSE_POINT = 0x400
const FILE_STANDARD_INFO = 1
const FILE_DISPOSITION_INFO = 4
const FILE_ATTRIBUTE_TAG_INFO = 9
const INVALID_HANDLE = -1

interface Api {
  CreateFileW: (name: string, access: number, share: number, sa: null, disposition: number, flags: number, template: number) => number
  GetFileInformationByHandleEx: (h: number, cls: number, buf: Uint8Array, size: number) => number
  SetFileInformationByHandle: (h: number, cls: number, buf: Uint8Array, size: number) => number
  GetFinalPathNameByHandleW: (h: number, buf: Uint16Array, size: number, flags: number) => number
  ReadFile: (h: number, buf: Uint8Array, n: number, read: Uint32Array, ov: null) => number
  CloseHandle: (h: number) => number
  GetLastError: () => number
}

let api: Api | null = null
function load(): Api {
  if (api) return api
  const k = koffi.load('kernel32.dll')
  api = {
    CreateFileW: k.func('intptr_t __stdcall CreateFileW(str16 name, uint32_t access, uint32_t share, void *sa, uint32_t disposition, uint32_t flags, intptr_t tmpl)'),
    GetFileInformationByHandleEx: k.func('int __stdcall GetFileInformationByHandleEx(intptr_t h, int cls, _Out_ uint8_t *buf, uint32_t size)'),
    SetFileInformationByHandle: k.func('int __stdcall SetFileInformationByHandle(intptr_t h, int cls, uint8_t *buf, uint32_t size)'),
    GetFinalPathNameByHandleW: k.func('uint32_t __stdcall GetFinalPathNameByHandleW(intptr_t h, _Out_ uint16_t *buf, uint32_t size, uint32_t flags)'),
    ReadFile: k.func('int __stdcall ReadFile(intptr_t h, _Out_ uint8_t *buf, uint32_t n, _Out_ uint32_t *read, void *ov)'),
    CloseHandle: k.func('int __stdcall CloseHandle(intptr_t h)'),
    GetLastError: k.func('uint32_t __stdcall GetLastError()')
  } as unknown as Api
  return api
}

/** Win32 error codes as Node's errno names (callers tell "gone" and "in use" apart by them). */
const ERRNO: Record<number, string> = { 2: 'ENOENT', 3: 'ENOENT', 5: 'EPERM', 32: 'EBUSY' }

function winError(call: string, file: string, code: number): NodeJS.ErrnoException {
  const err: NodeJS.ErrnoException = new Error(`${call} failed for ${file} (Windows error ${code})`)
  err.code = ERRNO[code] ?? `WIN${code}`
  return err
}

/** The file is a link, a folder or reached through a link or junction: refused. */
export class LinkedFileError extends Error {
  override name = 'LinkedFileError'
}

/** `\\?\C:\x` -> `C:\x`, `\\?\UNC\s\x` -> `\\s\x`. */
function fromFinalPath(p: string): string {
  if (p.startsWith('\\\\?\\UNC\\')) return `\\${p.slice(7)}`
  return p.startsWith('\\\\?\\') ? p.slice(4) : p
}

function withVerifiedHandle<T>(file: string, access: number, use: (h: number, a: Api, size: number) => T): T {
  if (!path.isAbsolute(file)) throw new Error(`${file} is not a full path`)
  const wanted = path.resolve(file)
  const a = load()
  // No FILE_SHARE_WRITE/DELETE: nobody can change, rename or delete it while it is checked and read.
  const h = a.CreateFileW(wanted, access, FILE_SHARE_READ, null, OPEN_EXISTING, FILE_FLAG_OPEN_REPARSE_POINT, 0)
  if (h === INVALID_HANDLE) throw winError('CreateFileW', wanted, a.GetLastError())
  try {
    const tag = new Uint8Array(8)
    if (!a.GetFileInformationByHandleEx(h, FILE_ATTRIBUTE_TAG_INFO, tag, tag.length)) throw winError('GetFileInformationByHandleEx', wanted, a.GetLastError())
    const attrs = new DataView(tag.buffer).getUint32(0, true)
    if (attrs & FILE_ATTRIBUTE_REPARSE_POINT) throw new LinkedFileError(`${wanted} is a link or junction, so the admin helper does not use it`)
    if (attrs & FILE_ATTRIBUTE_DIRECTORY) throw new LinkedFileError(`${wanted} is a folder, not a file`)
    const buf = new Uint16Array(1024)
    const n = a.GetFinalPathNameByHandleW(h, buf, buf.length, 0)
    if (n === 0 || n >= buf.length) throw winError('GetFinalPathNameByHandleW', wanted, a.GetLastError())
    const real = fromFinalPath(String.fromCharCode(...buf.subarray(0, n)))
    if (real.toLowerCase() !== wanted.toLowerCase()) {
      throw new LinkedFileError(`${wanted} is reached through a link or junction (Windows resolves it to ${real}), so the admin helper does not use it`)
    }
    const std = new Uint8Array(24)
    if (!a.GetFileInformationByHandleEx(h, FILE_STANDARD_INFO, std, std.length)) throw winError('GetFileInformationByHandleEx', wanted, a.GetLastError())
    const view = new DataView(std.buffer)
    // A second name (hard link) could make a file the user cannot read look like one in their folder.
    if (view.getUint32(16, true) !== 1) throw new LinkedFileError(`${wanted} has more than one name (a hard link), so the admin helper does not use it`)
    return use(h, a, Number(view.getBigUint64(8, true)))
  } finally {
    a.CloseHandle(h)
  }
}

/** Reads `file` (at most maxBytes) after the checks above; with deleteAfter, deletes that very file. */
export function readFileNoLinks(file: string, maxBytes: number, deleteAfter = false): Buffer {
  return withVerifiedHandle(file, GENERIC_READ | (deleteAfter ? DELETE : 0), (h, a, size) => {
    if (size > maxBytes) throw new Error(`${file} is larger than ${maxBytes} bytes`)
    const data = new Uint8Array(size)
    let done = 0
    while (done < size) {
      const chunk = new Uint8Array(size - done)
      const read = new Uint32Array(1)
      if (!a.ReadFile(h, chunk, chunk.length, read, null)) throw winError('ReadFile', file, a.GetLastError())
      const got = read[0] ?? 0
      if (got === 0) break
      data.set(chunk.subarray(0, got), done)
      done += got
    }
    if (deleteAfter) dispose(h, a, file)
    return Buffer.from(data.buffer, 0, done)
  })
}

/** Deletes `file` after the checks above. Returns its size. */
export function deleteFileNoLinks(file: string): number {
  return withVerifiedHandle(file, DELETE, (h, a, size) => {
    dispose(h, a, file)
    return size
  })
}

function dispose(h: number, a: Api, file: string): void {
  if (!a.SetFileInformationByHandle(h, FILE_DISPOSITION_INFO, new Uint8Array([1]), 1)) throw winError('SetFileInformationByHandle', file, a.GetLastError())
}
