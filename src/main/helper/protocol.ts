/**
 * The admin helper's wire protocol: newline-delimited JSON over a named pipe.
 * The app is the pipe server; the elevated helper is the client.
 * The helper accepts ONLY the commands in helperCommandSchema; each one is a
 * strict object, so unknown commands and unknown fields are rejected.
 */
import { z } from 'zod'
import type { FpsCaptureStats, FpsTestRaw } from '../../shared/fps-diag'
import type { MftBigFile, MftDir } from '../../shared/space-mft'
import { FILE_TYPE_IDS } from '../../shared/tools'
import { idSchema, ipv4Schema } from '../../shared/schemas'
import { GUID_RE } from '../power/powercfg'
import { priorityLevels } from '../boost/executor'
// boost2: begin
import { POWER_SETTINGS, powerSettingKeySchema } from '../../shared/boost2'
// boost2: end
// devwatch: begin
import { usbInstanceIdSchema } from '../../shared/devwatch'
// devwatch: end
import type { DoState } from '../../shared/dlpause' // dlpause
import { PRESENT_MODE_MAX_LENGTH, type ModeRun } from '../../shared/present-mode' // latbadge
// msimode: begin
import { DWORD_MAX as MSI_DWORD_MAX, pciInstanceIdSchema, type MsiValue, type RestorePointResult } from '../../shared/msimode'
// msimode: end
import type { SchedState } from '../../shared/schedab' // schedab
import { cpuWriteSchema } from '../../shared/corepark' // corepark
import { nvApplyCommandFields, opsProblem, type NvApplyResult } from '../../shared/nvprofile' // nvprofile
import { capPercentSchema } from '../../shared/cpulimit' // cpulimit
import { exeNameSchema } from '../../shared/schemas' // cpulimit
import type { PoolAssign } from '../cpulimit/jobs' // cpulimit
import { dpcSecondsSchema, type DpcRaw } from '../../shared/dpcdoc' // dpcdoc
import { HELPER_DELETE_CHUNK, HELPER_PATH_MAX, type HelperDeleteRow } from '../tools/cleaner' // shadercache

/** Lines longer than this close the connection. */
export const MAX_LINE_BYTES = 64 * 1024

const pidSchema = z.number().int().min(5).max(0x7fffffff)
const ifIndexSchema = z.number().int().positive().max(100000)
const jobSchema = z.number().int().positive().max(0x7fffffff)

