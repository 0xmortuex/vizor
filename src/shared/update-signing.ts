/**
 * Is the running build signed, and does the updater verify the publisher of an update? (docs/CODE-SIGNING.md)
 *
 * electron-updater checks an update's publisher only when resources\app-update.yml names one
 * (`publisherName`). electron-builder writes that name only for a signed build (scripts/signing.mts), so
 * verification is on exactly for signed builds. These pure rules turn what the main process reads (the
 * exe's Authenticode signature and app-update.yml) into what Settings › Updates › Debug shows.
 */

/**
 * - signed: Windows says the signature is Valid.
 * - unsigned: no signature (NotSigned).
 * - invalid: a signature Windows does not accept (HashMismatch, NotTrusted, ...).
 * - unknown: the check itself could not run (PowerShell failed); `error` says why.
 */
export type BuildSignatureState = 'signed' | 'unsigned' | 'invalid' | 'unknown'

export interface BuildSignature {
  state: BuildSignatureState
  /** Get-AuthenticodeSignature .Status, or null when the check did not run. */
  status: string | null
  /** The signer certificate's subject ("CN=..., O=..., C=..."), or null. */
  subject: string | null
  error: string | null
}

/**
 * - active: app-update.yml names the publisher this build is signed by; an update signed by anyone else is refused.
 * - mismatch: app-update.yml names a publisher, but not the one this build is signed by. An update signed
 *   like this build would be refused: fix VIZOR_SIGN_PUBLISHER and release again.
 * - active-unsigned: app-update.yml names a publisher, but this build is not (validly) signed. The updater
 *   still requires that publisher of every update.
 * - active-unknown: app-update.yml names a publisher; whether this build is signed could not be read.
 * - off: an unsigned build without a publisher: only the installer's SHA-512 is checked (expected).
 * - off-signed: a signed build without a publisher in app-update.yml: only the SHA-512 is checked.
 * - no-config: there is no app-update.yml (a development run); the updater does not run.
 * - unknown: app-update.yml could not be read (configError), so what the updater requires is not known.
 */
export type UpdateVerification = 'active' | 'mismatch' | 'active-unsigned' | 'active-unknown' | 'off' | 'off-signed' | 'no-config' | 'unknown'

export interface UpdateSigningInfo {
  build: BuildSignature
  /** The publisherName list of app-update.yml (empty when it names none). */
  publisherNames: string[]
  /** app-update.yml exists. */
  configFound: boolean
  /** app-update.yml exists but could not be read or understood; verification is then shown as unknown. */
  configError: string | null
  verification: UpdateVerification
}

export function buildSignatureFrom(info: { status: string; subject: string | null }): BuildSignature {
  const state: BuildSignatureState = info.status === 'Valid' ? 'signed' : info.status === 'NotSigned' ? 'unsigned' : 'invalid'
  return { state, status: info.status, subject: info.subject, error: null }
}

export function unknownBuildSignature(error: string): BuildSignature {
  return { state: 'unknown', status: null, subject: null, error }
}

/**
 * A distinguished name ("CN=Name, O=\"Org, Inc.\", C=TR") as key → value: the RFC 2253 reading of
 * builder-util-runtime's parseDn, which electron-updater uses for the real check, so Debug says what the
 * updater will decide. Double quotes and backslash escapes (also \XX hex) keep a comma inside a value.
 */
export function parseDn(input: string): Map<string, string> {
  const seq = input.trim()
  const result = new Map<string, string>()
  let quoted = false
  let key: string | null = null
  let token = ''
  let nextNonSpace = 0
  for (let i = 0; i <= seq.length; i++) {
    if (i === seq.length) {
      if (key !== null) result.set(key, token)
      break
    }
    const ch = seq[i] as string
    if (quoted) {
      if (ch === '"') {
        quoted = false
        continue
      }
    } else {
      if (ch === '"') {
        quoted = true
        continue
      }
      if (ch === '\\') {
        i++
        const ord = parseInt(seq.slice(i, i + 2), 16)
        if (Number.isNaN(ord)) {
          token += seq[i] ?? ''
        } else {
          i++
          token += String.fromCharCode(ord)
        }
        continue
      }
      if (key === null && ch === '=') {
        key = token
        token = ''
        continue
      }
      if (ch === ',' || ch === ';' || ch === '+') {
        if (key !== null) result.set(key, token)
        key = null
        token = ''
        continue
      }
    }
    if (ch === ' ' && !quoted) {
      if (token.length === 0) continue
      if (i > nextNonSpace) {
        let j = i
        while (seq[j] === ' ') j++
        nextNonSpace = j
      }
      const next = seq[nextNonSpace]
      if (nextNonSpace >= seq.length || next === ',' || next === ';' || (key === null && next === '=') || (key !== null && next === '+')) {
        i = nextNonSpace - 1
        continue
      }
    }
    token += ch
  }
  return result
}

/**
 * The same comparison electron-updater makes for a downloaded installer: a name with "KEY=" parts must match
 * every one of those parts of the signer's subject; a plain name must equal the subject's CN.
 */
export function publisherMatches(publisherNames: readonly string[], subject: string): boolean {
  const s = parseDn(subject)
  return publisherNames.some((name) => {
    const dn = parseDn(name)
    if (dn.size > 0) return [...dn.entries()].every(([k, v]) => s.get(k) === v)
    return name === s.get('CN')
  })
}

function unquoteYaml(raw: string): string {
  const v = raw.trim()
  if (v.startsWith("'") && v.endsWith("'") && v.length >= 2) return v.slice(1, -1).replace(/''/g, "'")
  if (v.startsWith('"') && v.endsWith('"') && v.length >= 2) {
    return v.slice(1, -1).replace(/\\(["\\/nt])/g, (_m, c: string) => (c === 'n' ? '\n' : c === 't' ? '\t' : c))
  }
  return v
}

/**
 * The publisherName of app-update.yml as electron-builder writes it: a scalar, a block list or a flow list.
 * Throws when the key is there in a form this does not understand, so Debug never claims "off" wrongly.
 */
export function parsePublisherNames(yml: string): string[] {
  const lines = yml.split(/\r?\n/)
  const at = lines.findIndex((l) => /^publisherName\s*:/.test(l))
  if (at < 0) return []
  const rest = (lines[at] as string).replace(/^publisherName\s*:/, '').trim()
  if (rest === '' || rest === 'null' || rest === '~') {
    const items: string[] = []
    for (let i = at + 1; i < lines.length; i++) {
      const m = /^\s*-\s+(.*)$/.exec(lines[i] as string)
      if (!m) break
      items.push(unquoteYaml(m[1] as string))
    }
    return items
  }
  if (rest.startsWith('[')) {
    if (!rest.endsWith(']')) throw new Error(`app-update.yml: publisherName "${rest}" is not a list this app can read`)
    const inner = rest.slice(1, -1).trim()
    return inner === '' ? [] : inner.split(',').map(unquoteYaml)
  }
  return [unquoteYaml(rest)]
}

export function updateVerification(build: BuildSignature, publisherNames: readonly string[], configFound: boolean): UpdateVerification {
  if (!configFound) return 'no-config'
  if (publisherNames.length === 0) return build.state === 'signed' ? 'off-signed' : 'off'
  if (build.state === 'unknown') return 'active-unknown'
  if (build.state !== 'signed') return 'active-unsigned'
  return build.subject !== null && publisherMatches(publisherNames, build.subject) ? 'active' : 'mismatch'
}
