/** clips: discord-clips.json, the games already told about Discord Clips (one notification per game, ever). */
import { CLIPS_FILE, CLIPS_FILE_VERSION, clipsFileSchema, createDefaultClipsFile, takeTell, type ClipsFile } from '../../shared/clips'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'

export const CLIPS_SPEC: VersionedFileSpec<ClipsFile> = {
  label: CLIPS_FILE,
  version: CLIPS_FILE_VERSION,
  schema: clipsFileSchema,
  migrations: {},
  createDefault: createDefaultClipsFile
}

export class ClipsStore {
  private readonly store: VersionedStore<ClipsFile>

  constructor(filePath: string) {
    this.store = VersionedStore.open(filePath, CLIPS_SPEC)
  }

  /** Whether this game is to be told now; saved first, so a game is never told twice. Raises when the file cannot be written. */
  tell(gameId: string): boolean {
    const next = takeTell(this.store.get(), gameId)
    if (!next) return false
    this.store.update(() => next)
    return true
  }
}
