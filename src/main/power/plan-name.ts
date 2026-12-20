/**
 * A power plan's name straight from Windows (powrprof PowerReadFriendlyName, Unicode, read only). powercfg
 * writes names in the console code page, so a name with letters like "ü" or "ş" arrives damaged from it.
 */
import koffi from 'koffi'

type ReadFriendlyName = (root: null, scheme: Buffer, sub: null, setting: null, out: Buffer | null, size: [number]) => number
let read: ReadFriendlyName | null = null

/** A GUID as Windows stores it in memory (the first three parts little-endian). */
export function guidBytes(guid: string): Buffer {
  const b = Buffer.from(guid.replace(/-/g, ''), 'hex')
  if (b.length !== 16) throw new Error(`"${guid}" is not a GUID`)
  b.subarray(0, 4).reverse()
  b.subarray(4, 6).reverse()
  b.subarray(6, 8).reverse()
  return b
}

export function readPlanName(guid: string): string {
  read ??= koffi
    .load('powrprof.dll')
    .func('uint32_t __stdcall PowerReadFriendlyName(void *root, const uint8_t *scheme, void *sub, void *setting, uint8_t *out, _Inout_ uint32_t *size)') as unknown as ReadFriendlyName
  const out = Buffer.alloc(2048)
  const size: [number] = [out.length]
  const code = read(null, guidBytes(guid), null, null, out, size)
  if (code !== 0) throw new Error(`Windows did not give the name of power plan ${guid} (error ${code})`)
  return out.subarray(0, size[0]).toString('utf16le').replace(/\0+$/, '')
}
