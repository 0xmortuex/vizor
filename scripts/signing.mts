/**
 * Code signing for the Windows build, driven ONLY by environment variables (docs/CODE-SIGNING.md).
 *
 * - No signing variable set: an unsigned build. electron-builder.config.ts prints "UNSIGNED BUILD" and the
 *   updater checks only the installer's SHA-512 (app-update.yml names no publisher).
 * - One complete set of variables: a signed build. Signing is forced (a file that cannot be signed fails the
 *   build) and the publisher goes into app-update.yml, so the installed app's updater refuses an update
 *   that is not signed by the same publisher.
 * - A half-filled set, or two sets at once: an error, never a silent unsigned build.
 *
 * `pnpm build:signed` runs this file first with --require: it fails when no complete set is present.
 *
 * Plain TypeScript without imports, so Node runs it directly (type stripping) and electron-builder loads it
 * through its .ts config loader (.mts: package.json says commonjs).
 */

export type SigningMode = 'unsigned' | 'azure' | 'store' | 'pfx'

/**
 * Executables that are shipped unchanged, so they are NEVER re-signed: their bytes are pinned by SHA-256
 * (KNOWN_ENGINE_SHA256 in src/main/mic/discovery.ts, KNOWN_FILTER_ENGINE_SHA256 in
 * src/main/screen/filter-engine.ts, KNOWN_VOICE_ENGINE_SHA256 in src/main/voicefx/discovery.ts,
 * PRESENTMON_SHA256 in src/main/overlay/presentmon-gate.ts) and PresentMon must keep Intel's signature.
 * electron-builder signs every .exe of extraResources by default; a "!name" in win.signExts excludes it.
 */
export const UNSIGNED_SHIPPED_EXES = ['micboost-engine.exe', 'vizor-filter-engine.exe', 'vizor-voice-engine.exe', 'PresentMon.exe'] as const

/** The variables of each way to sign. */
export const SIGNING_ENV = {
  azure: ['VIZOR_AZURE_SIGNING_ENDPOINT', 'VIZOR_AZURE_SIGNING_ACCOUNT', 'VIZOR_AZURE_SIGNING_PROFILE', 'VIZOR_SIGN_PUBLISHER', 'AZURE_TENANT_ID', 'AZURE_CLIENT_ID', 'AZURE_CLIENT_SECRET'],
  store: ['VIZOR_SIGN_CERT_SHA1', 'VIZOR_SIGN_PUBLISHER'],
  pfx: ['WIN_CSC_LINK|CSC_LINK', 'WIN_CSC_KEY_PASSWORD|CSC_KEY_PASSWORD']
} as const

/** Optional: the RFC 3161 timestamp server for the store and pfx ways (Certum: http://time.certum.pl). */
export const TIMESTAMP_ENV = 'VIZOR_SIGN_TIMESTAMP_URL'

/** The variables that say which way was meant (the publisher and Azure credentials are shared, so they don't). */
const MARKERS: Record<Exclude<SigningMode, 'unsigned'>, readonly string[]> = {
  azure: ['VIZOR_AZURE_SIGNING_ENDPOINT', 'VIZOR_AZURE_SIGNING_ACCOUNT', 'VIZOR_AZURE_SIGNING_PROFILE'],
  store: ['VIZOR_SIGN_CERT_SHA1'],
  pfx: ['WIN_CSC_LINK', 'CSC_LINK']
}

type Env = Readonly<Record<string, string | undefined>>

export interface SigningPlan {
  mode: SigningMode
  /**
   * The publisher names written to app-update.yml: the installed app then accepts only an update signed by
   * one of them. VIZOR_SIGN_PUBLISHER may list several, separated by "|", to move to a new certificate name
   * (docs/CODE-SIGNING.md). Null: none (unsigned, or a pfx whose CN electron-builder takes).
   */
  publisher: string[] | null
  /** Merged into the electron-builder config. */
  config: { forceCodeSigning: boolean; win: Record<string, unknown> }
  /** One line for the build log. */
  banner: string
}

export class SigningConfigError extends Error {
  override name = 'SigningConfigError'
}

function value(env: Env, spec: string): string | null {
  for (const name of spec.split('|')) {
    const v = env[name]?.trim()
    if (v) return v
  }
  return null
}

function missing(env: Env, mode: Exclude<SigningMode, 'unsigned'>): string[] {
  return SIGNING_ENV[mode].filter((spec) => value(env, spec) === null).map((spec) => spec.replace('|', ' or '))
}

/** The variables of `mode` that are set, for an error message (never their values). */
function present(env: Env, mode: Exclude<SigningMode, 'unsigned'>): string[] {
  return MARKERS[mode].filter((name) => value(env, name) !== null)
}

const signExts = UNSIGNED_SHIPPED_EXES.map((name) => `!${name}`)

/**
 * The signing plan for these environment variables. `require` (pnpm build:signed) turns "nothing set" into
 * an error too. Throws SigningConfigError with the names of the missing or conflicting variables.
 */