export const helperCommandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello') }).strict(),
  z.object({ type: z.literal('winws.start'), args: z.array(z.string().max(300)).min(1).max(60) }).strict(),
  z.object({ type: z.literal('winws.stop') }).strict(),
  z.object({ type: z.literal('winws.status') }).strict(),
  z.object({ type: z.literal('power.setActive'), guid: z.string().regex(GUID_RE) }).strict(),
  z.object({ type: z.literal('process.setPriority'), pid: pidSchema, level: z.enum(priorityLevels) }).strict(),
  z.object({ type: z.literal('dns.set'), interfaceIndex: ifIndexSchema, servers: z.array(ipv4Schema).min(1).max(4) }).strict(),
  z.object({ type: z.literal('dns.reset'), interfaceIndex: ifIndexSchema }).strict(),
  z.object({ type: z.literal('fps.start'), pid: pidSchema }).strict(),
  z.object({ type: z.literal('fps.stop') }).strict(),
  // A bounded test capture of one running program (fixed length, own trace session). The program name is read by the helper from the PID.
  z.object({ type: z.literal('fps.test'), pid: pidSchema }).strict(),
  // boost2: begin (advanced boost: fixed, typed commands; the power setting is a name from a table, never a GUID from the app)
  z
    .object({ type: z.literal('process.setThrottling'), pid: pidSchema, controlMask: z.number().int().min(0).max(7), stateMask: z.number().int().min(0).max(7) })
    .strict()
    .refine((c) => (c.stateMask & ~c.controlMask) === 0, { message: 'stateMask may only use bits that controlMask sets' }),
  z.object({ type: z.literal('process.setCpuSets'), pid: pidSchema, ids: z.array(z.number().int().min(0).max(4096)).max(256) }).strict(),
  z
    .object({ type: z.literal('power.setSetting'), scheme: z.string().regex(GUID_RE), setting: powerSettingKeySchema, value: z.number().int().min(0).max(100) })
    .strict()
    .refine((c) => POWER_SETTINGS[c.setting].allowed.includes(c.value), { message: 'value is not allowed for this power setting' }),
  // boost2: end
  // zapret: begin
  z.object({ type: z.literal('bypass.autostart.enable'), profileId: idSchema }).strict(),
  z.object({ type: z.literal('bypass.autostart.disable') }).strict(),
  // zapret: end
  // diskindex: begin (read-only: the helper reads one drive's NTFS file table and sends the per-folder totals back as events)
  z.object({ type: z.literal('space.mft'), job: jobSchema, drive: z.string().regex(/^[A-Za-z]$/) }).strict(),
  z.object({ type: z.literal('space.cancel'), job: jobSchema }).strict(),
  // diskindex: end
  // devwatch: begin (one setting of one USB device: "allow the computer to turn off this device to save power". The id must be a USB device instance id; the helper checks it again and only runs buildUsbPowerSetScript)
  z.object({ type: z.literal('usbpower.set'), instanceId: usbInstanceIdSchema, allowPowerOff: z.boolean() }).strict(),
  // devwatch: end
  // dlpause: begin (ONE registry value: DOMaxBackgroundDownloadBandwidth under the Delivery Optimization policy key; value null = remove it, removeEmptyKey = remove the key when empty. The helper only runs buildDoSetScript)
  z.object({ type: z.literal('dlpause.doSet'), value: z.number().int().min(0).max(4294967295).nullable(), removeEmptyKey: z.boolean() }).strict(),
  // dlpause: end
  // msimode: begin (ONE value, MSISupported, of ONE PCI device; null = delete it. The helper checks the id again and only runs buildSetScript, which never creates the key and refuses storage controllers. restorePoint: no fields, a fixed description)
  z.object({ type: z.literal('msimode.set'), instanceId: pciInstanceIdSchema, value: z.number().int().min(0).max(MSI_DWORD_MAX).nullable() }).strict(),
  z.object({ type: z.literal('msimode.restorePoint') }).strict(),
  // msimode: end
  // schedab: begin (ONE registry value: Win32PrioritySeparation under the HKLM PriorityControl key; value null = remove it (only to put back a PC that had none). The helper only runs buildSchedSetScript)
  z.object({ type: z.literal('sched.set'), value: z.number().int().min(0).max(4294967295).nullable() }).strict(),
  // schedab: end
  // corepark: begin (the processor settings of one power plan: setting keys from a fixed table, never a GUID from the app; then the plan in use is re-applied)
  z.object({ type: z.literal('corepark.set'), scheme: z.string().regex(GUID_RE), values: z.array(cpuWriteSchema).min(1).max(10) }).strict(),
  // corepark: end
  // cpulimit: begin (a CPU cap through a job object for ONE process of ONE named program, which the helper checks; release: the helper's own jobs, of one program or all)
  z.object({ type: z.literal('cpulimit.assign'), exe: exeNameSchema, percent: capPercentSchema, pid: pidSchema }).strict(),
  z.object({ type: z.literal('cpulimit.release'), exe: exeNameSchema.nullable() }).strict(),
  // cpulimit: end
  // oldapp: begin (no fields: deletes ONLY the scheduled task named exactly "Game Control Center Helper", the pre-rename helper task)
  z.object({ type: z.literal('legacy.helperTask.delete') }).strict(),
  // oldapp: end
  // micdoc: begin (no fields: restarts ONLY the Windows audio services AudioEndpointBuilder and Audiosrv, with a fixed script)
  z.object({ type: z.literal('audio.restartServices') }).strict(),
  // micdoc: end
  // nvprofile: begin (NVIDIA driver profile settings of one game, or the Base Profile: only the ids listed in src/shared/nvprofile.ts, each once; checked here and again by the helper)
  z
    .object({ type: z.literal('nvprofile.apply'), ...nvApplyCommandFields })
    .strict()
    .refine((c) => opsProblem(c.scope, c.ops) === null, { message: 'a setting Vizor may not change, or one listed twice' }),
  // nvprofile: end
  // dpcdoc: begin (Vizor's own WPR instance with a fixed profile: only the length comes from the app, 30 or 60 seconds; stop reads and deletes the trace)
  z.object({ type: z.literal('dpcdoc.start'), seconds: dpcSecondsSchema }).strict(),
  z.object({ type: z.literal('dpcdoc.stop') }).strict(),
  z.object({ type: z.literal('dpcdoc.cancel') }).strict(),
  // dpcdoc: end
  // shadercache: begin (files the app's scan listed in NV_Cache; the helper deletes ONLY plain files directly inside its own fixed NV_Cache folder, each re-checked against its allow-list)
  z.object({ type: z.literal('cleaner.nvCacheDelete'), paths: z.array(z.string().min(1).max(HELPER_PATH_MAX)).min(1).max(HELPER_DELETE_CHUNK) }).strict(),
  // shadercache: end
])
export type HelperCommand = z.infer<typeof helperCommandSchema>
export type HelperCommandType = HelperCommand['type']

