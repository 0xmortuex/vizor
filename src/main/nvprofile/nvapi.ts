/**
 * nvprofile: NVIDIA driver profiles (DRS) through NVAPI, called with koffi like the app's other Win32 calls
 * (src/main/native/win32.ts). Nothing is bundled: nvapi64.dll ships with the NVIDIA driver (System32), and
 * every function is looked up with nvapi_QueryInterface by the id in NVIDIA's NVAPI SDK (MIT,
 * github.com/NVIDIA/nvapi, nvapi_interface.h). Struct layouts and versions follow nvapi.h:
 *   NVDRS_SETTING_V1      12320 bytes, version 0x00013020 (MAKE_NVAPI_VERSION(NVDRS_SETTING_V1, 1))
 *   NVDRS_APPLICATION_V4  20492 bytes, version 0x0004500C
 *   NVDRS_PROFILE_V1       4116 bytes, version 0x00011014
 *
 * readDrs() only reads (the app calls it, unelevated). applyDrs() writes and saves the driver's settings;
 * only the admin helper calls it, with operations the helper checked against the allowed ids first.
 * Loaded lazily so tests and non-Windows tooling never touch it. Kept free of runtime imports other than
 * koffi so it can be tried on its own.
 */
import koffi from 'koffi'
import type { NvApplyResult, NvOp, NvProfileInfo, NvRead, NvScope, NvSettingState, NvState, NvValue } from '../../shared/nvprofile'

/** nvapi_QueryInterface ids (nvapi_interface.h). */
export const NVAPI_FN = {
  Initialize: 0x0150e828,
  GetErrorMessage: 0x6c2d048c,
  DRS_CreateSession: 0x0694d52e,
  DRS_DestroySession: 0xdad9cff8,
  DRS_LoadSettings: 0x375dbd6b,
  DRS_SaveSettings: 0xfcbc7e14,
  DRS_CreateProfile: 0xcc176068,
  DRS_GetCurrentGlobalProfile: 0x617bff9f,
  DRS_GetProfileInfo: 0x61cd6fd6,
  DRS_FindProfileByName: 0x7e4a9a0b,
  DRS_CreateApplication: 0x4347a9de,
  DRS_FindApplicationByName: 0xeee566b2,
  DRS_SetSetting: 0x577dd202,
  DRS_GetSetting: 0x73bf8338,
  DRS_DeleteProfileSetting: 0xe4a26362,
  DRS_GetBaseProfile: 0xda8466a0
} as const

/** NvAPI_Status values used here (nvapi_lite_common.h). */
export const NVAPI_STATUS = {
  OK: 0,
  NVIDIA_DEVICE_NOT_FOUND: -6,
  INVALID_USER_PRIVILEGE: -137,
  SETTING_NOT_FOUND: -160,
  PROFILE_NOT_FOUND: -163,
  PROFILE_NAME_IN_USE: -164,
  EXECUTABLE_NOT_FOUND: -166
} as const

const UNICODE_BYTES = 2048 * 2
const BINARY_BYTES = 4 + 4096

export const SETTING_SIZE = 4 + UNICODE_BYTES + 4 * 5 + BINARY_BYTES * 2
export const SETTING_VER = (SETTING_SIZE | (1 << 16)) >>> 0
const SO = { id: 4100, type: 4104, location: 4108, isCurrentPredefined: 4112, isPredefinedValid: 4116, predefined: 4120, current: 4120 + BINARY_BYTES }

export const APPLICATION_SIZE = 4 + 4 + UNICODE_BYTES * 4 + 4 + UNICODE_BYTES
export const APPLICATION_VER = (APPLICATION_SIZE | (4 << 16)) >>> 0
const AO = { appName: 8 }

export const PROFILE_SIZE = 4 + UNICODE_BYTES + 4 * 4
export const PROFILE_VER = (PROFILE_SIZE | (1 << 16)) >>> 0
const PO = { name: 4, isPredefined: 4104 }

/** NVDRS_SETTING_TYPE */
const TYPE = { DWORD: 0, QWORD: 4 } as const
/** NVDRS_SETTING_LOCATION */
const LOCATION = { CURRENT: 0, GLOBAL: 1, BASE: 2, DEFAULT: 3 } as const

type Handle = unknown

interface Api {
  call: (id: number, ...args: unknown[]) => number
}

let api: Api | null = null

export class NvapiError extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

