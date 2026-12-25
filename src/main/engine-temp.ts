import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/**
 * The one-file engines unpack about 114 MB into the temp folder at each start and only delete it after a clean
 * quit. They get their own folder there, so what an ended engine left behind can be told apart and removed.
 */
export const ENGINE_TEMP_DIR = path.join(os.tmpdir(), 'Vizor-engines')

/**
 * The variables every engine starts with. TEMP and TMP make it unpack into `dir`, which is created: an engine fails
 * on a missing temp folder. numpy and scipy each load an OpenBLAS that reserves memory for every processor core
 * (782 MB in the microphone engine on 12 cores, 75 MB with one thread), and one thread is as fast for what they do.
 */
export function engineEnv(dir: string = ENGINE_TEMP_DIR): NodeJS.ProcessEnv {
  fs.mkdirSync(dir, { recursive: true })
  return { TEMP: dir, TMP: dir, OPENBLAS_NUM_THREADS: '1' }
}

/** Removes what earlier engines left. Call it before the first engine starts: the list is read at once. */
export async function cleanEngineTemp(log: (line: string) => void, dir: string = ENGINE_TEMP_DIR): Promise<void> {
  if (!fs.existsSync(dir)) return
  for (const name of fs.readdirSync(dir)) {
    const entry = path.join(dir, name)
    try {
      // Every running engine has its python*.dll loaded and Windows refuses to delete a loaded file: with that one
      // first, the folder of a running engine stays whole.
      const python = fs.statSync(entry).isDirectory() ? fs.readdirSync(entry).find((f) => /^python\d+\.dll$/i.test(f)) : undefined
      if (python !== undefined) await fs.promises.unlink(path.join(entry, python))
      await fs.promises.rm(entry, { recursive: true, force: true })
    } catch (err) {
      log(`engine temp: ${name} was left in place: ${(err as Error).message}`)
    }
  }
}