export interface WinwsStatus {
  running: boolean
  pid: number | null
  startedAt: string | null
}

export interface HelloResult {
  elevated: boolean
  /** The Zapret folder pinned in the helper task; null when the helper was set up without Zapret. */
  zapretDir: string | null
  /** Where the PresentMon.exe shipped with the app is (it is verified and copied on the first FPS capture), null when missing. */
  presentMon: string | null
  pid: number
}

export interface HelperResults {
  hello: HelloResult
  'winws.start': { pid: number }
  'winws.stop': { stopped: boolean }
  'winws.status': WinwsStatus
  'power.setActive': Record<string, never>
  'process.setPriority': Record<string, never>
  'dns.set': Record<string, never>
  'dns.reset': Record<string, never>
  /** `cancelled`: a stop or a newer start arrived while it was being verified; nothing was started. */
  'fps.start': { pid: number; exe: string; cancelled?: true }
  'fps.stop': { stopped: boolean }
  'fps.test': FpsTestRaw
  // boost2: begin
  'process.setThrottling': Record<string, never>
  'process.setCpuSets': Record<string, never>
  'power.setSetting': Record<string, never>
  // boost2: end
  // zapret: begin
  'bypass.autostart.enable': { taskName: string; profileId: string }
  'bypass.autostart.disable': { removed: boolean }
  // zapret: end
  // diskindex: begin
  'space.mft': { records: number; files: number; dirs: number; elapsedMs: number }
  'space.cancel': { cancelled: boolean }
  // diskindex: end
  // devwatch: begin
  /** The setting before and as read back after. */
  'usbpower.set': { before: boolean; after: boolean }
  // devwatch: end
  // dlpause: begin
  /** The value before and as read back after. */
  'dlpause.doSet': { before: DoState; after: DoState }
  // dlpause: end
  // msimode: begin
  /** The value before and as read back after. */
  'msimode.set': { before: MsiValue; after: MsiValue }
  'msimode.restorePoint': RestorePointResult
  // msimode: end
  // schedab: begin
  /** The value before and as read back after. */
  'sched.set': { before: SchedState; after: SchedState }
  // schedab: end
  'corepark.set': Record<string, never> // corepark
  // cpulimit: begin
  'cpulimit.assign': PoolAssign
  'cpulimit.release': { problems: string[] }
  // cpulimit: end
  // oldapp: begin
  'legacy.helperTask.delete': { removed: boolean }
  // oldapp: end
  // micdoc: begin
  'audio.restartServices': import('../micdoc/audio-services').AudioRestartResult
  // micdoc: end
  // nvprofile: begin
  /** The settings as read back in a new session after saving, and whether a "Vizor - <exe>" profile was created. */
  'nvprofile.apply': NvApplyResult
  // nvprofile: end
  // dpcdoc: begin
  'dpcdoc.start': { startedAt: number }
  /** The per-driver DPC/ISR summary of the trace (the trace file itself is already deleted). */
  'dpcdoc.stop': DpcRaw
  'dpcdoc.cancel': { cancelled: boolean }
  // dpcdoc: end
  'cleaner.nvCacheDelete': { rows: HelperDeleteRow[] } // shadercache
}

