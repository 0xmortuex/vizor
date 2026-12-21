/**
 * One text value from HKEY_LOCAL_MACHINE, read only. Unlike reg.exe, whose piped output is in the console's code
 * page, this keeps letters such as "ı", "ş" and "®". Loaded lazily through koffi (see win32.ts).
 */
import koffi from 'koffi'

type RegGetValueW = (key: bigint, subKey: string, value: string, flags: number, type: null, data: Buffer, size: Uint32Array) => number

const HKEY_LOCAL_MACHINE = 0x80000002n
const RRF_RT_REG_SZ = 0x00000002
const ERROR_FILE_NOT_FOUND = 2

let regGetValue: RegGetValueW | null = null

/** The value's text, or null when the key or the value does not exist. Raises for any other failure. */
export function readMachineText(subKey: string, value: string): string | null {
  regGetValue ??= koffi
    .load('advapi32.dll')
    .func('int32_t __stdcall RegGetValueW(uintptr_t key, const char16_t *subKey, const char16_t *value, uint32_t flags, void *type, _Out_ uint8_t *data, _Inout_ uint32_t *size)') as unknown as RegGetValueW
  const data = Buffer.alloc(4096)
  const size = new Uint32Array([data.length])
  const status = regGetValue(HKEY_LOCAL_MACHINE, subKey, value, RRF_RT_REG_SZ, null, data, size)
  if (status === ERROR_FILE_NOT_FOUND) return null
  if (status !== 0) throw new Error(`HKLM\\${subKey}\\${value} could not be read (Windows error ${status})`)
  return data.toString('utf16le', 0, size[0]).replace(/\0+$/, '')
}
