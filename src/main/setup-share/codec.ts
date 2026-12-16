/**
 * The code of a shared game setup: SETUP_CODE_PREFIX + base64url(deflate(setup JSON) + CRC-16), packed the way
 * Run Card codes are (packCodeBody / unpackCodeBody in src/main/runcard/codec.ts).
 *
 * A code is someone else's text: it is read strictly (size, characters, CRC, unpacked size, JSON, the schema
 * with no unknown field, the tweak and background-app allow-lists, no private-looking text) and every refusal
 * raises SetupShareError with a sentence that says what is wrong.
 */
import { t } from '../i18n'
import { packCodeBody, unpackCodeBody } from '../runcard/codec'
import { looksPrivate } from '../../shared/runcard'
import { MAX_SETUP_CODE_CHARS, MAX_SETUP_JSON_BYTES, SETUP_CODE_PREFIX, sharedSetupSchema, type SharedSetup } from '../../shared/setup-share'

export class SetupShareError extends Error {
  override name = 'SetupShareError'
}

function check(raw: unknown): SharedSetup {
  const r = sharedSetupSchema.safeParse(raw)
  if (!r.success) {
    const issue = r.error.issues[0]
    throw new SetupShareError(t('games.share.err.invalid', { detail: issue ? `${issue.path.join('.') || '(root)'}: ${issue.message}` : '' }))
  }
  if (looksPrivate(r.data.game)) throw new SetupShareError(t('games.share.err.private'))
  return r.data
}

/** The code for a setup. The setup is checked with the same rules a reader uses, so a code this app makes is always readable. */
export function encodeSetup(setup: SharedSetup): string {
  const code = SETUP_CODE_PREFIX + packCodeBody(JSON.stringify(check(setup)))
  if (code.length > MAX_SETUP_CODE_CHARS) throw new SetupShareError(t('games.share.err.tooLong', { n: code.length, max: MAX_SETUP_CODE_CHARS }))
  return code
}

export function decodeSetup(text: string): SharedSetup {
  const code = text.trim().replace(/\s+/g, '')
  if (code === '') throw new SetupShareError(t('games.share.err.empty', { prefix: SETUP_CODE_PREFIX }))
  if (code.length > MAX_SETUP_CODE_CHARS) throw new SetupShareError(t('games.share.err.tooLong', { n: code.length, max: MAX_SETUP_CODE_CHARS }))
  if (!code.startsWith(SETUP_CODE_PREFIX)) throw new SetupShareError(t('games.share.err.notCode', { prefix: SETUP_CODE_PREFIX }))
  const rest = code.slice(SETUP_CODE_PREFIX.length)
  if (!/^[A-Za-z0-9_-]+$/.test(rest)) throw new SetupShareError(t('games.share.err.chars', { prefix: SETUP_CODE_PREFIX }))
  const json = unpackCodeBody(rest, MAX_SETUP_JSON_BYTES, (problem) => new SetupShareError(problem === 'codeUnpack' ? t('games.share.err.unpack') : t(`runcard.err.${problem}`)))
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch (err) {
    throw new SetupShareError(t('games.share.err.invalid', { detail: (err as Error).message }))
  }
  return check(raw)
}
