import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { dataFileSpec, inspectDataFile } from '../src/main/doctor/data-files'
import type { UpdateCheck, UpdaterPort } from '../src/main/updates/port'
import { UpdatesService, type UpdatesDeps } from '../src/main/updates/service'
import { validateIpcArgs } from '../src/main/ipc-validation'
import {
  changelogBlocks,
  classifyUpdateError,
  compareVersions,
  createDefaultUpdatesFile,
  localizeChangelog,
  parseChangelog,
  pendingWhatsNew,
  plainInline,
  recordStart,
  UPDATE_FEED,
  UPDATES_FILE,
  updatesFileSchema,
  type ChangelogEntry,
  type UpdatesSnapshot
} from '../src/shared/updates'

const ROOT = path.join(__dirname, '..')

describe('versions', () => {
  it('orders releases and pre-releases like semver', () => {
    expect(compareVersions('2.4.36', '2.4.35')).toBeGreaterThan(0)
    expect(compareVersions('2.4.36', '2.4.36')).toBe(0)
    expect(compareVersions('2.10.0', '2.9.9')).toBeGreaterThan(0)
    expect(compareVersions('2.5.0-beta.1', '2.5.0')).toBeLessThan(0)
    expect(compareVersions('2.5.0-beta.2', '2.5.0-beta.10')).toBeLessThan(0)
    expect(compareVersions('2.5.0-beta.1', '2.4.36')).toBeGreaterThan(0)
    expect(() => compareVersions('2.4', '2.4.0')).toThrow(/not a version/)
  })
})

describe("what's new", () => {
  const base = createDefaultUpdatesFile()

  it('an existing install starting a version for the first time with this file gets the notes', () => {
    const f = recordStart(base, '2.4.37', true)
    expect(f.lastRunVersion).toBe('2.4.37')
    expect(pendingWhatsNew(f)).toBe('2.4.37')
  })

  it('a first install gets no notes (it gets the setup wizard)', () => {
    const f = recordStart(base, '2.4.37', false)
    expect(f.lastRunVersion).toBe('2.4.37')
    expect(pendingWhatsNew(f)).toBeNull()
  })

  it('a newer version shows its notes once; dismissing keeps them hidden on the next start', () => {
    const first = recordStart({ ...base, lastRunVersion: '2.4.36' }, '2.4.37', false)
    expect(pendingWhatsNew(first)).toBe('2.4.37')
    const dismissed = { ...first, whatsNew: { version: '2.4.37', dismissed: true } }
    const again = recordStart(dismissed, '2.4.37', true)
    expect(again).toBe(dismissed)
    expect(pendingWhatsNew(again)).toBeNull()
  })

  it('a start on an older version (downgrade) shows nothing', () => {
    const f = recordStart({ ...base, lastRunVersion: '2.4.37', whatsNew: { version: '2.4.37', dismissed: true } }, '2.4.36', true)
    expect(f.lastRunVersion).toBe('2.4.36')
    expect(pendingWhatsNew(f)).toBeNull()
  })

  it('notes not yet dismissed stay until dismissed', () => {
    const f = recordStart({ ...base, lastRunVersion: '2.4.36' }, '2.4.37', true)
    expect(pendingWhatsNew(recordStart(f, '2.4.37', true))).toBe('2.4.37')
  })
})

describe('update errors', () => {
  it('sorts the updater errors into plain kinds', () => {
    expect(classifyUpdateError({ message: 'net::ERR_INTERNET_DISCONNECTED' })).toBe('offline')
    expect(classifyUpdateError({ message: 'getaddrinfo ENOTFOUND github.com' })).toBe('offline')
    expect(classifyUpdateError({ message: 'Unable to find latest version on GitHub, please ensure a production release exists: HttpError: 403 Forbidden "API rate limit exceeded"', code: 'ERR_UPDATER_LATEST_VERSION_NOT_FOUND' })).toBe('rate-limit')
    expect(classifyUpdateError({ message: 'HTTP error: Too Many Requests', code: 'HTTP_ERROR_429', statusCode: 429 })).toBe('rate-limit')
    expect(classifyUpdateError({ message: 'sha512 checksum mismatch, expected abc, got def', code: 'ERR_CHECKSUM_MISMATCH' })).toBe('checksum')
    expect(classifyUpdateError({ message: 'New version 2.4.37 is not signed by the application owner: x', code: 'ERR_UPDATER_INVALID_SIGNATURE' })).toBe('signature')
    expect(classifyUpdateError({ message: 'Cannot find latest.yml in the latest release artifacts', code: 'ERR_UPDATER_CHANNEL_FILE_NOT_FOUND' })).toBe('no-release')
    expect(classifyUpdateError({ message: 'something odd' })).toBe('other')
  })
})

