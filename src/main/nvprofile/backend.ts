/**
 * nvprofile: where the driver settings are read and written.
 *  - real: reads in the app through NVAPI (read only, no admin needed); writes go through the admin helper's
 *    `nvprofile.apply` command (saving NVIDIA's settings needs administrator rights), whose answer is checked.
 *  - memory: safe mode and tests. A made-up driver: every game has a predefined NVIDIA profile with one value
 *    (power management "Prefer maximum performance"); nothing on the PC is read or changed.
 */
import {
  allowedIds,
  nvApplyResultSchema,
  opsProblem,
  PSTATE,
  NV_ID,
  type NvApplyResult,
  type NvOp,
  type NvProfileInfo,
  type NvRead,
  type NvScope,
  type NvState,
  type NvValue
} from '../../shared/nvprofile'

export interface ReadPart {
  scope: NvScope
  ids: readonly number[]
}

export interface DrsBackend {
  read(exe: string, parts: readonly ReadPart[]): Promise<NvRead[]>
  apply(exe: string, scope: NvScope, ops: readonly NvOp[]): Promise<NvApplyResult>
}

export function realDrsBackend(
  readDrs: (exe: string, parts: readonly ReadPart[]) => NvRead[],
  helperApply: (exe: string, scope: NvScope, ops: NvOp[]) => Promise<unknown>
): DrsBackend {
  return {
    read: async (exe, parts) => readDrs(exe, parts),
    apply: async (exe, scope, ops) => {
      const problem = opsProblem(scope, ops)
      if (problem !== null) throw new Error(problem)
      const parsed = nvApplyResultSchema.safeParse(await helperApply(exe, scope, [...ops]))
      if (!parsed.success) throw new Error(`The admin helper's answer about the NVIDIA settings was not understood: ${parsed.error.issues[0]?.message ?? 'unknown'}`)
      return parsed.data
    }
  }
}

interface MemSetting {
  predefined: NvValue | null
  user: NvValue | null
}

interface MemProfile {
  info: NvProfileInfo
  settings: Map<number, MemSetting>
}

/** A made-up NVIDIA driver in memory (safe mode, tests). */
export class MemoryDrs implements DrsBackend {
  readonly apps = new Map<string, MemProfile>()
  readonly base: MemProfile = { info: { name: 'Base Profile', predefined: true }, settings: new Map() }
  /** Every apply, in order (tests). */
  readonly applied: { exe: string; scope: NvScope; ops: NvOp[] }[] = []
  /** Made to fail the next apply with this message (tests). */
  failNext: string | null = null
  /** Saves without changing anything, like a driver that does not keep a value (tests). */
  ignoreWrites = false

  private readonly seedEveryGame: boolean

  constructor(opts: { seedEveryGame?: boolean } = {}) {
    this.seedEveryGame = opts.seedEveryGame ?? false
  }

  /** A game with NVIDIA's own profile. */
  seed(exe: string, name: string, predefined: Record<number, NvValue> = {}): void {
    const settings = new Map<number, MemSetting>()
    for (const [id, v] of Object.entries(predefined)) settings.set(Number(id), { predefined: v, user: null })
    this.apps.set(exe.toLowerCase(), { info: { name, predefined: true }, settings })
  }

  private profileOf(exe: string, scope: NvScope): MemProfile | null {
    if (scope === 'base') return this.base
    const key = exe.toLowerCase()
    if (!this.apps.has(key) && this.seedEveryGame) {
      this.seed(exe, exe.replace(/\.exe$/i, ''), { [NV_ID.PREFERRED_PSTATE]: { type: 'dword', value: PSTATE.PREFER_MAX } })
    }
    return this.apps.get(key) ?? null
  }

  private stateOf(p: MemProfile | null, id: number): NvState {
    const s = p?.settings.get(id)
    if (s?.user) return { kind: 'user', value: s.user, predefined: s.predefined }
    if (s?.predefined) return { kind: 'predefined', value: s.predefined }
    return { kind: 'absent', inherited: null, from: null }
  }

  async read(exe: string, parts: readonly ReadPart[]): Promise<NvRead[]> {
    return parts.map((part) => {
      const p = this.profileOf(exe, part.scope)
      return { profile: p ? { ...p.info } : null, states: part.ids.map((id) => ({ id, state: this.stateOf(p, id) })) }
    })
  }

  async apply(exe: string, scope: NvScope, ops: readonly NvOp[]): Promise<NvApplyResult> {
    const problem = opsProblem(scope, ops)
    if (problem !== null) throw new Error(problem)
    if (this.failNext !== null) {
      const m = this.failNext
      this.failNext = null
      throw new Error(m)
    }
    this.applied.push({ exe, scope, ops: [...ops] })
    let p = this.profileOf(exe, scope)
    let created = false
    if (p === null) {
      if (ops.every((o) => o.op === 'delete')) return { ...(await this.readOne(exe, scope, ops)), created }
      p = { info: { name: `Vizor - ${exe}`, predefined: false }, settings: new Map() }
      this.apps.set(exe.toLowerCase(), p)
      created = true
    }
    for (const op of this.ignoreWrites ? [] : ops) {
      if (!allowedIds(scope).has(op.id)) throw new Error(`0x${op.id.toString(16)} is not allowed`)
      const s = p.settings.get(op.id) ?? { predefined: null, user: null }
      if (op.op === 'delete') s.user = null
      else s.user = { type: op.type, value: op.value }
      p.settings.set(op.id, s)
    }
    return { ...(await this.readOne(exe, scope, ops)), created }
  }

  private async readOne(exe: string, scope: NvScope, ops: readonly NvOp[]): Promise<NvRead> {
    const [r] = await this.read(exe, [{ scope, ids: ops.map((o) => o.id) }])
    if (!r) throw new Error('nothing was read')
    return r
  }
}
