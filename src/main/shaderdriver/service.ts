/**
 * shaderdriver: keeps Vizor's own last-seen graphics driver version (shader-driver.json) and the Cleaner
 * note about a new one. The version is handed in by the caller (one read at start; safe mode hands in a
 * fixture or null), so nothing here reads the PC. The notification waits while a game runs: `tick` is
 * asked again on every status change.
 */
import { afterDriverRead, afterShaderClean, createDefaultShaderDriverFile, SHADERDRIVER_FILE, SHADERDRIVER_FILE_VERSION, SHADERDRIVER_MIGRATIONS, shaderDriverFileSchema, takeWarmup, withoutNote, type ShaderDriverFile, type ShaderDriverState, type WarmupReason } from '../../shared/shaderdriver'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'

export const SHADERDRIVER_SPEC: VersionedFileSpec<ShaderDriverFile> = {
  label: SHADERDRIVER_FILE,
  version: SHADERDRIVER_FILE_VERSION,
  schema: shaderDriverFileSchema,
  migrations: SHADERDRIVER_MIGRATIONS, // warmup
  createDefault: createDefaultShaderDriverFile
}

export interface ShaderDriverDeps {
  filePath: string
  /** Whether any game runs now. */
  playing(): boolean
  /** Show the one notification about this new driver version. */
  notify(version: string): void
  log(line: string): void
}

export class ShaderDriverService {
  private readonly store: VersionedStore<ShaderDriverFile>

  constructor(private readonly d: ShaderDriverDeps) {
    this.store = VersionedStore.open(d.filePath, SHADERDRIVER_SPEC)
  }

  state(): ShaderDriverState {
    return { note: this.store.get().note }
  }

  /** The driver version read at start (null: it could not be read). Raises when shader-driver.json cannot be written. */
  seen(version: string | null): void {
    const before = this.store.get()
    const next = afterDriverRead(before, version)
    if (next !== before) {
      this.store.update(() => next)
      this.d.log(next.note !== before.note ? `shaderdriver: new graphics driver ${version ?? ''} (was ${before.lastSeen ?? ''})` : `shaderdriver: baseline ${version ?? ''}`)
    }
    this.tick()
  }

  /** Shows the waiting notification once, when no game runs. */
  tick(): void {
    const f = this.store.get()
    if (!f.notify || f.note === null || this.d.playing()) return
    this.store.update((x) => ({ ...x, notify: false })) // saved first: a notification is never shown twice
    this.d.notify(f.note)
  }

  /** Dismiss: the note goes away for good. */
  dismiss(): ShaderDriverState {
    if (this.store.get().note !== null || this.store.get().notify) this.store.update(withoutNote)
    return this.state()
  }

  // warmup: begin
  /** A finished clean that included the shader caches: the note goes, and every game's next session is a warm-up. */
  cleaned(): void {
    this.store.update(afterShaderClean)
    this.d.log('shaderdriver: shader caches cleaned; the next session of each game is a warm-up')
  }

  /** A game started: why its session is a warm-up (saved first, so each game is marked once), or null. */
  warmupStart(gameId: string): WarmupReason | null {
    const taken = takeWarmup(this.store.get(), gameId)
    if (taken === null) return null
    this.store.update(() => taken.file)
    return taken.reason
  }
  // warmup: end
}