export function signingPlan(env: Env, opts: { require: boolean } = { require: false }): SigningPlan {
  const meant = (Object.keys(MARKERS) as Exclude<SigningMode, 'unsigned'>[]).filter((m) => present(env, m).length > 0)
  if (meant.length > 1) {
    const sets = meant.map((m) => `${m} (${present(env, m).join(', ')})`).join(' and ')
    throw new SigningConfigError(`Signing variables for more than one way are set: ${sets}. Set only one; see docs/CODE-SIGNING.md.`)
  }
  const mode = meant[0]
  if (mode === undefined) {
    if (opts.require) {
      throw new SigningConfigError(
        'pnpm build:signed needs signing variables, and none are set. Set one complete set (see docs/CODE-SIGNING.md), ' +
          `for example ${SIGNING_ENV.store.join(' and ')}. Use pnpm build for an unsigned build.`
      )
    }
    return {
      mode: 'unsigned',
      publisher: null,
      // No publisher in app-update.yml: the updater checks the SHA-512 only.
      config: { forceCodeSigning: false, win: { signExts, verifyUpdateCodeSignature: false } },
      banner: 'UNSIGNED BUILD: no signing variables are set. Windows SmartScreen will warn, and the updater checks only the SHA-512. See docs/CODE-SIGNING.md.'
    }
  }
  const gaps = missing(env, mode)
  if (gaps.length > 0) {
    throw new SigningConfigError(`Signing (${mode}) is half configured: ${gaps.join(', ')} ${gaps.length === 1 ? 'is' : 'are'} not set. See docs/CODE-SIGNING.md.`)
  }
  const rawPublisher = value(env, 'VIZOR_SIGN_PUBLISHER')
  const publisher = rawPublisher === null ? null : rawPublisher.split('|').map((n) => n.trim()).filter((n) => n !== '')
  if (publisher !== null && publisher.length === 0) throw new SigningConfigError('VIZOR_SIGN_PUBLISHER names no publisher.')
  const shown = publisher === null ? "from the certificate's CN" : publisher.map((n) => `"${n}"`).join(' or ')
  const timestamp = value(env, TIMESTAMP_ENV)
  const base = { signExts, verifyUpdateCodeSignature: true }
  if (mode === 'azure') {
    // electron-builder's azureSignOptions.publisherName takes exactly one name.
    if (publisher === null || publisher.length !== 1) throw new SigningConfigError('Azure Artifact Signing takes exactly one name in VIZOR_SIGN_PUBLISHER.')
    return {
      mode,
      publisher,
      config: {
        forceCodeSigning: true,
        win: {
          ...base,
          azureSignOptions: {
            publisherName: publisher[0],
            endpoint: value(env, 'VIZOR_AZURE_SIGNING_ENDPOINT'),
            codeSigningAccountName: value(env, 'VIZOR_AZURE_SIGNING_ACCOUNT'),
            certificateProfileName: value(env, 'VIZOR_AZURE_SIGNING_PROFILE')
          }
        }
      },
      banner: `SIGNED BUILD: Azure Artifact Signing, publisher ${shown}.`
    }
  }
  const thumbprint = mode === 'store' ? (value(env, 'VIZOR_SIGN_CERT_SHA1') as string).replace(/\s+/g, '').toUpperCase() : null
  if (thumbprint !== null && !/^[0-9A-F]{40}$/.test(thumbprint)) {
    throw new SigningConfigError('VIZOR_SIGN_CERT_SHA1 must be the certificate thumbprint: 40 hexadecimal characters.')
  }
  const signtoolOptions: Record<string, unknown> = {
    // SHA-256 only: a SHA-1 signature is not accepted by current Windows and cloud keys refuse it.
    signingHashAlgorithms: ['sha256'],
    ...(thumbprint !== null ? { certificateSha1: thumbprint } : {}),
    // pfx: without VIZOR_SIGN_PUBLISHER electron-builder takes the certificate's CN.
    ...(publisher !== null ? { publisherName: publisher } : {}),
    ...(timestamp !== null ? { rfc3161TimeStampServer: timestamp } : {})
  }
  return {
    mode,
    publisher,
    config: { forceCodeSigning: true, win: { ...base, signtoolOptions } },
    banner:
      mode === 'store'
        ? `SIGNED BUILD: certificate ${thumbprint} from the Windows certificate store, publisher ${shown}.`
        : `SIGNED BUILD: certificate file from ${env.WIN_CSC_LINK?.trim() ? 'WIN_CSC_LINK' : 'CSC_LINK'}, publisher ${shown}.`
  }
}

// `node scripts/signing.mts --require`: the check in front of pnpm build:signed.
if (typeof process !== 'undefined' && process.argv[1] !== undefined && /[\\/]signing\.mts$/.test(process.argv[1]) && process.argv.includes('--require')) {
  try {
    console.log(signingPlan(process.env, { require: true }).banner)
  } catch (err) {
    console.error(`build:signed: ${(err as Error).message}`)
    process.exit(1)
  }
}