function load(): Api {
  if (api) return api
  if (process.platform !== 'win32') throw new Error('NVIDIA driver profiles can only be read on Windows')
  let lib: ReturnType<typeof koffi.load>
  try {
    lib = koffi.load('nvapi64.dll')
  } catch (err) {
    throw new Error(`The NVIDIA driver's nvapi64.dll could not be loaded: ${(err as Error).message}`, { cause: err })
  }
  const query = lib.func('void * __cdecl nvapi_QueryInterface(uint32_t id)') as (id: number) => unknown
  const protos: Record<number, unknown> = {
    [NVAPI_FN.Initialize]: koffi.proto('int __cdecl VizorNvInitialize()'),
    [NVAPI_FN.GetErrorMessage]: koffi.proto('int __cdecl VizorNvGetErrorMessage(int status, _Out_ uint8_t *text)'),
    [NVAPI_FN.DRS_CreateSession]: koffi.proto('int __cdecl VizorNvCreateSession(_Out_ void **session)'),
    [NVAPI_FN.DRS_DestroySession]: koffi.proto('int __cdecl VizorNvDestroySession(void *session)'),
    [NVAPI_FN.DRS_LoadSettings]: koffi.proto('int __cdecl VizorNvLoadSettings(void *session)'),
    [NVAPI_FN.DRS_SaveSettings]: koffi.proto('int __cdecl VizorNvSaveSettings(void *session)'),
    [NVAPI_FN.DRS_CreateProfile]: koffi.proto('int __cdecl VizorNvCreateProfile(void *session, _Inout_ uint8_t *info, _Out_ void **profile)'),
    [NVAPI_FN.DRS_GetCurrentGlobalProfile]: koffi.proto('int __cdecl VizorNvGetCurrentGlobalProfile(void *session, _Out_ void **profile)'),
    [NVAPI_FN.DRS_GetBaseProfile]: koffi.proto('int __cdecl VizorNvGetBaseProfile(void *session, _Out_ void **profile)'),
    [NVAPI_FN.DRS_GetProfileInfo]: koffi.proto('int __cdecl VizorNvGetProfileInfo(void *session, void *profile, _Inout_ uint8_t *info)'),
    [NVAPI_FN.DRS_FindProfileByName]: koffi.proto('int __cdecl VizorNvFindProfileByName(void *session, uint8_t *name, _Out_ void **profile)'),
    [NVAPI_FN.DRS_CreateApplication]: koffi.proto('int __cdecl VizorNvCreateApplication(void *session, void *profile, _Inout_ uint8_t *app)'),
    [NVAPI_FN.DRS_FindApplicationByName]: koffi.proto('int __cdecl VizorNvFindApplicationByName(void *session, uint8_t *name, _Out_ void **profile, _Inout_ uint8_t *app)'),
    [NVAPI_FN.DRS_SetSetting]: koffi.proto('int __cdecl VizorNvSetSetting(void *session, void *profile, _Inout_ uint8_t *setting)'),
    [NVAPI_FN.DRS_GetSetting]: koffi.proto('int __cdecl VizorNvGetSetting(void *session, void *profile, uint32_t id, _Inout_ uint8_t *setting)'),
    [NVAPI_FN.DRS_DeleteProfileSetting]: koffi.proto('int __cdecl VizorNvDeleteProfileSetting(void *session, void *profile, uint32_t id)')
  }
  const pointers = new Map<number, unknown>()
  const call = (id: number, ...args: unknown[]): number => {
    let ptr = pointers.get(id)
    if (ptr === undefined) {
      ptr = query(id)
      if (!ptr) throw new Error(`This NVIDIA driver does not offer NVAPI function 0x${id.toString(16)}`)
      pointers.set(id, ptr)
    }
    return (koffi.call as unknown as (p: unknown, t: unknown, ...a: unknown[]) => number)(ptr, protos[id], ...args)
  }
  const status = call(NVAPI_FN.Initialize)
  const loaded: Api = { call }
  if (status !== NVAPI_STATUS.OK) throw new NvapiError(`NVAPI could not start: ${describe(loaded, status)}`, status)
  api = loaded
  return api
}

function describe(a: Api, status: number): string {
  const text = Buffer.alloc(64)
  try {
    if (a.call(NVAPI_FN.GetErrorMessage, status, text) === NVAPI_STATUS.OK) {
      const s = text.toString('latin1').replace(/\0.*$/s, '').trim()
      if (s !== '') return `${s} (${status})`
    }
  } catch {
    // The message is only a nicer wording; the status number below is always given.
  }
  return `NVAPI status ${status}`
}

function check(a: Api, what: string, status: number): void {
  if (status === NVAPI_STATUS.OK) return
  const hint = status === NVAPI_STATUS.INVALID_USER_PRIVILEGE ? ' (the NVIDIA driver wants administrator rights for this)' : ''
  throw new NvapiError(`${what} failed: ${describe(a, status)}${hint}`, status)
}

