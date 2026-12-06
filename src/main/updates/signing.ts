/**
 * Reads what Settings › Updates › Debug shows about signing: the running exe's Authenticode signature and
 * the publisher that resources\app-update.yml makes electron-updater require (src/shared/update-signing.ts).
 * Read-only: it changes nothing on the PC. A PowerShell failure is reported as "unknown", never as unsigned.
 */
import fs from 'node:fs'
import {
  buildSignatureFrom,
  parsePublisherNames,
  unknownBuildSignature,
  updateVerification,
  type BuildSignature,
  type UpdateSigningInfo
} from '../../shared/update-signing'
import type { SignatureInfo } from '../overlay/presentmon-gate'

export interface UpdateSigningDeps {
  /** The running exe (process.execPath; the helper is the same exe). */
  exePath: string
  /** resources\app-update.yml (process.resourcesPath). */
  appUpdateYml: string
  readSignature: (file: string) => Promise<SignatureInfo>
  readFile: (file: string) => string
}

export async function readUpdateSigning(d: UpdateSigningDeps): Promise<UpdateSigningInfo> {
  let build: BuildSignature
  try {
    build = buildSignatureFrom(await d.readSignature(d.exePath))
  } catch (err) {
    build = unknownBuildSignature((err as Error).message)
  }
  let text: string | null = null
  let configError: string | null = null
  try {
    text = d.readFile(d.appUpdateYml)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') configError = `${d.appUpdateYml}: ${(err as Error).message}`
  }
  let publisherNames: string[] = []
  if (text !== null) {
    try {
      publisherNames = parsePublisherNames(text)
    } catch (err) {
      configError = (err as Error).message
    }
  }
  const configFound = text !== null || configError !== null
  return {
    build,
    publisherNames,
    configFound,
    configError,
    // An unreadable app-update.yml: what electron-updater will do is unknown, so it is not called "off".
    verification: configError !== null ? 'unknown' : updateVerification(build, publisherNames, configFound)
  }
}

export const readTextFile = (file: string): string => fs.readFileSync(file, 'utf8')
