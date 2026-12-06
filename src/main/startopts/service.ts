/**
 * The start options (start-options.json). Opened at the very start of startApp, before the wait,
 * because the wait's length is stored here; it is a small file read once. A file that cannot be read
 * is never overwritten: the defaults are used (no wait, hidden in the tray) and changes raise until
 * `resetBroken` moves it aside. The Settings card shows why.
 */
import {
  applyStartOptsPatch,
  createDefaultStartOpts,
  STARTOPTS_FILE,
  STARTOPTS_FILE_VERSION,
  startOptsFileSchema,
  type StartOptsFile,
  type StartOptsPatch,
  type StartOptsState
} from '../../shared/startopts'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'

export const STARTOPTS_SPEC: VersionedFileSpec<StartOptsFile> = {
  label: STARTOPTS_FILE,
  version: STARTOPTS_FILE_VERSION,
  schema: startOptsFileSchema,
  migrations: {},
  createDefault: createDefaultStartOpts
}

export class StartOptsService {
  private readonly store: VersionedStore<StartOptsFile>

  /**
   * The options as the wait at sign-in needs them, read once before anything else is opened. A file
   * that cannot be read gives the defaults (no wait); the reason is logged here and shown in Settings.
   */
  static peek(filePath: string, log: (line: string) => void = (line) => console.error(line)): StartOptsFile {
    const s = new StartOptsService(filePath).state()
    if (s.loadError) log(`start options: ${s.loadError}; starting without a wait`)
    return s.file
  }

  constructor(filePath: string) {
    this.store = VersionedStore.open(filePath, STARTOPTS_SPEC)
  }

  state(): StartOptsState {
    return { file: this.store.get(), loadError: this.store.loadError }
  }

  update(patch: StartOptsPatch): StartOptsState {
    this.store.update((f) => applyStartOptsPatch(f, patch))
    return this.state()
  }

  resetBroken(): StartOptsState {
    this.store.resetBroken()
    return this.state()
  }
}