function wide(text: string, bytes = UNICODE_BYTES): Buffer {
  const b = Buffer.alloc(bytes)
  if ((text.length + 1) * 2 > bytes) throw new Error(`"${text}" is too long for NVAPI`)
  b.write(text, 0, 'utf16le')
  return b
}

function readWide(b: Buffer, offset: number): string {
  const s = b.toString('utf16le', offset, offset + UNICODE_BYTES)
  const end = s.indexOf('\0')
  return end < 0 ? s : s.slice(0, end)
}

function decode(b: Buffer, offset: number, type: number): NvValue {
  if (type === TYPE.DWORD) return { type: 'dword', value: b.readUInt32LE(offset) }
  if (type === TYPE.QWORD) {
    const v = b.readBigUInt64LE(offset)
    return v <= BigInt(Number.MAX_SAFE_INTEGER) ? { type: 'qword', value: Number(v) } : { type: 'other', typeCode: type }
  }
  return { type: 'other', typeCode: type }
}

interface RawSetting {
  location: number
  isCurrentPredefined: boolean
  predefined: NvValue | null
  current: NvValue
}

function withSession<T>(a: Api, fn: (session: Handle) => T): T {
  const out: unknown[] = [null]
  check(a, 'Opening the NVIDIA settings', a.call(NVAPI_FN.DRS_CreateSession, out))
  const session = out[0]
  try {
    check(a, 'Loading the NVIDIA settings', a.call(NVAPI_FN.DRS_LoadSettings, session))
    return fn(session)
  } finally {
    a.call(NVAPI_FN.DRS_DestroySession, session)
  }
}

function profileOut(a: Api, what: string, id: number, ...args: unknown[]): Handle {
  const out: unknown[] = [null]
  check(a, what, a.call(id, ...args, out))
  return out[0]
}

function profileInfo(a: Api, session: Handle, profile: Handle): NvProfileInfo {
  const b = Buffer.alloc(PROFILE_SIZE)
  b.writeUInt32LE(PROFILE_VER, 0)
  check(a, 'Reading the profile', a.call(NVAPI_FN.DRS_GetProfileInfo, session, profile, b))
  return { name: readWide(b, PO.name), predefined: b.readUInt32LE(PO.isPredefined) !== 0 }
}

/** The game's profile, or null when the driver has none for this .exe. */
function findApp(a: Api, session: Handle, exe: string): Handle | null {
  const app = Buffer.alloc(APPLICATION_SIZE)
  app.writeUInt32LE(APPLICATION_VER, 0)
  const out: unknown[] = [null]
  const status = a.call(NVAPI_FN.DRS_FindApplicationByName, session, wide(exe), out, app)
  if (status === NVAPI_STATUS.EXECUTABLE_NOT_FOUND) return null
  check(a, `Finding the profile of ${exe}`, status)
  return out[0]
}

function getRaw(a: Api, session: Handle, profile: Handle, id: number): RawSetting | null {
  const b = Buffer.alloc(SETTING_SIZE)
  b.writeUInt32LE(SETTING_VER, 0)
  const status = a.call(NVAPI_FN.DRS_GetSetting, session, profile, id, b)
  if (status === NVAPI_STATUS.SETTING_NOT_FOUND) return null
  check(a, `Reading setting 0x${id.toString(16)}`, status)
  const type = b.readUInt32LE(SO.type)
  return {
    location: b.readUInt32LE(SO.location),
    isCurrentPredefined: b.readUInt32LE(SO.isCurrentPredefined) !== 0,
    predefined: b.readUInt32LE(SO.isPredefinedValid) !== 0 ? decode(b, SO.predefined, type) : null,
    current: decode(b, SO.current, type)
  }
}

const FROM: Record<number, 'global' | 'base' | 'default'> = { [LOCATION.GLOBAL]: 'global', [LOCATION.BASE]: 'base', [LOCATION.DEFAULT]: 'default' }

/** One setting as the profile holds it. `profile` null: the game has no profile, so the global value is what applies. */
function stateOf(a: Api, session: Handle, scope: NvScope, profile: Handle | null, id: number): NvState {
  // GetSetting on a game's profile only finds what that profile holds; what it inherits is read from the global profile.
  const inherited = (): NvState => {
    if (scope === 'base') return { kind: 'absent', inherited: null, from: null }
    const raw = getRaw(a, session, profileOut(a, 'Finding the global profile', NVAPI_FN.DRS_GetCurrentGlobalProfile, session), id)
    return { kind: 'absent', inherited: raw ? raw.current : null, from: raw ? 'global' : null }
  }
  if (profile === null) return inherited()
  const raw = getRaw(a, session, profile, id)
  if (raw === null) return inherited()
  const own = raw.location === LOCATION.CURRENT || (scope === 'base' && raw.location === LOCATION.BASE)
  if (!own) return { kind: 'absent', inherited: raw.current, from: FROM[raw.location] ?? null }
  if (raw.isCurrentPredefined) return { kind: 'predefined', value: raw.current }
  return { kind: 'user', value: raw.current, predefined: raw.predefined }
}

