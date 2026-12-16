/**
 * startfail: "Why won't my game start?" (plan I, Start A). When a game's session ends within 20 s of its
 * start, or Windows showed its "X.dll was not found" popup for the game (System log, Application Popup 26),
 * main reads the game's .exe import table (src/main/sessions/startfail-reader.ts) and looks for the DLLs it
 * needs that are not on the PC. Known ones are named by the Microsoft package that installs them; Vizor only
 * opens Microsoft's own download page and never downloads or runs anything itself. Nothing missing = nothing
 * said (a crash at start has other causes).
 *
 * Everything that decides anything is a pure function here: the PE import parser, the DLL -> package map,
 * the quick-exit rule and the popup match.
 */
import { z } from 'zod'
import type { Translate } from './i18n'
import type { SessionRecord } from './sessions'

/** A session shorter than this that ended because the game exited is checked. */
export const QUICK_EXIT_MS = 20_000
/**
 * Sessions up to this long are looked up for the missing-DLL popup (the game stays open while the popup is
 * on screen). shortcut: a popup left open longer than 5 min is not looked for, upgrade if real reports show one.
 */
export const POPUP_WINDOW_MS = 5 * 60_000

export const RUNTIMES = ['vc2015', 'vc2013', 'vc2012', 'vc2010', 'directx'] as const
export type Runtime = (typeof RUNTIMES)[number]
export type Bits = 32 | 64

export const startFailSchema = z
  .object({
    /** When the check ran. */
    at: z.iso.datetime(),
    /** The game program's bitness, from its PE header. */
    bits: z.union([z.literal(32), z.literal(64)]),
    /** The DLLs it needs that are not on the PC, with the Microsoft package that installs each (null: Vizor does not know). */
    missing: z
      .array(z.object({ dll: z.string().min(1).max(260), runtime: z.enum(RUNTIMES).nullable() }).strict())
      .min(1)
      .max(32)
  })
  .strict()
export type StartFailInfo = z.infer<typeof startFailSchema>

/** Whether a finished session is looked at: 'quick' (checked), 'popup' (checked only if Windows showed the popup), or null. */
export function startFailTrigger(rec: Pick<SessionRecord, 'endReason' | 'durationMs' | 'clockWarning'>): 'quick' | 'popup' | null {
  if (rec.endReason !== 'game-exited' || rec.clockWarning) return null
  if (rec.durationMs < QUICK_EXIT_MS) return 'quick'
  return rec.durationMs < POPUP_WINDOW_MS ? 'popup' : null
}

// ---- the PE import table ----------------------------------------------------------------------------

/** Reads `length` bytes at `offset` of the file (fewer at its end). */
export type ReadAt = (offset: number, length: number) => Uint8Array

export interface PeImports {
  bits: Bits
  /** The imported DLL names as written in the file. */
  dlls: string[]
  /** The delay-loaded DLL names (loaded on first use, so some are optional). */
  delayed: string[]
}

const MAX_SECTIONS = 96
const MAX_IMPORTS = 512

function view(read: ReadAt, offset: number, length: number, what: string): DataView {
  const b = read(offset, length)
  if (b.length < length) throw new Error(`not a Windows program: the ${what} is cut short`)
  return new DataView(b.buffer, b.byteOffset, b.byteLength)
}