/** Frames of one swap chain of one process, newest last. */
export interface FpsFrameStream {
  pid: number
  swapChain: string
  frametimesMs: number[]
  /** latbadge: each frame's PresentMode as runs, covering exactly the frames above. Absent when the CSV has no PresentMode column. */
  modes?: ModeRun[]
  // bound: begin (one value per frame above, null for NA; absent when the CSV has no such column)
  /** How long the GPU was busy with each frame, ms (PresentMon's GPUBusy). */
  gpuBusyMs?: Array<number | null>
  /** How long the game's CPU work for each frame took, ms (PresentMon's CPUBusy). */
  cpuBusyMs?: Array<number | null>
  // bound: end
}

export type HelperEvent =
  | { type: 'winws.output'; stream: 'stdout' | 'stderr'; line: string }
  | { type: 'winws.exit'; pid: number; code: number | null }
  | { type: 'fps.frames'; streams: FpsFrameStream[] }
  | { type: 'fps.exit'; code: number | null; reason: string | null }
  | { type: 'fps.stats'; stats: FpsCaptureStats }
  | { type: 'fps.log'; line: string }
  // diskindex: begin
  | { type: 'space.progress'; job: number; records: number; total: number; files: number }
  | { type: 'space.dirs'; job: number; dirs: MftDir[] }
  | { type: 'space.files'; job: number; files: MftBigFile[] }
  // diskindex: end

/**
 * Roles: the APP creates and owns the pipe (it runs as the normal user, and a
 * pipe made by an elevated process could not be opened by it). The elevated
 * HELPER connects as a client, proves itself with the session token, and then
 * only answers requests. Nothing the helper sends can make the app run
 * anything; the app only reads status, results and events.
 */
const sizeSchema = z.number().finite().nonnegative().max(Number.MAX_SAFE_INTEGER)
const refSchema = z.number().int().nonnegative().max(2 ** 48)
const mftDirSchema = z
  .object({
    ref: refSchema,
    parent: refSchema,
    name: z.string().max(300),
    size: sizeSchema,
    files: z.number().int().nonnegative(),
    smallFiles: z.number().int().nonnegative(),
    smallBytes: sizeSchema,
    links: z.number().int().nonnegative(),
    types: z.array(sizeSchema).length(FILE_TYPE_IDS.length).nullable(),
    link: z.boolean()
  })
  .strict()
const mftBigFileSchema = z.object({ dir: refSchema, name: z.string().max(300), size: sizeSchema, ty: z.number().int().min(0).max(FILE_TYPE_IDS.length - 1) }).strict()

const helperEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('winws.output'), stream: z.enum(['stdout', 'stderr']), line: z.string() }).strict(),
  z.object({ type: z.literal('winws.exit'), pid: z.number().int(), code: z.number().int().nullable() }).strict(),
  z
    .object({
      type: z.literal('fps.frames'),
      streams: z
        .array(
          z
            .object({
              pid: z.number().int().positive(),
              swapChain: z.string().max(64),
              frametimesMs: z.array(z.number()).max(4000),
              // latbadge: begin
              modes: z
                .array(z.object({ mode: z.string().max(PRESENT_MODE_MAX_LENGTH), n: z.number().int().positive() }).strict())
                .max(4000)
                .optional(),
              // latbadge: end
              gpuBusyMs: z.array(z.number().min(0).max(10000).nullable()).max(4000).optional(), // bound
              cpuBusyMs: z.array(z.number().min(0).max(10000).nullable()).max(4000).optional(), // bound
            })
            .strict()
            .refine((s) => s.modes === undefined || s.modes.reduce((a, r) => a + r.n, 0) === s.frametimesMs.length, { message: 'the present modes must cover exactly the frames' }) // latbadge
            .refine((s) => (s.gpuBusyMs === undefined || s.gpuBusyMs.length === s.frametimesMs.length) && (s.cpuBusyMs === undefined || s.cpuBusyMs.length === s.frametimesMs.length), { message: 'the busy times must cover exactly the frames' }) // bound
        )
        .max(16)
    })
    .strict(),
  z.object({ type: z.literal('fps.exit'), code: z.number().int().nullable(), reason: z.string().nullable() }).strict(),
  z
    .object({
      type: z.literal('fps.stats'),
      stats: z
        .object({
          rows: z.number().int().nonnegative(),
          bytes: z.number().int().nonnegative(),
          headerSeen: z.boolean(),
          matchedRows: z.number().int().nonnegative(),
          usableFrames: z.number().int().nonnegative(),
          apps: z.array(z.object({ name: z.string().max(120), rows: z.number().int().nonnegative() }).strict()).max(12),
          appsOther: z.number().int().nonnegative(),
          process: z
            .object({
              pid: z.number().int().nullable(),
              alive: z.boolean(),
              exitCode: z.number().int().nullable(),
              signal: z.string().max(40).nullable(),
              firstByteMs: z.number().nonnegative().nullable(),
              ageMs: z.number().nonnegative()
            })
            .strict()
            .optional(),
          followed: z
            .array(z.object({ pid: z.number().int().positive(), name: z.string().max(120), parentName: z.string().max(120), rows: z.number().int().nonnegative() }).strict())
            .max(8)
            .optional()
        })
        .strict()
    })
    .strict(),
  z.object({ type: z.literal('fps.log'), line: z.string().max(600) }).strict(),
  // diskindex: begin
  z.object({ type: z.literal('space.progress'), job: jobSchema, records: z.number().int().nonnegative(), total: z.number().int().nonnegative(), files: z.number().int().nonnegative() }).strict(),
  z.object({ type: z.literal('space.dirs'), job: jobSchema, dirs: z.array(mftDirSchema).max(400) }).strict(),
  z.object({ type: z.literal('space.files'), job: jobSchema, files: z.array(mftBigFileSchema).max(400) }).strict()
  // diskindex: end
])

/** Messages the helper sends to the app. The first one must be `auth`. */
export const helperMessageSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('auth'), token: z.string().regex(/^[0-9a-f]{64}$/) }).strict(),
  z.object({ kind: z.literal('response'), id: z.number().int().nonnegative(), ok: z.boolean(), result: z.unknown().optional(), error: z.string().optional(),
    /** The key and values of `error`, when it is one of Vizor's own error texts: the app writes it in its language. */
    source: z.object({ key: z.string().max(120), params: z.record(z.string(), z.union([z.string(), z.number()])).optional() }).strict().optional() }).strict(),
  z.object({ kind: z.literal('event'), event: helperEventSchema }).strict()
])
export type HelperMessage = z.infer<typeof helperMessageSchema>

/** Messages the app sends to the helper. */
export const appMessageSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('auth-ok') }).strict(),
  z.object({ kind: z.literal('request'), id: z.number().int().nonnegative(), command: z.unknown() }).strict(),
  /** The app is going away: stop what you started and exit. */
  z.object({ kind: z.literal('bye') }).strict()
])
export type AppMessage = z.infer<typeof appMessageSchema>

/** Splits a byte stream into lines; throws when a line exceeds the limit. */
export class LineSplitter {
  private buffer = ''
  feed(chunk: string): string[] {
    this.buffer += chunk
    const parts = this.buffer.split('\n')
    this.buffer = parts.pop() ?? ''
    if (Buffer.byteLength(this.buffer) > MAX_LINE_BYTES) throw new Error('message too long')
    return parts.filter((p) => p.trim() !== '')
  }
}

export function encodeMessage(msg: HelperMessage | AppMessage): string {
  return JSON.stringify(msg) + '\n'
}