function targetOf(a: Api, session: Handle, scope: NvScope, exe: string): Handle | null {
  return scope === 'base' ? profileOut(a, 'Finding the Base Profile', NVAPI_FN.DRS_GetBaseProfile, session) : findApp(a, session, exe)
}

function readIn(a: Api, session: Handle, exe: string, scope: NvScope, ids: readonly number[]): NvRead {
  const target = targetOf(a, session, scope, exe)
  const states: NvSettingState[] = ids.map((id) => ({ id, state: stateOf(a, session, scope, target, id) }))
  return { profile: target === null ? null : profileInfo(a, session, target), states }
}

/** Reads the settings of one game's profile and of the Base Profile in one session (loading the settings is the slow part). Read only. */
export function readDrs(exe: string, parts: readonly { scope: NvScope; ids: readonly number[] }[]): NvRead[] {
  const a = load()
  return withSession(a, (session) => parts.map((p) => readIn(a, session, exe, p.scope, p.ids)))
}

/** The name of the profile Vizor creates for a game the driver has no profile for. */
export function vizorProfileName(exe: string): string {
  return `Vizor - ${exe}`
}

/**
 * Writes the operations to one game's profile (or the Base Profile) and saves. Creates a user profile with
 * the game's .exe when the driver has none and something is to be set. Never deletes a profile. Returns
 * the settings as read back in a new session.
 */
export function applyDrs(exe: string, scope: NvScope, ops: readonly NvOp[]): NvApplyResult {
  const a = load()
  const ids = ops.map((o) => o.id)
  let created = false
  withSession(a, (session) => {
    let target = targetOf(a, session, scope, exe)
    if (target === null) {
      if (ops.every((o) => o.op === 'delete')) return
      target = createAppProfile(a, session, exe)
      created = true
    }
    for (const op of ops) {
      if (op.op === 'delete') {
        const status = a.call(NVAPI_FN.DRS_DeleteProfileSetting, session, target, op.id)
        if (status !== NVAPI_STATUS.SETTING_NOT_FOUND) check(a, `Removing setting 0x${op.id.toString(16)}`, status)
        continue
      }
      const b = Buffer.alloc(SETTING_SIZE)
      b.writeUInt32LE(SETTING_VER, 0)
      b.writeUInt32LE(op.id, SO.id)
      if (op.type === 'dword') {
        b.writeUInt32LE(TYPE.DWORD, SO.type)
        b.writeUInt32LE(op.value, SO.current)
      } else {
        b.writeUInt32LE(TYPE.QWORD, SO.type)
        b.writeBigUInt64LE(BigInt(op.value), SO.current)
      }
      check(a, `Setting 0x${op.id.toString(16)}`, a.call(NVAPI_FN.DRS_SetSetting, session, target, b))
    }
    check(a, 'Saving the NVIDIA settings', a.call(NVAPI_FN.DRS_SaveSettings, session))
  })
  return { ...withSession(a, (session) => readIn(a, session, exe, scope, ids)), created }
}

function createAppProfile(a: Api, session: Handle, exe: string): Handle {
  const name = vizorProfileName(exe)
  const info = Buffer.alloc(PROFILE_SIZE)
  info.writeUInt32LE(PROFILE_VER, 0)
  wide(name).copy(info, PO.name)
  const out: unknown[] = [null]
  const status = a.call(NVAPI_FN.DRS_CreateProfile, session, info, out)
  let profile: Handle
  if (status === NVAPI_STATUS.PROFILE_NAME_IN_USE) {
    // Left from an earlier change (Vizor never deletes profiles): use it again, but only if it is a user profile.
    profile = profileOut(a, `Finding the profile "${name}"`, NVAPI_FN.DRS_FindProfileByName, session, wide(name))
    if (profileInfo(a, session, profile).predefined) throw new Error(`The NVIDIA profile "${name}" is one of NVIDIA's own; Vizor will not add ${exe} to it`)
  } else {
    check(a, `Creating the profile "${name}"`, status)
    profile = out[0]
  }
  const app = Buffer.alloc(APPLICATION_SIZE)
  app.writeUInt32LE(APPLICATION_VER, 0)
  wide(exe).copy(app, AO.appName)
  check(a, `Adding ${exe} to the profile "${name}"`, a.call(NVAPI_FN.DRS_CreateApplication, session, profile, app))
  return profile
}