/** The imported DLLs of a Windows program and whether it is 32- or 64-bit. Raises on anything that is not an x86/x64 PE. */
export function readPeImports(read: ReadAt): PeImports {
  const dos = view(read, 0, 64, 'DOS header')
  if (dos.getUint16(0, true) !== 0x5a4d) throw new Error('not a Windows program (no MZ header)')
  const pe = dos.getUint32(0x3c, true)
  const coff = view(read, pe, 24, 'PE header')
  if (coff.getUint32(0, true) !== 0x00004550) throw new Error('not a Windows program (no PE signature)')
  const machine = coff.getUint16(4, true)
  const bits: Bits | null = machine === 0x14c ? 32 : machine === 0x8664 ? 64 : null
  if (bits === null) throw new Error(`only x86 and x64 programs can be checked (machine 0x${machine.toString(16)})`)
  const sections = coff.getUint16(6, true)
  const optSize = coff.getUint16(20, true)
  if (sections > MAX_SECTIONS) throw new Error(`not a Windows program: ${sections} sections`)
  const optAt = pe + 24
  const opt = view(read, optAt, optSize, 'optional header')
  const magic = opt.getUint16(0, true)
  if (magic !== (bits === 64 ? 0x20b : 0x10b)) throw new Error(`not a Windows program: optional header 0x${magic.toString(16)} for ${bits}-bit`)
  const countAt = bits === 64 ? 108 : 92
  const dirCount = opt.getUint32(countAt, true)
  const dirRva = (i: number): number => (dirCount > i && countAt + 4 + i * 8 + 4 <= optSize ? opt.getUint32(countAt + 4 + i * 8, true) : 0)
  const importRva = dirRva(1) // data directory 1: imports
  const delayRva = dirRva(13) // data directory 13: delay-loaded imports
  if (importRva === 0 && delayRva === 0) return { bits, dlls: [], delayed: [] }

  const table = view(read, optAt + optSize, sections * 40, 'section table')
  const toOffset = (rva: number): number => {
    for (let i = 0; i < sections; i++) {
      const va = table.getUint32(i * 40 + 12, true)
      const size = Math.max(table.getUint32(i * 40 + 8, true), table.getUint32(i * 40 + 16, true))
      if (rva >= va && rva < va + size) {
        // only bytes the file really holds: past the section's raw data is memory-only (zeros), not file data
        if (rva - va >= table.getUint32(i * 40 + 16, true)) throw new Error(`not a Windows program: address 0x${rva.toString(16)} is not in the file`)
        return rva - va + table.getUint32(i * 40 + 20, true)
      }
    }
    throw new Error(`not a Windows program: address 0x${rva.toString(16)} is in no section`)
  }
  const name = (rva: number): string => {
    const b = read(toOffset(rva), 260)
    const end = b.indexOf(0)
    if (end <= 0) throw new Error('not a Windows program: an imported DLL has no name')
    const n = String.fromCharCode(...b.subarray(0, end))
    // a plain file name only: never a path that could lead the search out of the folders it looks in
    if (!/^[\w.+-]+$/.test(n) || /^\.+$/.test(n)) throw new Error('not a Windows program: an imported DLL name is not a file name')
    return n
  }

  const dlls: string[] = []
  if (importRva !== 0) {
    const at = toOffset(importRva)
    for (let i = 0; ; i++) {
      if (i >= MAX_IMPORTS) throw new Error(`not a Windows program: over ${MAX_IMPORTS} imported DLLs`)
      const d = view(read, at + i * 20, 20, 'import table')
      const nameRva = d.getUint32(12, true)
      if (nameRva === 0) break
      dlls.push(name(nameRva))
    }
  }
  const delayed: string[] = []
  if (delayRva !== 0) {
    const at = toOffset(delayRva)
    for (let i = 0; ; i++) {
      if (i >= MAX_IMPORTS) throw new Error(`not a Windows program: over ${MAX_IMPORTS} delay-loaded DLLs`)
      const d = view(read, at + i * 32, 32, 'delay import table')
      const nameRva = d.getUint32(4, true)
      if (nameRva === 0) break
      // shortcut: old-style entries (attribute bit 0 clear) hold addresses, not RVAs, and are skipped; upgrade if a game built before VC 7 shows up
      if ((d.getUint32(0, true) & 1) === 1) delayed.push(name(nameRva))
    }
  }
  return { bits, dlls, delayed }
}

// ---- which DLL comes from which Microsoft package ---------------------------------------------------

const RUNTIME_DLLS: readonly [RegExp, Runtime][] = [
  [/^(vcruntime140(_1)?|msvcp140(_\d|_atomic_wait|_codecvt_ids)?|concrt140|vccorlib140|vcomp140|vcamp140|mfc140u?|mfcm140u?)\.dll$/, 'vc2015'],
  [/^(msvcr120|msvcp120|vccorlib120|vcomp120|vcamp120|mfc120u?|mfcm120u?)\.dll$/, 'vc2013'],
  [/^(msvcr110|msvcp110|vccorlib110|vcomp110|vcamp110|mfc110u?|mfcm110u?)\.dll$/, 'vc2012'],
  [/^(msvcr100|msvcp100|vcomp100|mfc100u?|mfcm100u?)\.dll$/, 'vc2010'],
  [/^(d3dx9_\d\d|d3dx10(_\d\d)?|d3dx11_4[23]|d3dcompiler_(3[3-9]|4[0-3])|d3dcsx_4[23]|xinput1_[123]|xaudio2_[0-7]|x3daudio1_[0-7]|xapofx1_[0-5]|xactengine[23]_\d)\.dll$/, 'directx']
]

