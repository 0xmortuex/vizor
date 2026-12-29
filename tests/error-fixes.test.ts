/**
 * Every error Vizor can show has a fix (src/shared/error-fixes.ts). The first block reads the source, so a new
 * error text without one fails here: put its key in the ERROR_KEYS list that fits ('own' when the sentence itself
 * says what to do, or why nothing is needed).
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import ts from 'typescript'
import { afterEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { blockedWinws, WinwsRefusedError } from '../src/main/bypass/winws-gate'
import { HelperClient } from '../src/main/helper/client'
import { setMainLanguage, t as mainT } from '../src/main/i18n'
import { MixerStore } from '../src/main/mixer/store'
import { VersionedStore } from '../src/main/versioned-store'
import { currentPress, pressed } from '../src/renderer/src/again'
import { AREA_PLACES, areaOf, ERROR_KEYS, fixForKey, FIXES, fixOf, type FixId } from '../src/shared/error-fixes'
import { errorSourceOf } from '../src/shared/error-text'
import { AUDIO_VIEWS } from '../src/shared/audio-hub'
import { betterFix, errorFixFor } from '../src/shared/friendly'
import { allKeys, i18nFor, LANGUAGES, messageOf, translate } from '../src/shared/i18n'

const SRC = path.resolve(__dirname, '../src')

/** Texts that look like errors to the scan and are not: titles, notes and pieces of a sentence. */
const NOT_ERRORS = new Set([
  'assist.ready.noReason',
  'dashboard.scenes.aStepFailed',
  'deps.error.title',
  'devwatch.journal.allowed',
  'doctor.healthMain.noReason',
  'doctor.restoreMain.unknown',
  'drift.journal.unknown',
  'driver.err.title',
  'mic.error.whyExitCode',
  'mic.error.whySignal',
  'doctor.problem.desc',
  'errors.genericTodo',
  'errors.rule.micSystems.todo',
  'errors.rule.micSystems.what',
  'games.ac.its',
  'games.cond.gateReason',
  'overlay.reason.helperError.short',
  'overlay.reason.refused.short',
  'network.nd.httpStatus',
  'network.nd.noAnswer',
  'network.nd.timeout',
  'saferun.done.format',
  'tune.exec.notPutBack',
  'updates.error.title',
  'updates.error.when'
])

function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) return e.name === 'i18n' ? [] : sources(p)
    return /\.tsx?$/.test(e.name) ? [p] : []
  })
}

/** The keys of every t('key') inside a node, also t(a ? 'x' : 'y'). */
function keysIn(node: ts.Node, sf: ts.SourceFile): string[] {
  const out: string[] = []
  const strings = (n: ts.Expression): void => {
    if (ts.isStringLiteral(n)) out.push(n.text)
    else if (ts.isConditionalExpression(n)) {
      strings(n.whenTrue)
      strings(n.whenFalse)
    }
  }
  const visit = (n: ts.Node): void => {
    if (ts.isCallExpression(n) && n.arguments[0] && /(^|\.)t$/.test(n.expression.getText(sf))) strings(n.arguments[0])
    ts.forEachChild(n, visit)
  }
  visit(node)
  return out
}

const parsed = sources(SRC).map((file) => {
  const text = fs.readFileSync(file, 'utf8')
  return { file: path.relative(SRC, file).replace(/\\/g, '/'), sf: ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS) }
})

function each(visit: (n: ts.Node, sf: ts.SourceFile, at: string) => void): void {
  for (const { file, sf } of parsed) {
    const walk = (n: ts.Node): void => {
      visit(n, sf, `${file}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`)
      ts.forEachChild(n, walk)
    }
    walk(sf)
  }
}

// Why a program is left alone, as part of a sentence ("... it is the game itself").
const PIECES = /^(tools\.protect|tune\.refusal)\./

const known = (key: string): boolean => fixForKey(key) !== undefined || NOT_ERRORS.has(key) || PIECES.test(key)

