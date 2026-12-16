/** Parsing of the helper's command line (set once in the scheduled task by setup). */
import path from 'node:path'

export interface HelperArgs {
  dataDir: string
  /**
   * The pinned Zapret folder and the pin of winws.exe and every library and driver next to it (winws-gate
   * manifestPin); both null when the helper was set up without Zapret.
   */
  zapretDir: string | null
  zapretPin: string | null
  /** The task carries an older version's --winws-sha256 (winws.exe only) instead: no pin, and the error says to set up again. */
  outdatedPin: boolean
}

export function parseHelperArgs(argv: readonly string[]): HelperArgs {
  const find = (name: string): string | null => {
    const prefix = `--${name}=`
    const hit = argv.filter((a) => a.startsWith(prefix))
    if (hit.length > 1) throw new Error(`helper needs exactly one ${prefix}... argument`)
    return hit.length === 1 ? (hit[0] as string).slice(prefix.length) : null
  }
  const dataDir = find('data-dir')
  if (dataDir === null) throw new Error('helper needs exactly one --data-dir=... argument')
  if (!path.isAbsolute(dataDir)) throw new Error('--data-dir must be an absolute path')
  const zapretDir = find('zapret-dir')
  const zapretPin = find('zapret-pin')?.toLowerCase() ?? null
  if (zapretPin === null && find('winws-sha256') !== null) return { dataDir, zapretDir: null, zapretPin: null, outdatedPin: true }
  if ((zapretDir === null) !== (zapretPin === null)) throw new Error('helper needs --zapret-dir=... and --zapret-pin=... together, or neither')
  if (zapretDir !== null && !path.isAbsolute(zapretDir)) throw new Error('--zapret-dir must be an absolute path')
  if (zapretPin !== null && !/^[0-9a-f]{64}$/.test(zapretPin)) throw new Error('--zapret-pin must be 64 hex characters')
  return { dataDir, zapretDir, zapretPin, outdatedPin: false }
}

/** `whoami /groups /fo csv /nh` lists S-1-16-12288 (High Mandatory Level) when elevated. */
export function isElevatedFromWhoami(csv: string): boolean {
  return /S-1-16-12288|S-1-16-16384/.test(csv)
}