describe('CHANGELOG.md and CHANGELOG.tr.md', () => {
  const text = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8')
  const trText = fs.readFileSync(path.join(ROOT, 'CHANGELOG.tr.md'), 'utf8')
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { version: string }
  const files = [
    { name: 'CHANGELOG.md', entries: parseChangelog(text) },
    { name: 'CHANGELOG.tr.md', entries: parseChangelog(trText, 'CHANGELOG.tr.md') }
  ]

  it.each(files)('$name has a dated entry for the version in package.json; only the next version may be written ahead of it', ({ name, entries }) => {
    const current = entries.find((e) => e.version === pkg.version)
    expect(current, `${name} needs a "## ${pkg.version} - <date>" entry`).toBeDefined()
    expect(current?.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(current?.lines.length).toBeGreaterThan(0)
    expect(entries.find((e) => e.version === '2.4.36')).toBeDefined()
    // The next release's notes are written on the branch before package.json is raised (that is a release
    // step), so at most one entry, the first, may be newer than package.json. It gets its date at release.
    const ahead = entries.filter((e) => compareVersions(e.version, pkg.version) > 0)
    expect(ahead.length, `${name}: only one entry may be ahead of package.json ${pkg.version}`).toBeLessThanOrEqual(1)
    if (ahead.length === 1) expect(entries[1]?.version).toBe(pkg.version)
    for (const e of entries) expect(e.lines.length, `${name} ${e.version} is empty`).toBeGreaterThan(0)
  })

  it.each(files)('$name lists the newest version first', ({ entries }) => {
    for (let i = 1; i < entries.length; i++) expect(compareVersions((entries[i - 1] as { version: string }).version, (entries[i] as { version: string }).version)).toBeGreaterThan(0)
  })

  it('both files have the same versions, dates and shape (sub-headings, bullets, paragraphs per entry)', () => {
    const [en, tr] = files.map((f) => f.entries) as [ChangelogEntry[], ChangelogEntry[]]
    expect(tr.map((e) => [e.version, e.date])).toEqual(en.map((e) => [e.version, e.date]))
    const shape = (e: ChangelogEntry): string[] => changelogBlocks(e.lines).map((b) => (b.kind === 'list' ? `list:${b.items.length}` : b.kind))
    for (const e of en) expect(shape(tr.find((x) => x.version === e.version) as ChangelogEntry), `CHANGELOG.tr.md ${e.version}`).toEqual(shape(e))
  })

  it('shows the notes in the UI language and marks only a version missing in Turkish as English-only', () => {
    const en = parseChangelog('## 1.0.1 - 2026-02-01\n- new\n## 1.0.0 - 2026-01-01\n- old\n')
    const tr = parseChangelog('## 1.0.0 - 2026-01-01\n- eski\n', 'CHANGELOG.tr.md')
    expect(localizeChangelog(en, null).map((e) => [e.version, e.lines, e.englishOnly])).toEqual([
      ['1.0.1', ['- new'], false],
      ['1.0.0', ['- old'], false]
    ])
    expect(localizeChangelog(en, tr).map((e) => [e.version, e.lines, e.englishOnly])).toEqual([
      ['1.0.1', ['- new'], true],
      ['1.0.0', ['- eski'], false]
    ])
    expect(() => parseChangelog('## Sürüm 1\n', 'CHANGELOG.tr.md')).toThrow(/^CHANGELOG\.tr\.md: /)
  })

  it('refuses a heading that is not a version, and a version listed twice', () => {
    expect(() => parseChangelog('## Unreleased\n- x')).toThrow(/not a/)
    expect(() => parseChangelog('## 1.0.0\n- a\n## 1.0.0\n- b')).toThrow(/twice/)
  })

  it('draws headings, lists (with continuation lines) and paragraphs', () => {
    const [e] = parseChangelog('# Changelog\nintro\n\n## 1.2.3 - 2026-01-02\n\nFirst **bold** line\nsecond line\n\n### Fixes\n- one `code`\n  continued\n- two [link](https://x)\n')
    expect(e?.version).toBe('1.2.3')
    expect(e?.date).toBe('2026-01-02')
    const blocks = changelogBlocks(e?.lines ?? [])
    expect(blocks).toEqual([
      { kind: 'paragraph', text: 'First **bold** line second line' },
      { kind: 'heading', text: 'Fixes' },
      { kind: 'list', items: ['one `code` continued', 'two [link](https://x)'] }
    ])
    expect(plainInline('First **bold** `code` [link](https://x)')).toBe('First bold code link')
  })
})

describe('build configuration', () => {
  it('electron-builder publishes to the same feed the app reads', () => {
    const yml = fs.readFileSync(path.join(ROOT, 'electron-builder.yml'), 'utf8')
    const block = /\npublish:\n((?: {2}.+\n)+)/.exec(yml)?.[1] ?? ''
    expect(block).toContain(`provider: ${UPDATE_FEED.provider}`)
    expect(block).toContain(`owner: ${UPDATE_FEED.owner}`)
    expect(block).toContain(`repo: ${UPDATE_FEED.repo}`)
  })

  it('every updates:* channel is validated at the IPC door', () => {
    expect(validateIpcArgs('updates:settings', [{ autoCheck: false, channel: 'beta' }])).toEqual([{ autoCheck: false, channel: 'beta' }])
    expect(() => validateIpcArgs('updates:settings', [{ channel: 'nightly' }])).toThrow()
    expect(() => validateIpcArgs('updates:settings', [{ url: 'https://example.com' }])).toThrow()
    expect(() => validateIpcArgs('updates:check', ['x'])).toThrow()
    expect(validateIpcArgs('updates:dismissWhatsNew', [])).toEqual([])
  })
})

// ---- the service with a fake updater

class FakePort implements UpdaterPort {
  allowPrerelease: boolean | null = null
  checks = 0
  installs = 0
  installResult = true
  next: UpdateCheck | Error = { version: '2.4.36', available: false }
  downloadGate: { resolve: () => void; reject: (e: Error) => void } | null = null
  progress: ((p: number) => void) | null = null
  setAllowPrerelease(allow: boolean): void {
    this.allowPrerelease = allow
  }
  async check(): Promise<UpdateCheck> {
    this.checks++
    await Promise.resolve()
    if (this.next instanceof Error) throw this.next
    return this.next
  }
  download(onProgress: (p: number) => void): Promise<void> {
    this.progress = onProgress
    return new Promise((resolve, reject) => {
      this.downloadGate = { resolve, reject }
    })
  }
  install(): boolean {
    this.installs++
    return this.installResult
  }
}

describe('UpdatesService', () => {
  let dir: string
  let file: string
  let port: FakePort
  let created: number
  let emitted: UpdatesSnapshot[]
  let logs: string[]
  let quits: number
  const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-updates-'))
    file = path.join(dir, UPDATES_FILE)
    port = new FakePort()
    created = 0
    emitted = []
    logs = []
    quits = 0
  })
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

  const service = (over: Partial<UpdatesDeps> = {}): UpdatesService =>
    new UpdatesService({
      filePath: file,
      currentVersion: '2.4.36',
      safeMode: false,
      isPackaged: true,
      existingInstall: true,
      gameRunning: () => false,
      createUpdater: () => {
        created++
        return port
      },
      now: () => new Date('2026-12-06T12:00:00.000Z'),
      emit: (s) => emitted.push(s),
      notInstalled: (v) => logs.push(`not installed ${v}`),
      log: { info: (l) => logs.push(`info ${l}`), error: (l) => logs.push(`error ${l}`) },
      quit: () => quits++,
      readSigning: async () => ({ build: { state: 'unsigned', status: 'NotSigned', subject: null, error: null }, publisherNames: [], configFound: true, configError: null, verification: 'off' }), // signing
      ...over
    })

  it('safe mode never creates the updater, writes the version and refuses a check', async () => {
    const s = service({ safeMode: true })
    s.startup()
    await flush()
    expect(created).toBe(0)
    expect(s.snapshot().phase).toBe('off')
    expect(s.snapshot().offReason).toBe('safe-mode')
    expect(s.snapshot().whatsNew).toBe('2.4.36')
    await expect(s.check()).rejects.toThrow(/Safe mode/)
    expect(created).toBe(0)
    expect(() => s.install()).toThrow(/No downloaded update/)
  })

  it('an unpackaged run does not check either', async () => {
    const s = service({ isPackaged: false })
    s.startup()
    await flush()
    expect(created).toBe(0)
    expect(s.snapshot().offReason).toBe('not-packaged')
    await expect(s.check()).rejects.toThrow(/installed app/)
  })

  it('checks at start when automatic checking is on, and not when it is off', async () => {
    service().startup()
    await flush()
    expect(port.checks).toBe(1)
    expect(port.allowPrerelease).toBe(false)

    port = new FakePort()
    const s = service()
    s.settings({ autoCheck: false })
    s.startup()
    await flush()
    expect(port.checks).toBe(0)
    expect(updatesFileSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8'))).autoCheck).toBe(false)
  })

  it('looks again after 6 hours, sooner after a failure, never during a game or when switched off', async () => {
    let now = Date.parse('2026-12-06T12:00:00.000Z')
    let game = false
    const s = service({ now: () => new Date(now), gameRunning: () => game })
    const tick = async (): Promise<number> => {
      s.recheckIfDue()
      await flush()
      return port.checks
    }
    await s.check()
    now += 5 * 3_600_000
    expect(await tick()).toBe(1)
    now += 3_600_000
    game = true
    expect(await tick()).toBe(1)
    game = false
    expect(await tick()).toBe(2)
    const good = port.check.bind(port)
    port.check = async () => {
      port.checks++
      throw new Error('offline')
    }
    now += 6 * 3_600_000
    expect(await tick()).toBe(3)
    port.check = good
    now += 30 * 60_000
    expect(await tick()).toBe(4)
    s.settings({ autoCheck: false })
    now += 24 * 3_600_000
    expect(await tick()).toBe(4)
  })

  it('nothing newer: current, and the check time is saved', async () => {
    const s = service()
    const r = await s.check()
    expect(r.phase).toBe('current')
    expect(r.lastCheckAt).toBe('2026-12-06T12:00:00.000Z')
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).lastCheckAt).toBe('2026-12-06T12:00:00.000Z')
  })

  it('a newer version downloads in the background, then waits for the click; install quits and installs at quit', async () => {
    port.next = { version: '2.4.37', available: true }
    const s = service()
    const r = await s.check()
    expect(r.phase).toBe('downloading')
    expect(r.availableVersion).toBe('2.4.37')
    port.progress?.(41.7)
    expect(s.snapshot().progress).toBe(41)
    // Nothing installs before the click, and not on an ordinary quit.
    s.onQuit()
    expect(port.installs).toBe(0)
    port.downloadGate?.resolve()
    await flush()
    expect(s.snapshot().phase).toBe('ready')
    expect(emitted.at(-1)?.phase).toBe('ready')
    s.onQuit()
    expect(port.installs).toBe(0)
    // A second check while ready does not ask again.
    await s.check()
    expect(port.checks).toBe(1)

    s.install()
    expect(quits).toBe(1)
    expect(port.installs).toBe(0)
    s.onQuit()
    expect(port.installs).toBe(1)
  })

  it('says at the next start when the version it closed for was not installed, once', async () => {
    port.next = { version: '2.4.37', available: true }
    const s = service()
    await s.check()
    port.downloadGate?.resolve()
    await flush()
    s.install()
    const still = service({ safeMode: true })
    still.startup()
    expect(still.snapshot().notInstalled).toBe('2.4.37')
    expect(logs).toContain('not installed 2.4.37')
    const again = service({ safeMode: true })
    again.startup()
    expect(again.snapshot().notInstalled).toBeNull()
  })

  it('says nothing when the update was installed', async () => {
    port.next = { version: '2.4.37', available: true }
    const s = service()
    await s.check()
    port.downloadGate?.resolve()
    await flush()
    s.install()
    const next = service({ safeMode: true, currentVersion: '2.4.37' })
    next.startup()
    expect(next.snapshot().notInstalled).toBeNull()
  })

  it('switching the channel drops the waiting update and asks the new channel', async () => {
    port.next = { version: '2.4.37', available: true }
    const s = service()
    await s.check()
    port.downloadGate?.resolve()
    await flush()
    expect(s.snapshot().phase).toBe('ready')
    port.next = { version: '2.4.36', available: false }
    s.settings({ channel: 'beta' })
    await flush()
    expect(port.allowPrerelease).toBe(true)
    expect(port.checks).toBe(2)
    expect(s.snapshot()).toMatchObject({ phase: 'current', availableVersion: null })
  })

  it('a download that ends after a channel switch is not offered', async () => {
    port.next = { version: '2.4.37', available: true }
    const s = service()
    await s.check()
    s.settings({ channel: 'beta' })
    port.next = { version: '2.4.36', available: false }
    port.downloadGate?.resolve()
    await flush()
    expect(s.snapshot()).toMatchObject({ phase: 'current', availableVersion: null })
  })

  it('a download that fails after a channel switch asks the new channel instead of showing the old error', async () => {
    port.next = { version: '2.4.37', available: true }
    const s = service()
    await s.check()
    s.settings({ channel: 'beta' })
    port.next = { version: '2.4.36', available: false }
    port.downloadGate?.reject(new Error('network gone'))
    await flush()
    expect(s.snapshot()).toMatchObject({ phase: 'current', lastError: null })
  })

  it('a check that fails after a channel switch asks the new channel too', async () => {
    const s = service()
    const real = port.check.bind(port)
    port.check = async () => {
      port.check = real
      s.settings({ channel: 'beta' })
      throw new Error('network gone')
    }
    port.next = { version: '2.4.36', available: false }
    await s.check()
    expect(s.snapshot()).toMatchObject({ phase: 'current', lastError: null })
  })

  it('an installer that does not start is recorded for the next start', async () => {
    port.next = { version: '2.4.37', available: true }
    port.installResult = false
    const s = service()
    await s.check()
    port.downloadGate?.resolve()
    await flush()
    s.install()
    s.onQuit()
    expect(s.snapshot().lastError?.kind).toBe('install')
    expect(service().snapshot().lastError?.kind).toBe('install')
  })

  it('a failed check is shown, saved and logged; a later good check clears it', async () => {
    port.next = Object.assign(new Error('net::ERR_INTERNET_DISCONNECTED'), {})
    const s = service()
    const r = await s.check()
    expect(r.phase).toBe('error')
    expect(r.lastError).toMatchObject({ kind: 'offline', message: 'net::ERR_INTERNET_DISCONNECTED', code: null })
    expect(logs.some((l) => l.startsWith('error updates: the check failed (offline)'))).toBe(true)
    expect(service().snapshot().lastError?.kind).toBe('offline')

    port.next = { version: '2.4.36', available: false }
    expect((await s.check()).lastError).toBeNull()
  })

  it('a failed download (bad checksum) is shown with its code', async () => {
    port.next = { version: '2.4.37', available: true }
    const s = service()
    await s.check()
    port.downloadGate?.reject(Object.assign(new Error('sha512 checksum mismatch, expected x, got y'), { code: 'ERR_CHECKSUM_MISMATCH' }))
    await flush()
    expect(s.snapshot().phase).toBe('error')
    expect(s.snapshot().lastError).toMatchObject({ kind: 'checksum', code: 'ERR_CHECKSUM_MISMATCH' })
    expect(() => s.install()).toThrow(/No downloaded update/)
  })

  it('the beta channel allows pre-releases', async () => {
    const s = service()
    s.settings({ channel: 'beta' })
    await s.check()
    expect(port.allowPrerelease).toBe(true)
    s.settings({ channel: 'stable' })
    expect(port.allowPrerelease).toBe(false)
  })

  it("dismissing What's new is saved", () => {
    const s = service()
    s.startup()
    expect(s.snapshot().whatsNew).toBe('2.4.36')
    expect(s.dismissWhatsNew().whatsNew).toBeNull()
    const again = service()
    again.startup()
    expect(again.snapshot().whatsNew).toBeNull()
  })

  it('an unreadable updates.json is not overwritten; reset keeps a copy', async () => {
    fs.writeFileSync(file, '{ not json')
    const s = service({ isPackaged: false })
    s.startup()
    expect(s.snapshot().loadError).toMatch(/not valid JSON/)
    expect(fs.readFileSync(file, 'utf8')).toBe('{ not json')
    expect(() => s.dismissWhatsNew()).toThrow(/left as it is/)
    const r = s.resetBroken()
    expect(r.loadError).toBeNull()
    expect(fs.readdirSync(dir).some((n) => n.startsWith(`${UPDATES_FILE}.broken-`))).toBe(true)
    await flush()
  })

  it('the Doctor knows updates.json', () => {
    const spec = dataFileSpec(UPDATES_FILE)
    expect(spec).not.toBeNull()
    const s = service({ isPackaged: false })
    s.startup()
    const r = inspectDataFile(spec as NonNullable<typeof spec>, fs.readFileSync(file, 'utf8'))
    expect(r.state).toBe('ok')
  })
})