describe('every error has a fix', () => {
  it('each error that is thrown', () => {
    const missing: string[] = []
    let seen = 0
    each((n, sf, at) => {
      if (!ts.isNewExpression(n) || !/(Error|Failed|Failure)$/.test(n.expression.getText(sf))) return
      for (const key of (n.arguments ?? []).flatMap((a) => keysIn(a, sf))) {
        seen++
        if (!known(key)) missing.push(`${key} (${at})`)
      }
    })
    expect(missing).toEqual([])
    expect(seen).toBeGreaterThan(900) // the scan itself still finds them
  })

  it('each error that is kept to be shown later', () => {
    const NAME = /(errors?|problems?|failures?)$/i
    const missing: string[] = []
    each((n, sf, at) => {
      const add = (value: ts.Node): void => {
        for (const key of keysIn(value, sf)) if (!known(key)) missing.push(`${key} (${at})`)
      }
      if (ts.isPropertyAssignment(n) && NAME.test(n.name.getText(sf))) add(n.initializer)
      else if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken && NAME.test(n.left.getText(sf))) add(n.right)
      else if (ts.isCallExpression(n) && /(^|\.)(set\w*(Error|Problem|Failure)|(errors|problems)\.push)$/.test(n.expression.getText(sf))) n.arguments.forEach(add)
    })
    expect(missing).toEqual([])
  })

  it('each error that a function puts together first', () => {
    // `const problem = helperDataDirProblem(...); if (problem) throw new Error(problem)`: the scan above cannot see through that.
    const NAME = /(problem|refusal|reason|blocked|denied\w*|timeout\w*|error|message|^checkKey|^checkAssignment\w*)$/i
    const missing: string[] = []
    let seen = 0
    each((n, sf, at) => {
      if (!ts.isFunctionDeclaration(n) && !ts.isMethodDeclaration(n)) return
      if (!n.body || !NAME.test(n.name?.getText(sf) ?? '')) return
      const visit = (x: ts.Node): void => {
        if (ts.isReturnStatement(x) && x.expression) {
          for (const key of keysIn(x.expression, sf)) {
            seen++
            if (!known(key)) missing.push(`${key} (${n.name?.getText(sf)}, ${at})`)
          }
        } else if (x === n || !ts.isFunctionLike(x)) ts.forEachChild(x, visit)
      }
      visit(n)
    })
    expect(missing).toEqual([])
    expect(seen).toBeGreaterThan(80)
  })

  it('each text named like an error', () => {
    expect(allKeys('en').filter((k) => /\.(err|error|refuse|importError)\./.test(k) && !known(k))).toEqual([])
  })

  it('each red notice that shows only fixed words', () => {
    const missing: string[] = []
    each((n, sf, at) => {
      if (!ts.isJsxElement(n) && !ts.isJsxSelfClosingElement(n)) return
      const open = ts.isJsxElement(n) ? n.openingElement : n
      if (open.tagName.getText(sf) !== 'Notice' || !/tone=("danger"|\{[^}]*'danger')/.test(open.getText(sf))) return
      const all = n.getText(sf)
      // A notice with its own button shows no steps; one that shows a value ({error}) is looked up by that value.
      if (/<(Async)?Button|<a /.test(all)) return
      const keys = keysIn(n, sf)
      const shows = ts.isJsxElement(n) && n.children.some((c) => ts.isJsxExpression(c) && c.expression !== undefined && !/^\(?t\(/.test(c.expression.getText(sf)))
      if (keys.length > 0 && !shows && !keys.some(known)) missing.push(`${keys.join(', ')} (${at})`)
    })
    expect(missing).toEqual([])
  })

  it('sorts each text once', () => {
    const all = Object.values(ERROR_KEYS).flat() as string[]
    expect(all.filter((k, i) => all.indexOf(k) !== i)).toEqual([])
    expect(all.filter((k) => messageOf('en', k) === undefined)).toEqual([])
  })

  it('gives texts with the same words the same fix, so the lookup cannot mix them up', () => {
    for (const lang of LANGUAGES) {
      const byText = new Map<string, FixId>()
      const mixed: string[] = []
      for (const [id, keys] of Object.entries(ERROR_KEYS)) {
        for (const key of keys as readonly string[]) {
          const m = messageOf(lang, key)
          if (typeof m !== 'string') continue
          const other = byText.get(m)
          if (other !== undefined && other !== id) mixed.push(`${lang} ${key}: ${other} / ${id}`)
          byText.set(m, id as FixId)
        }
      }
      expect(mixed).toEqual([])
    }
  })
})

describe('the fixes', () => {
  const ids = Object.keys(FIXES) as FixId[]

  it('every fix but "own" has steps, and is used', () => {
    // Found by a system error code instead of a key (friendly.ts).
    const byCode = ['fileBusy', 'missing', 'timeout', 'micSystems', 'processList', 'protected', 'signature']
    for (const id of ids) {
      expect(fixOf(id).steps.length > 0, id).toBe(id !== 'own')
      expect((ERROR_KEYS as Record<string, readonly string[]>)[id] !== undefined || byCode.includes(id), id).toBe(true)
    }
  })

  it('every fix that opens "its own page" has a page for each of its errors', () => {
    for (const id of ids.filter((i) => fixOf(i).open === 'own')) {
      for (const key of (ERROR_KEYS as Record<string, readonly string[]>)[id] ?? []) expect(AREA_PLACES[areaOf(key)], key).toBeDefined()
    }
  })

  it('no page shows the "Error invoking remote method" wrapping: caught errors go through errorMessage()', () => {
    // sounds-engine answers the main process, not a person.
    const own = ['renderer/src/errors.ts', 'renderer/src/sounds-engine.ts']
    const raw = parsed
      .filter((f) => f.file.startsWith('renderer/') && !own.includes(f.file))
      .filter((f) => /instanceof \w+ \? \w+\.message : String\(|as Error\)\.message/.test(f.sf.text))
    expect(raw.map((f) => f.file)).toEqual([])
  })

  it('every place a button opens is there', () => {
    const app = parsed.filter((f) => f.file.startsWith('renderer/')).map((f) => f.sf.text).join('\n')
    const places = [...ids.map((i) => fixOf(i).open), ...Object.values(AREA_PLACES)].filter((p) => typeof p === 'object')
    // The tabs of a page are named in the file that draws them; the search list knows the page and view of each card.
    const pages = parsed.filter((f) => f.file.startsWith('renderer/src/pages/')).map((f) => f.sf.text)
    const entries = parsed.filter((f) => f.file.includes('/search/entries')).flatMap((f) => f.sf.text.split('\n'))
    for (const { page, tab, anchor } of places) {
      if (tab) {
        const draws = pages.filter((s) => s.includes(`<SubNavViews page="${page}"`) || new RegExp(`useSearchTab(<\\w+>)?\\('${page}'`).test(s))
        const tabs: readonly string[] = page === 'audio' ? AUDIO_VIEWS : []
        expect(tabs.includes(tab) || (page !== 'audio' && draws.some((s) => s.includes(`'${tab}'`))), `${page} › ${tab}`).toBe(true)
      }
      if (!anchor) continue
      expect(app.includes(`earchId="${anchor}"`) || app.includes(`data-search-id="${anchor}"`), `${page}: ${anchor}`).toBe(true)
      const entry = entries.find((l) => l.includes(` anchor: '${anchor}'`) && l.includes(` page: '`))
      if (!entry) continue
      expect(entry, anchor).toContain(` page: '${page}'`)
      const view = /(?:audioTab|\btab): '(\w+)'/.exec(entry)?.[1]
      if (view && tab) expect(tab, anchor).toBe(view)
    }
  })

  it('never tells anyone to run an update that was refused', () => {
    for (const key of ['updates.error.kind.signature', 'updates.error.kind.checksum']) expect(fixOf(fixForKey(key) as FixId).action).toBe('checkUpdates')
  })

  it('helps when the admin helper does not answer, the most likely reason a bypass does not start', () => {
    for (const key of ['main.helper.timeout', 'main.helper.timeoutStarting', 'main.helper.timeoutEnded']) expect(fixForKey(key), key).toBe('helperBack')
  })

  it('does not ask for admin rights again by itself after the setup failed', () => {
    for (const key of ['main.helper.taskMissing', 'main.helper.notElevated', 'main.helper.elevatedFailed', 'main.helper.autostartNotRenewed']) expect(fixOf(fixForKey(key) as FixId).resume, key).toBeUndefined()
    expect(fixOf(fixForKey('main.helper.notSetUp') as FixId).resume).toBe(true)
  })

  it('never tells anyone to weaken their protection', () => {
    for (const lang of LANGUAGES) {
      for (const key of allKeys(lang).filter((k) => k.startsWith('errors.'))) {
        expect(JSON.stringify(messageOf(lang, key)), `${lang} ${key}`).not.toMatch(
          /exclusion|exception|quarantine|real-time|turn (it|.*protection|.*antivirus) off|disable|istisna|dışlama|hariç tut|karantina|gerçek zamanlı|devre dışı/i
        )
      }
      // The errors themselves may name an antivirus, but not ask to switch it off.
      for (const key of Object.values(ERROR_KEYS).flat()) {
        expect(JSON.stringify(messageOf(lang, key)), `${lang} ${key}`).not.toMatch(
          /(add|make|create)[^.]*(exclusion|exception)|(restore|release)[^.]*quarantine|(turn|switch)[^.]*(protection|antivirus|defender)[^.]*off|(turn|switch) off[^.]*(protection|antivirus|defender)|(disable|pause)[^.]*(protection|antivirus|defender)|dışlama|hariç tut|istisna|karantinadan|(koruma|antivirüs|defender)[^.]*(kapatın|duraklatın|devre dışı)/i
        )
      }
    }
  })
})

describe('finding the fix of a text', () => {
  afterEach(() => setMainLanguage('en'))

  it('offers a reset only for a damaged file: a newer one needs an update, one in use is read again', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-errfix-'))
    try {
      const file = path.join(dir, 'x.json')
      const spec = { label: 'x.json', version: 1, schema: z.object({ version: z.literal(1) }), migrations: {}, createDefault: () => ({ version: 1 as const }) }
      const open = [() => MixerStore.open(file).loadError, () => VersionedStore.open(file, spec).loadError]
      for (const lang of LANGUAGES) {
        setMainLanguage(lang)
        const fixes = (): Array<string | undefined> =>
          open.map((load, i) => {
            const error = load() ?? ''
            return errorFixFor(i === 0 ? mainT('audio.mixer.err.storeProblem', { error }) : mainT('assist.nl.svc.loadErrorRun', { error }))?.id
          })
        fs.writeFileSync(file, 'oops')
        expect(fixes(), lang).toEqual(['resetMixer', 'resetNl'])
        fs.writeFileSync(file, '{"version":9}')
        expect(fixes(), lang).toEqual(['updateVizor', 'updateVizor'])
        fs.rmSync(file)
        // A folder in its place cannot be read, like a file another program holds.
        fs.mkdirSync(file)
        expect(fixes(), lang).toEqual(['fileLocked', 'fileLocked'])
        fs.rmdirSync(file)
      }
      // A file another program really holds: the window knows only the code, the main process made the text.
      const held = mainT('main.file.unreadable', { dataFile: file, error: 'EBUSY: resource busy or locked, open' })
      expect(betterFix({ id: 'fileBusy', area: null }, errorFixFor(held))?.id).toBe('fileLocked')
      // The words around it are made in the window; they must not outvote what the main process knows of the file.
      for (const inner of ['updateVizor', 'fileLocked'] as const) {
        for (const key of [...ERROR_KEYS.startFresh, 'audio.mixer.paused']) {
          expect(betterFix({ id: fixForKey(key) as FixId, area: null }, { id: inner, area: null })?.id, key).toBe(inner)
        }
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('works in every language, alone and inside another text', () => {
    for (const lang of LANGUAGES) {
      const text = translate(lang, 'bypass.gate.missing', { exe: 'C:\\z\\winws.exe' })
      expect(errorFixFor(text)).toEqual({ id: 'zapretGet', area: 'bypass' })
      expect(errorFixFor(`Start bypass: ${text}`)?.id).toBe('zapretGet')
    }
  })

  it('takes the cause, not the text around it, when both have a fix of their own', () => {
    const inner = translate('en', 'main.helper.notSetUp')
    const outer = translate('en', 'profiles.err.restoreStep', { step: 'Power plan', game: 'X', error: inner })
    expect(errorFixFor(outer)?.id).toBe('helper')
    // Made the other way round, as when the cause was shown before.
    translate('en', 'main.helper.notSetUp')
    expect(errorFixFor(`Dashboard: ${outer}`)?.id).toBe('helper')
  })

  it('prefers a code or an inner error over the general steps of the text around it', () => {
    const outer = (error: string): string => translate('en', 'startopts.loginItem.failed', { error })
    expect(errorFixFor(outer('???'))?.id).toBe('windows')
    expect(errorFixFor(outer("EACCES: permission denied, open 'x'"))?.id).toBe('access')
    expect(errorFixFor(outer(translate('en', 'main.helper.notSetUp')))?.id).toBe('helper')
  })

  it('knows errors of Windows and Node by their code', () => {
    const of = (s: string): string | undefined => errorFixFor(s)?.id
    expect(of("EACCES: permission denied, open 'x'")).toBe('access')
    expect(of("ENOSPC: no space left on device, write")).toBe('disk')
    expect(of('getaddrinfo ENOTFOUND github.com')).toBe('network')
    expect(of('net::ERR_INTERNET_DISCONNECTED')).toBe('network')
    expect(of('Helper check: powershell.exe did not finish in time and was stopped')).toBe('timeout')
    expect(of('something nobody has seen before')).toBeUndefined()
  })

  it('prefers a real fix over a sentence that says it all, and that over general steps', () => {
    const real = { id: 'helper', area: null } as const
    const own = { id: 'own', area: null } as const
    const wrap = { id: 'wrap', area: null } as const
    expect(betterFix(wrap, own)).toBe(own)
    expect(betterFix(own, real)).toBe(real)
    expect(betterFix(real, own)).toBe(real)
    expect(betterFix(null, null)).toBeNull()
  })

  it('says "blocked by an antivirus" for a file Windows will not run, and leaves other errors alone', () => {
    const err = blockedWinws(Object.assign(new Error('spawn UNKNOWN'), { code: 'UNKNOWN' }))
    expect(err).toBeInstanceOf(WinwsRefusedError)
    expect(errorFixFor((err as Error).message)?.id).toBe('zapretGet')
    const other = new Error('x')
    expect(blockedWinws(other)).toBe(other)
  })
})

describe('"Try again"', () => {
  it('repeats the whole press, and only one that is still being handled', async () => {
    const seen: string[] = []
    let again: ReturnType<typeof currentPress> = null
    await pressed(async () => {
      again = currentPress()
      seen.push('called')
      await Promise.resolve()
      seen.push('shown')
      expect(currentPress()).toBeNull()
    })
    expect(currentPress()).toBeNull()
    await (again as unknown as () => Promise<unknown>)()
    expect(seen).toEqual(['called', 'shown', 'called', 'shown'])
  })
})

describe('an error of the admin helper', () => {
  afterEach(() => setMainLanguage('en'))

  /** One request whose answer is the given failure. */
  async function failWith(error: string, source: ReturnType<typeof errorSourceOf>): Promise<string> {
    const socket = new PassThrough()
    const client = new HelperClient(socket as never)
    const failed = client.request({ type: 'winws.stop' }).then(
      () => 'no error',
      (err: Error) => err.message
    )
    client.receive({ kind: 'response', id: 1, ok: false, error, ...(source ? { source } : {}) })
    return failed
  }

  it('is shown in the language of the app', async () => {
    const params = { dir: 'C:\\z' }
    const english = i18nFor('en').t('bypass.gate.changed', params)
    setMainLanguage('tr')
    const shown = await failWith(english, errorSourceOf(english))
    expect(shown).toBe(mainT('bypass.gate.changed', params))
    expect(shown).not.toBe(english)
    expect(errorFixFor(shown)?.id).toBe('zapretAgain')
  })

  it('stays as it is when its text is not one of ours, or the key is unknown', async () => {
    expect(await failWith('nothing to stop', undefined)).toBe('helper: nothing to stop')
    expect(await failWith('nothing to stop', { key: 'no.such.key' })).toBe('helper: nothing to stop')
  })
})
