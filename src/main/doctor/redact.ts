/**
 * Masks what should not leave the PC in a diagnostics report: the user's name, paths under
 * the user profile, the computer name, e-mail addresses and anything token-like.
 *
 * It errs on the side of hiding too much. It cannot know every private word, so the report
 * still says "read it before you share it".
 */
import { IPV4, IPV6, MAC } from '../../shared/coach'
import { t } from '../i18n'

export interface RedactOptions {
  userName: string
  /** The user's profile folder, e.g. C:\Users\Name. */
  homeDir: string
  computerName: string | null
  /** The text may be posted in public: also mask folders outside the profile, people's names in device names, and addresses. */
  forPublic?: boolean
}

export type Redactor = ((text: string) => string) & {
  /** What kinds of text were masked by this redactor so far (for the page to say). */
  readonly used: ReadonlySet<string>
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** One path separator as it appears in plain text, forward slashes, or JSON-escaped (two backslashes). */
const SEP = String.raw`(?:\\{1,2}|/)`

function homeRegex(homeDir: string): RegExp | null {
  const segments = homeDir.split(/[\\/]+/).filter((s) => s !== '')
  if (segments.length === 0) return null
  return new RegExp(`${segments.map(escapeRe).join(SEP)}(?![A-Za-z0-9_-])`, 'gi')
}

function wordRegex(word: string): RegExp {
  return new RegExp(`(?<![A-Za-z0-9])${escapeRe(word)}(?![A-Za-z0-9])`, 'gi')
}

/** Files whose name stays in the report; any other last part of a path is masked with its folder. */
const FILE_EXT = 'exe|dll|sys|json|cfg|ini|log|txt|bat|lnk'
/** The last part of a path that is not in quotes. It may hold spaces when a file, the line, ": ", " (" or " name=" ends it. */
const LAST_PART = String.raw`(?:(?:[^\\/:*?"<>|\r\n.]|\.(?!(?:${FILE_EXT})\b))*(?:\.(?:${FILE_EXT})\b|(?=[\r\n]|$|:\s| \(| [\w-]+=))|[^\\/:*?"<>|\s]*)`
const DRIVE_PATH = new RegExp(String.raw`\b[A-Za-z]:(?:[\\/][^\\/:*?"<>|\r\n]*(?=[\\/]))*[\\/]${LAST_PART}`, 'gi')
/** In quotes a path goes on to the closing quote. A single quote closes it only when no letter follows ("Anna's"). */
const inQuotes = (start: string): RegExp => new RegExp(String.raw`(?<=")${start}[^"\r\n]*(?=")|(?<=')${start}[^"\r\n]{0,1000}?(?='(?![\p{L}\d]))`, 'gu')
const QUOTED_PATH = inQuotes(String.raw`[A-Za-z]:[\\/]`)
/** First folders that say nothing about the person ("Users" is handled by the profile rules). */
const PLAIN_ROOTS = new Set(['', 'windows', 'program files', 'program files (x86)', 'programdata', 'users', 'steamlibrary', 'xboxgames'])
const NETWORK_SHARE = new RegExp(String.raw`(?<![^\s"'(=[])\\{2,4}(?![.?]\\)[^\s\\"'<>|]+(?:\\+[^\\"<>|\r\n]*(?=\\))*(?:\\+${LAST_PART})?`, 'gi')
const QUOTED_SHARE = inQuotes(String.raw`\\{2,4}(?![.?]\\)[^\s\\"'<>|]`)
/** "Headset (Anna's AirPo": Windows cuts some device names at 31 characters, so in brackets the owner alone is enough. */
const BRACKET_OWNER = /(?<=\()(?!Vizor|Windows)[^()"\r\n]{1,60}?(?=['’](?:s|n?[iıuü]n)(?![\p{L}\d])|\s+adlı\s)/giu
/** The same name cut before the "'s": no ")" within the 31 characters of a device name (30 when the cut left a space). */
const CUT_LENGTH = 31
const DEVICE_WORD = String.raw`(?:headphones?|headset|earphones?|microphone|speakers?|mikrofon\p{L}*|kulakl\p{L}*|hoparl\p{L}*)`
const DEVICE_START = String.raw`(?<![\p{L}\d])${DEVICE_WORD}(?:[ -]${DEVICE_WORD}){0,2} \(`
/** A device named after its maker holds nobody's name, and the model matters in a report. */
const MAKER = String.raw`(?:\d+- ?)?(?:realtek|usb|high definition|nvidia|amd|intel|hyperx|logitech|razer|steelseries|arctis|corsair|sony|jbl|sennheiser|jabra|steam|vb-audio|voicemeeter)(?![\p{L}])`
/** It stops before the next device name, which has an owner of its own. */
const CUT_DEVICE = new RegExp(String.raw`(?=[^)<"\r\n]{${CUT_LENGTH - 1}})(${DEVICE_START})(?!${MAKER})((?:(?!${DEVICE_START})[^)<"\r\n]){1,${CUT_LENGTH}})`, 'giu')
/** Any text can follow a cut name, so its length says where it ends. A word that goes on there is a longer name: masked to its end. */
const maskCut: Replacer = (_m, device, rest) => `${device}<name>${rest.slice(Math.max(0, CUT_LENGTH - device.length)).replace(/^[\p{L}\d]+/u, '')}`
/** "Anna's AirPods", "Anna'nın iPhone'u", "Anna adlı kullanıcının iPhone'u": phones and earbuds carry their owner's name. */
const DEVICE_OWNER =
  /(?:(?<=[("])[^()"\r\n]{1,60}?|(?<![\p{L}\d._-])[\p{L}\d._-]+)(?=['’](?:s|n?[iıuü]n)?\s+(?:airpods|beats|iphone|ipad|galaxy|buds|pixel|headset|headphones|earbuds|earphones|speaker|phone|kulakl[ıi]|hoparl|telefon)|\s+adlı kullanıcının\s)/giu
/** A Bluetooth address inside a device ID, and a USB device's serial number (IDs that Windows makes up itself have an "&"). */
const BLUETOOTH_ID = /(?<=DEV_|&)[0-9A-F]{12}(?![0-9A-Z])/gi
const USB_SERIAL = /(\bUSB\\+VID_[0-9A-F]{4}&PID_[0-9A-F]{4}\\+)(?![^\s;:,)"'\\]*&)[^\s;:,)"'\\]+/gi
/** The OBS address, and a PC on the home network that was not found. */
const NETWORK_HOST = /(\bwss?:\/\/|\bgetaddrinfo [A-Z_]+ (?=[\w-]+(?:\.(?:local|lan|home))?(?![\w.-])))([^\s/:,)]+)/g

const FILE_AT_END = new RegExp(String.raw`[\\/]([^\\/\s]+\.(?:${FILE_EXT}))\W*$`, 'i')

function maskFolders(p: string): string {
  if (PLAIN_ROOTS.has((/^..[\\/]*([^\\/]*)/.exec(p)?.[1] ?? '').toLowerCase())) return p
  const file = FILE_AT_END.exec(p)?.[1]
  return `${p.slice(0, 2)}\\<folder>${file ? `\\${file}` : ''}`
}

const SHARED_PROFILES = new Set(['public', 'default', 'all users', 'default user', 'defaultuser0'])

type Replacer = (match: string, g1: string, g2: string) => string

export function createRedactor(opts: RedactOptions): Redactor {
  const used = new Set<string>()
  const home = homeRegex(opts.homeDir)
  const user = opts.userName.trim()
  const userRe = user.length >= 3 ? wordRegex(user) : null
  const computer = opts.computerName?.trim() ?? ''
  const pcRe = computer.length >= 3 ? wordRegex(computer) : null
  // A profile name may hold spaces ("C:\Users\Some One\x") when a separator ends it, in a public report also when a quote does.
  const nameEnd = opts.forPublic ? `[\\\\/"]|'(?![A-Za-z0-9])` : '[\\\\/]'
  const otherProfile = new RegExp(`(\\bUsers${SEP})([^\\\\/"<>|:*?\\r\\n]+(?=${nameEnd})|[^\\\\/\\s"'<>|:*?]+)`, 'gi')

  // A pattern that starts with a run of characters must take each run once (a lookbehind, or match the run either way):
  // otherwise a long unbroken token takes quadratic time and freezes the main process.
  const fn = (input: string): string => {
    let text = input
    const mark = (kind: string, re: RegExp, replace: Replacer): void => {
      text = text.replace(re, (m: string, g1: string, g2: string) => {
        const out = replace(m, g1, g2)
        if (out !== m) used.add(kind)
        return out
      })
    }
    if (opts.forPublic) {
      // First: a "<user>" inside a path or a device name would end the match too early.
      mark(t('doctor.redact.folders'), QUOTED_PATH, maskFolders)
      mark(t('doctor.redact.folders'), DRIVE_PATH, maskFolders)
      mark(t('doctor.redact.folders'), QUOTED_SHARE, () => '<network share>')
      mark(t('doctor.redact.folders'), NETWORK_SHARE, () => '<network share>')
      mark(t('doctor.redact.owner'), BRACKET_OWNER, () => '<name>')
      mark(t('doctor.redact.owner'), CUT_DEVICE, maskCut)
      mark(t('doctor.redact.owner'), DEVICE_OWNER, () => '<name>')
      const addresses = t('doctor.redact.addresses')
      mark(addresses, BLUETOOTH_ID, () => '<address>')
      mark(addresses, USB_SERIAL, (_m, id) => `${id}<serial>`)
      mark(addresses, MAC, () => '<address>')
      mark(addresses, IPV4, (m) => (m.startsWith('127.') || m === '0.0.0.0' ? m : '<ip>'))
      mark(addresses, IPV6, (m) => (m === '::1' || m === '::' ? m : '<ip>'))
      mark(addresses, NETWORK_HOST, (m, before, host) => (host === 'localhost' || host.startsWith('127.') || /[<[]/.test(host) ? m : `${before}<host>`))
    }
    if (home) mark(t('doctor.redact.home'), home, () => '%USERPROFILE%')
    mark(t('doctor.redact.otherProfiles'), otherProfile, (m, prefix, name) => (SHARED_PROFILES.has(name.toLowerCase()) || name.startsWith('<') ? m : `${prefix}<user>`))
    mark(t('doctor.redact.email'), /[A-Za-z0-9._%+-]+(?:@[A-Za-z0-9.-]+\.[A-Za-z]{2,})?/g, (m) => (m.includes('@') ? '<email>' : m))
    // The computer name before the user name: "FADI-PC" must not become "<user>-PC".
    if (pcRe) mark(t('doctor.redact.computer'), pcRe, () => '<pc>')
    if (userRe) mark(t('doctor.redact.user'), userRe, () => '<user>')
    mark(t('doctor.redact.bearer'), /\b(Bearer)\s+[A-Za-z0-9._~+/=-]+/gi, (_m, scheme) => `${scheme} <secret>`)
    text = text.replace(
      /(?<![\w-])([\w-]*(?:password|passwd|pwd|secret|token|apikey|api_key|api-key))(["']?\s*[:=]\s*["']?)([^\s"',;}&<]+)/gi,
      (_m: string, key: string, sep: string) => {
        used.add(t('doctor.redact.secrets'))
        return `${key}${sep}<secret>`
      }
    )
    mark(t('doctor.redact.hex'), /\b[0-9a-fA-F]{32,}\b/g, () => '<redacted>')
    mark(t('doctor.redact.encoded'), /[A-Za-z0-9+/_-]{32,}={0,2}/g, (m) => (/\d/.test(m) && /[a-z]/.test(m) && /[A-Z]/.test(m) ? '<redacted>' : m))
    return text
  }
  return Object.assign(fn, { used })
}