/** The Microsoft package that installs this DLL, or null when Vizor does not know one. */
export function runtimeFor(dll: string): Runtime | null {
  const n = dll.toLowerCase()
  for (const [re, r] of RUNTIME_DLLS) if (re.test(n)) return r
  return null
}

/**
 * Names that are never looked for as files: API sets (Windows resolves them itself), and the 2005/2008 C
 * runtimes, which live in WinSxS. shortcut: 2005/2008 runtimes are not checked, upgrade by reading the
 * exe's manifest and WinSxS if a game needing them shows up.
 */
export function isResolvedByWindows(dll: string): boolean {
  return /^(api-ms-|ext-ms-)/i.test(dll) || /^(msvc[rp](80|90)|mfc(80|90)u?|atl(80|90))\.dll$/i.test(dll)
}

const VC_LEARN = 'https://learn.microsoft.com/cpp/windows/latest-supported-vc-redist'

/** Microsoft's own download for the package (the installer for this bitness where Microsoft has a direct link). */
export function runtimeUrl(r: Runtime, bits: Bits): string {
  if (r === 'vc2015') return `https://aka.ms/vs/17/release/vc_redist.${bits === 64 ? 'x64' : 'x86'}.exe`
  if (r === 'directx') return 'https://www.microsoft.com/download/details.aspx?id=35'
  // shortcut: the older Visual C++ packages open Microsoft's list page, not a direct link; upgrade if owners ask for one click.
  return VC_LEARN
}

/** The packages to install, each once, in the order the DLLs were found. */
export function runtimesOf(info: StartFailInfo): Runtime[] {
  const out: Runtime[] = []
  for (const m of info.missing) if (m.runtime && !out.includes(m.runtime)) out.push(m.runtime)
  return out
}

/** The DLLs Vizor knows no installer for. */
export function unknownDlls(info: StartFailInfo): string[] {
  return info.missing.filter((m) => m.runtime === null).map((m) => m.dll)
}

/** "Visual C++ 2015–2022 (32-bit)", "DirectX End-User Runtime". */
export function runtimeName(t: Translate, r: Runtime, bits: Bits): string {
  return r === 'directx' ? t('sessions.startfail.pkg.directx') : t(`sessions.startfail.pkg.${r}`, { bits })
}

/** What is missing, in one line: the packages by name, then unknown files by file name. */
export function missingText(t: Translate, info: StartFailInfo): string {
  return [...runtimesOf(info).map((r) => runtimeName(t, r, info.bits)), ...unknownDlls(info)].join(', ')
}

// ---- the Windows popup ---------------------------------------------------------------------------------

/** One Application Popup event (System log, id 26) as the reader returns it. */
export interface RawPopupEvent {
  at: string
  /** Its properties as text: 0 the caption ("game.exe - System Error"), 1 the message. */
  props: string[]
}

/**
 * The DLL names Windows' popup named for `exe` (the message is in the PC's language; the file names are not),
 * or null when no popup was about this program's missing DLL.
 */
export function popupDlls(events: readonly RawPopupEvent[], exe: string, from: number, to: number): string[] | null {
  const want = exe.toLowerCase()
  let found: string[] | null = null
  for (const e of events) {
    const [caption = '', message = ''] = e.props
    const at = Date.parse(e.at)
    if (!(at >= from && at <= to)) continue
    const c = caption.toLowerCase()
    // the caption is "<exe> - <title>": the exe name must end where the caption's name does (not game.exe.backup)
    if (c !== want && !c.startsWith(`${want} `)) continue
    const names = [...message.matchAll(/([\w.+-]+\.dll)\b/gi)].map((m) => (m[1] as string).toLowerCase())
    if (names.length === 0) continue
    found = [...new Set([...(found ?? []), ...names])]
  }
  return found
}
