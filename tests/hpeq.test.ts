/**
 * hpeq: Headphone EQ by model. Reading AutoEq's INDEX.md and ParametricEQ.txt strictly, the search, the
 * EAPO text and preamp, the downloader's errors, and the service over a pretend EAPO folder with a fake
 * AutoEq (on/off, compare, the Game EQ's line left alone, refused files changing nothing). No network, and
 * nothing here touches the real Equalizer APO.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fakeEapoFinder } from '../src/main/footeq/eapo'
import { HpEqService } from '../src/main/hpeq/service'
import { FAKE_AUTOEQ_INDEX, FAKE_AUTOEQ_PROFILE, fakeAutoEqSource, realAutoEqSource, type AutoEqSource } from '../src/main/hpeq/source'
import { addInclude, hasInclude, removeInclude } from '../src/shared/footeq'
import {
  AUTOEQ_INDEX_URL,
  AUTOEQ_RAW_BASE,
  EAPO_HPEQ_BACKUP_FILE,
  EAPO_HPEQ_FILE,
  hpEapoText,
  hpEqFileSchema,
  hpGainDb,
  hpMaxBoostDb,
  hpModelSchema,
  hpPreamp,
  HpProfileError,
  parseIndex,
  parseParametricEq,
  profileUrl,
  searchModels,
  type HpModel
} from '../src/shared/hpeq'

let dir: string
let eapoDir: string
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-hpeq-'))
  eapoDir = path.join(dir, 'EqualizerAPO', 'config')
})
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

// ---- INDEX.md -----------------------------------------------------------------------------------------

describe('the model list', () => {
  it('reads the list items, decodes the folder and keeps the source and rig', () => {
    const models = parseIndex(FAKE_AUTOEQ_INDEX)
    expect(models).toHaveLength(6)
    expect(models[0]).toEqual({ name: 'SteelSeries Arctis Nova 5', source: 'Rtings', rig: 'Bruel & Kjaer 5128', path: 'Rtings/Bruel & Kjaer 5128 over-ear/SteelSeries Arctis Nova 5' })
    expect(models.find((m) => m.source === 'oratory1990' && m.name === 'HyperX Cloud II')?.rig).toBeNull()
    expect(models.find((m) => m.name.includes('ANC'))?.path).toBe('Rtings/Bruel & Kjaer 5128 over-ear/Logitech G Pro X (ANC Off)')
  })

  it('refuses a file that is not the index, and folder names that climb out of results/', () => {
    expect(() => parseIndex('<html>rate limited</html>')).toThrow(/no headphone models/)
    expect(() => parseIndex('- [Evil](./../../etc/passwd) by x\n')).toThrow()
    expect(hpModelSchema.safeParse({ name: 'a', source: 'b', rig: null, path: 'x/../y' }).success).toBe(false)
    expect(hpModelSchema.safeParse({ name: 'a', source: 'b', rig: null, path: 'x\\y/z' }).success).toBe(false)
  })

  it('searches every word in the name and source, best matches first', () => {
    const models = parseIndex(FAKE_AUTOEQ_INDEX)
    expect(searchModels(models, 'arctis nova 5').results.map((m) => m.name)).toEqual(['SteelSeries Arctis Nova 5'])
    expect(searchModels(models, 'NOVA').total).toBe(2)
    const hd = searchModels(models, 'hd 600 crinacle')
    expect(hd.results.map((m) => m.source)).toEqual(['crinacle'])
    expect(searchModels(models, '   ').total).toBe(0)
    expect(searchModels(models, 'sennheiser').results).toHaveLength(2)
  })

  it('builds the ParametricEQ.txt address from the folder, encoded', () => {
    const m = parseIndex(FAKE_AUTOEQ_INDEX)[0] as HpModel
    expect(profileUrl(m)).toBe(`${AUTOEQ_RAW_BASE}Rtings/Bruel%20%26%20Kjaer%205128%20over-ear/SteelSeries%20Arctis%20Nova%205/SteelSeries%20Arctis%20Nova%205%20ParametricEQ.txt`)
  })
})

// ---- ParametricEQ.txt ---------------------------------------------------------------------------------

describe('a correction file', () => {
  it('is read: preamp and every filter', () => {
    const p = parseParametricEq(FAKE_AUTOEQ_PROFILE)
    expect(p.preamp).toBe(-5.4)
    expect(p.filters).toHaveLength(7)
    expect(p.filters[0]).toEqual({ type: 'lowshelf', hz: 105, db: 2, q: 0.7 })
    expect(p.filters[5]?.type).toBe('highshelf')
  })

  it('accepts CRLF, a BOM and blank lines', () => {
    expect(parseParametricEq(`\uFEFF${FAKE_AUTOEQ_PROFILE.replace(/\n/g, '\r\n')}\r\n\r\n`).filters).toHaveLength(7)
  })

  const bad: [string, string, RegExp][] = [
    ['an Include line', 'Preamp: -3 dB\nInclude: ../../evil.txt\nFilter 1: ON PK Fc 100 Hz Gain 1 dB Q 1', /line 2/],
    ['a Device line', 'Preamp: -3 dB\nDevice: all\nFilter 1: ON PK Fc 100 Hz Gain 1 dB Q 1', /line 2/],
    ['a comment', '# hi\nPreamp: -3 dB\nFilter 1: ON PK Fc 100 Hz Gain 1 dB Q 1', /line 1/],
    ['a filter that is OFF', 'Preamp: -3 dB\nFilter 1: OFF PK Fc 100 Hz Gain 1 dB Q 1', /line 2/],
    ['another filter type', 'Preamp: -3 dB\nFilter 1: ON LP Fc 100 Hz', /line 2/],
    ['a gain out of range', 'Preamp: -3 dB\nFilter 1: ON PK Fc 100 Hz Gain 45 dB Q 1', /outside/],
    ['a frequency out of range', 'Preamp: -3 dB\nFilter 1: ON PK Fc 90000 Hz Gain 1 dB Q 1', /outside/],
    ['a Q of 0', 'Preamp: -3 dB\nFilter 1: ON PK Fc 100 Hz Gain 1 dB Q 0', /outside/],
    ['a positive preamp', 'Preamp: 6 dB\nFilter 1: ON PK Fc 100 Hz Gain 1 dB Q 1', /preamp/],
    ['no preamp', 'Filter 1: ON PK Fc 100 Hz Gain 1 dB Q 1', /before the Preamp/],
    ['no filters', 'Preamp: -3 dB\n', /no filters/],
    ['two preamps', 'Preamp: -3 dB\nPreamp: -3 dB\nFilter 1: ON PK Fc 100 Hz Gain 1 dB Q 1', /second Preamp/],
    ['an HTML page', '<!DOCTYPE html><html>', /line 1/],
    ['too many filters', `Preamp: -3 dB\n${Array.from({ length: 21 }, (_, i) => `Filter ${i + 1}: ON PK Fc 100 Hz Gain 1 dB Q 1`).join('\n')}`, /more than 20/]
  ]
  for (const [what, text, why] of bad) {
    it(`is refused with ${what}`, () => {
      expect(() => parseParametricEq(text)).toThrow(HpProfileError)
      expect(() => parseParametricEq(text)).toThrow(why)
    })
  }

  it('is refused when it is too big', () => {
    expect(() => parseParametricEq(`Preamp: -3 dB\n${' '.repeat(20000)}`)).toThrow(/too big/)
  })
})

// ---- preamp and EAPO text -----------------------------------------------------------------------------

describe('the preamp and vizor-headphone.txt', () => {
  const profile = parseParametricEq(FAKE_AUTOEQ_PROFILE)
  const model = parseIndex(FAKE_AUTOEQ_INDEX)[0] as HpModel

  it('the preamp written covers the highest boost, and is never above AutoEq’s', () => {
    const pre = hpPreamp(profile)
    expect(pre).toBeLessThanOrEqual(profile.preamp)
    expect(pre).toBeLessThanOrEqual(-hpMaxBoostDb(profile.filters) + 0.001)
    for (let i = 0; i <= 200; i++) {
      const f = 20 * Math.pow(1000, i / 200)
      expect(hpGainDb(profile.filters, f) + pre).toBeLessThanOrEqual(0.05)
    }
    // A file whose own preamp is too small gets Vizor's lower one.
    const weak = { preamp: -0.5, filters: [{ type: 'peak' as const, hz: 1000, db: 6, q: 1 }] }
    expect(hpPreamp(weak)).toBeCloseTo(-6, 1)
  })

  it('writes the credit, Device: all, the preamp and the filters', () => {
    const text = hpEapoText(model, profile, null)
    expect(text).toContain('# Model: SteelSeries Arctis Nova 5, measured by Rtings on Bruel & Kjaer 5128')
    expect(text).toContain('AutoEq (https://github.com/jaakkopasanen/AutoEq, MIT license)')
    expect(text).toContain('Device: all\r\nPreamp: ')
    expect(text).toContain('Filter: ON LSC Fc 105 Hz Gain 2 dB Q 0.7\r\n')
    expect(text.split('\r\n').filter((l) => l.startsWith('Filter:'))).toHaveLength(7)
    // Every line Vizor writes reads back the same.
    const back = parseParametricEq(text.split('\r\n').filter((l) => /^(Preamp|Filter)/.test(l)).join('\n'))
    expect(back.filters).toEqual(profile.filters)
  })

  it('limits it to one device and ends with Device: all', () => {
    const text = hpEapoText(model, profile, { id: '{0.0.0.00000000}.{aaaa-bbbb}', name: 'Headset\r\nInclude: x' })
    expect(text).toContain('# Only for: Headset  Include: x\r\nDevice: {aaaa-bbbb}\r\n')
    expect(text.trimEnd().endsWith('Device: all')).toBe(true)
    expect(() => hpEapoText(model, profile, { id: 'nope', name: 'x' })).toThrow(/not a playback device/)
  })

  it('bypass (Compare) keeps only comments', () => {
    const text = hpEapoText(model, profile, null, true)
    expect(text.split('\r\n').filter((l) => l !== '' && !l.startsWith('#'))).toEqual([])
  })

  it('the include helpers work for the headphone file and leave vizor.txt alone', () => {
    const both = addInclude(addInclude('Preamp: 0 dB\r\n').text, EAPO_HPEQ_FILE).text
    expect(both).toBe('Preamp: 0 dB\r\nInclude: vizor.txt\r\nInclude: vizor-headphone.txt\r\n')
    expect(hasInclude(both, EAPO_HPEQ_FILE)).toBe(true)
    expect(removeInclude(both, EAPO_HPEQ_FILE).text).toBe('Preamp: 0 dB\r\nInclude: vizor.txt\r\n')
    expect(removeInclude(both).text).toBe('Preamp: 0 dB\r\nInclude: vizor-headphone.txt\r\n')
  })

  it('hpeq.json needs a correction with a model, and a model to be on', () => {
    const base = { version: 1, enabled: false, model: null, profile: null, device: null, indexFetchedAt: null, profileFetchedAt: null }
    expect(hpEqFileSchema.safeParse(base).success).toBe(true)
    expect(hpEqFileSchema.safeParse({ ...base, enabled: true }).success).toBe(false)
    expect(hpEqFileSchema.safeParse({ ...base, model }).success).toBe(false)
  })
})

// ---- the downloader -----------------------------------------------------------------------------------

describe('the AutoEq downloader', () => {
  const answer = (body: string, init: ResponseInit = {}): Promise<Response> => Promise.resolve(new Response(body, init))

  it('returns the text, and only fetches AutoEq addresses', async () => {
    const urls: string[] = []
    const src = realAutoEqSource((url) => {
      urls.push(url)
      return answer('hello')
    })
    await expect(src.fetchText(AUTOEQ_INDEX_URL, 100)).resolves.toBe('hello')
    await expect(src.fetchText('https://example.com/x', 100)).rejects.toThrow(/not an AutoEq address/)
    expect(urls).toEqual([AUTOEQ_INDEX_URL])
  })

  it('says why it cannot reach AutoEq: offline, 404, other status, too big, timeout', async () => {
    const offline = realAutoEqSource(() => Promise.reject(new Error('net::ERR_INTERNET_DISCONNECTED')))
    await expect(offline.fetchText(AUTOEQ_INDEX_URL, 100)).rejects.toThrow('Can’t reach AutoEq: net::ERR_INTERNET_DISCONNECTED')
    await expect(realAutoEqSource(() => answer('', { status: 404 })).fetchText(AUTOEQ_INDEX_URL, 100)).rejects.toThrow(/Can’t reach AutoEq: .*404/)
    await expect(realAutoEqSource(() => answer('', { status: 503 })).fetchText(AUTOEQ_INDEX_URL, 100)).rejects.toThrow(/error 503/)
    await expect(realAutoEqSource(() => answer('x'.repeat(200))).fetchText(AUTOEQ_INDEX_URL, 100)).rejects.toThrow(/too big/)
    const slow = realAutoEqSource((_u, init) => new Promise((_r, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason as Error))), 20)
    await expect(slow.fetchText(AUTOEQ_INDEX_URL, 100)).rejects.toThrow(/no answer within/)
  })
})

// ---- the service --------------------------------------------------------------------------------------

const USER_CONFIG = 'Preamp: -2 dB\r\nInclude: example.txt\r\n'

function setup(source: AutoEqSource = fakeAutoEqSource(), eapo: string | null = eapoDir) {
  if (eapo !== null && !fs.existsSync(path.join(eapo, 'config.txt'))) {
    fs.mkdirSync(eapo, { recursive: true })
    fs.writeFileSync(path.join(eapo, 'config.txt'), USER_CONFIG)
  }
  const logs: string[] = []
  let changes = 0
  const svc = new HpEqService({
    filePath: path.join(dir, 'hpeq.json'),
    cacheDir: path.join(dir, 'autoeq-cache'),
    finder: fakeEapoFinder(eapo, () => []),
    source,
    safeMode: false,
    now: () => new Date('2026-12-08T10:00:00Z'),
    log: (l) => logs.push(l),
    changed: () => changes++
  })
  return { svc, logs, changes: () => changes }
}
const cfg = (): string => fs.readFileSync(path.join(eapoDir, 'config.txt'), 'utf8')
const hpFile = (): string => fs.readFileSync(path.join(eapoDir, EAPO_HPEQ_FILE), 'utf8')

describe('HpEqService', () => {
  it('downloads the list once, keeps it in the cache, and searches it', async () => {
    const requests: string[] = []
    const { svc } = setup(fakeAutoEqSource('ok', requests))
    const r = await svc.search('arctis')
    expect(r.total).toBe(2)
    expect(r.indexFetchedAt).toBe('2026-12-08T10:00:00.000Z')
    await svc.search('hyperx')
    expect(requests).toEqual([AUTOEQ_INDEX_URL])
    expect(fs.existsSync(path.join(dir, 'autoeq-cache', 'INDEX.md'))).toBe(true)
    // A new service (next start) uses the copy, no request.
    const again = setup(fakeAutoEqSource('ok', requests))
    expect((await again.svc.search('nova')).total).toBe(2)
    expect(requests).toHaveLength(1)
  })

  it('offline: says it cannot reach AutoEq and writes nothing', async () => {
    const { svc } = setup(fakeAutoEqSource('offline'))
    await expect(svc.search('arctis')).rejects.toThrow(/Can’t reach AutoEq/)
    expect(fs.existsSync(path.join(dir, 'autoeq-cache'))).toBe(false)
    expect(fs.existsSync(path.join(dir, 'hpeq.json'))).toBe(false)
  })

  it('chooses a listed model: downloads, checks and keeps the correction; nothing in EAPO while off', async () => {
    const { svc } = setup()
    const m = (await svc.search('arctis nova 5')).results[0] as HpModel
    const s = await svc.choose(m)
    expect(s.file.model).toEqual(m)
    expect(s.file.profile?.filters).toHaveLength(7)
    expect(s.rawProfile).toBe(FAKE_AUTOEQ_PROFILE)
    expect(s.preamp).toBeLessThanOrEqual(-5.4)
    expect(cfg()).toBe(USER_CONFIG)
    expect(fs.existsSync(path.join(eapoDir, EAPO_HPEQ_FILE))).toBe(false)
  })

  it('refuses a model that is not in the list (the page cannot send any path)', async () => {
    const { svc } = setup()
    await svc.search('x')
    await expect(svc.choose({ name: 'Evil', source: 'x', rig: null, path: 'x/Evil' })).rejects.toThrow(/not in the downloaded model list/)
  })

  it('a refused correction changes nothing', async () => {
    const good = fakeAutoEqSource()
    const src: AutoEqSource = {
      fetchText: (url, max) => (url.endsWith('ParametricEQ.txt') ? Promise.resolve('Preamp: -3 dB\nInclude: C:\\evil.txt\n') : good.fetchText(url, max))
    }
    const { svc } = setup(src)
    const m = (await svc.search('hyperx')).results[0] as HpModel
    await expect(svc.choose(m)).rejects.toThrow(/was refused, nothing was changed: line 2/)
    expect((await svc.state()).file.model).toBeNull()
    expect(fs.existsSync(path.join(dir, 'autoeq-cache', 'profiles'))).toBe(false)
  })

  it('on: writes the file, then adds its line (copy kept); off removes exactly that line', async () => {
    const { svc } = setup()
    await expect(svc.setEnabled(true)).rejects.toThrow(/Choose your headphones first/)
    expect(cfg()).toBe(USER_CONFIG)
    await svc.choose((await svc.search('hyperx')).results[0] as HpModel)
    const on = await svc.setEnabled(true)
    expect(on.file.enabled).toBe(true)
    expect(on.includePresent).toBe(true)
    expect(cfg()).toBe(`${USER_CONFIG}Include: vizor-headphone.txt\r\n`)
    expect(fs.readFileSync(path.join(eapoDir, EAPO_HPEQ_BACKUP_FILE), 'utf8')).toBe(USER_CONFIG)
    expect(hpFile()).toContain('HyperX Cloud II')
    expect(hpFile()).toContain('Filter: ON PK Fc 500 Hz Gain 3.5 dB Q 1.2')
    const off = await svc.setEnabled(false)
    expect(off.file.enabled).toBe(false)
    expect(cfg()).toBe(USER_CONFIG)
    expect(hpFile()).toBe('')
  })

  it('stacks with the Game EQ: its line and vizor.txt are never touched', async () => {
    const { svc } = setup()
    const withGame = addInclude(USER_CONFIG).text
    fs.writeFileSync(path.join(eapoDir, 'config.txt'), withGame)
    fs.writeFileSync(path.join(eapoDir, 'vizor.txt'), 'game')
    await svc.choose((await svc.search('hyperx')).results[0] as HpModel)
    await svc.setEnabled(true)
    expect(cfg()).toBe(`${withGame}Include: vizor-headphone.txt\r\n`)
    await svc.setEnabled(false)
    expect(cfg()).toBe(withGame)
    expect(fs.readFileSync(path.join(eapoDir, 'vizor.txt'), 'utf8')).toBe('game')
  })

  it('Compare bypasses for a moment and puts it back; quit and the next start put it back too', async () => {
    const { svc } = setup()
    await expect(svc.compare(true)).rejects.toThrow(/Turn the headphone EQ on first/)
    await svc.choose((await svc.search('hyperx')).results[0] as HpModel)
    await svc.setEnabled(true)
    const full = hpFile()
    const c = await svc.compare(true)
    expect(c.comparing).toBe(true)
    expect(hpFile()).not.toContain('Filter:')
    expect(cfg()).toContain('Include: vizor-headphone.txt')
    expect((await svc.compare(false)).comparing).toBe(false)
    expect(hpFile()).toBe(full)

    await svc.compare(true)
    svc.endCompareSync()
    expect(hpFile()).toBe(full)

    // A crash while comparing: the next start writes the correction again.
    await svc.compare(true)
    const next = setup()
    await next.svc.start()
    expect(hpFile()).toBe(full)
    expect(next.logs.join('\n')).toMatch(/written again/)
  })

  it('start changes nothing when off or when the file already matches', async () => {
    const { svc } = setup()
    await svc.start()
    expect(fs.existsSync(path.join(eapoDir, EAPO_HPEQ_FILE))).toBe(false)
    await svc.choose((await svc.search('hyperx')).results[0] as HpModel)
    await svc.setEnabled(true)
    const next = setup()
    await next.svc.start()
    expect(next.logs).toEqual([])
  })

  it('choosing another model while on rewrites the file; the device limits it', async () => {
    const { svc } = setup()
    await svc.choose((await svc.search('hyperx')).results[0] as HpModel)
    await svc.setEnabled(true)
    await svc.choose((await svc.search('hd 600 crinacle')).results[0] as HpModel)
    expect(hpFile()).toContain('Sennheiser HD 600, measured by crinacle on GRAS 43AG-7')
    await svc.setDevice({ id: '{0.0.0.00000000}.{abcd}', name: 'Headset' })
    expect(hpFile()).toContain('Device: {abcd}')
    expect((await svc.state()).file.device?.name).toBe('Headset')
  })

  it('without Equalizer APO: search works, turning on says it is not installed', async () => {
    const { svc } = setup(fakeAutoEqSource(), null)
    const s = await svc.state()
    expect(s.eapo.status).toBe('missing')
    await svc.choose((await svc.search('hyperx')).results[0] as HpModel)
    await expect(svc.setEnabled(true)).rejects.toThrow(/not installed/)
  })

  it('a damaged cached list is reported, and downloading it again fixes it', async () => {
    const { svc } = setup()
    fs.mkdirSync(path.join(dir, 'autoeq-cache'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'autoeq-cache', 'INDEX.md'), 'garbage')
    await expect(svc.search('nova')).rejects.toThrow(/could not be read/)
    await svc.refreshIndex()
    expect((await svc.search('nova')).total).toBe(2)
  })

  it('a damaged hpeq.json refuses changes until it is reset', async () => {
    fs.writeFileSync(path.join(dir, 'hpeq.json'), '{ nope')
    const { svc } = setup()
    const s = await svc.state()
    expect(s.loadError).toMatch(/not valid JSON/)
    await expect(svc.setEnabled(true)).rejects.toThrow(/hpeq.json could not be read/)
    expect((await svc.resetBroken()).loadError).toBeNull()
  })
})
