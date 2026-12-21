import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { signingPlan, SigningConfigError, UNSIGNED_SHIPPED_EXES } from '../scripts/signing.mjs'
import { readUpdateSigning } from '../src/main/updates/signing'
import { UpdatesService } from '../src/main/updates/service'
import { buildSignatureFrom, parseDn, parsePublisherNames, publisherMatches, unknownBuildSignature, updateVerification } from '../src/shared/update-signing'
import { UPDATES_FILE, type UpdatesSnapshot } from '../src/shared/updates'
import { en } from '../src/shared/i18n/en'
import { tr } from '../src/shared/i18n/tr'

const ROOT = path.join(__dirname, '..')

const STORE = { VIZOR_SIGN_CERT_SHA1: 'ab cd ef 01 23 45 67 89 ab cd ef 01 23 45 67 89 ab cd ef 01', VIZOR_SIGN_PUBLISHER: 'Open Source Developer, Test Person' }
const AZURE = {
  VIZOR_AZURE_SIGNING_ENDPOINT: 'https://weu.codesigning.azure.net',
  VIZOR_AZURE_SIGNING_ACCOUNT: 'vizorsign',
  VIZOR_AZURE_SIGNING_PROFILE: 'vizorpublic',
  VIZOR_SIGN_PUBLISHER: 'Test Person',
  AZURE_TENANT_ID: 't',
  AZURE_CLIENT_ID: 'c',
  AZURE_CLIENT_SECRET: 's'
}

describe('build signing plan (scripts/signing.mts)', () => {
  it('no variables: an unsigned build that says so, with no publisher for the updater', () => {
    const p = signingPlan({})
    expect(p.mode).toBe('unsigned')
    expect(p.banner).toMatch(/^UNSIGNED BUILD/)
    expect(p.publisher).toBeNull()
    expect(p.config.forceCodeSigning).toBe(false)
    expect(p.config.win.verifyUpdateCodeSignature).toBe(false)
    expect(p.config.win.signtoolOptions).toBeUndefined()
    expect(p.config.win.azureSignOptions).toBeUndefined()
  })

  it('build:signed (require) fails when nothing is set', () => {
    expect(() => signingPlan({}, { require: true })).toThrow(SigningConfigError)
    expect(() => signingPlan({ VIZOR_SIGN_PUBLISHER: 'x' }, { require: true })).toThrow(/needs signing variables/)
  })

  it('a certificate from the Windows store: forced signing, SHA-256 only, publisher for app-update.yml', () => {
    const p = signingPlan(STORE, { require: true })
    expect(p.mode).toBe('store')
    expect(p.banner).toMatch(/^SIGNED BUILD/)
    expect(p.publisher).toEqual([STORE.VIZOR_SIGN_PUBLISHER])
    expect(p.config.forceCodeSigning).toBe(true)
    expect(p.config.win.verifyUpdateCodeSignature).toBe(true)
    expect(p.config.win.signtoolOptions).toEqual({
      signingHashAlgorithms: ['sha256'],
      certificateSha1: 'ABCDEF0123456789ABCDEF0123456789ABCDEF01',
      publisherName: [STORE.VIZOR_SIGN_PUBLISHER]
    })
    expect(signingPlan({ ...STORE, VIZOR_SIGN_TIMESTAMP_URL: 'http://time.certum.pl' }).config.win.signtoolOptions).toMatchObject({ rfc3161TimeStampServer: 'http://time.certum.pl' })
  })

  it('Azure Artifact Signing: azureSignOptions with the publisher', () => {
    const p = signingPlan(AZURE)
    expect(p.mode).toBe('azure')
    expect(p.config.forceCodeSigning).toBe(true)
    expect(p.config.win.azureSignOptions).toEqual({
      publisherName: 'Test Person',
      endpoint: AZURE.VIZOR_AZURE_SIGNING_ENDPOINT,
      codeSigningAccountName: 'vizorsign',
      certificateProfileName: 'vizorpublic'
    })
  })

  it('several publishers (moving to a new certificate name) all go into app-update.yml', () => {
    const p = signingPlan({ ...STORE, VIZOR_SIGN_PUBLISHER: 'Old Name | New Name' })
    expect(p.publisher).toEqual(['Old Name', 'New Name'])
    expect(p.config.win.signtoolOptions).toMatchObject({ publisherName: ['Old Name', 'New Name'] })
    expect(p.banner).toContain('"Old Name" or "New Name"')
    expect(() => signingPlan({ ...STORE, VIZOR_SIGN_PUBLISHER: ' | ' })).toThrow(/names no publisher/)
    expect(() => signingPlan({ ...AZURE, VIZOR_SIGN_PUBLISHER: 'A | B' })).toThrow(/exactly one name/)
  })

  it('a certificate file through electron-builder variables is recognised, not reported as unsigned', () => {
    const p = signingPlan({ WIN_CSC_LINK: 'C:\\certs\\vizor.pfx', WIN_CSC_KEY_PASSWORD: 'pw' })
    expect(p.mode).toBe('pfx')
    expect(p.config.forceCodeSigning).toBe(true)
    expect(p.config.win.signtoolOptions).toEqual({ signingHashAlgorithms: ['sha256'] })
    expect(() => signingPlan({ CSC_LINK: 'x.pfx' })).toThrow(/CSC_KEY_PASSWORD/)
  })

  it('half-set or conflicting variables stop the build with the names of what is missing', () => {
    expect(() => signingPlan({ VIZOR_SIGN_CERT_SHA1: STORE.VIZOR_SIGN_CERT_SHA1 })).toThrow(/half configured: VIZOR_SIGN_PUBLISHER is not set/)
    const partial: Record<string, string> = { ...AZURE }
    delete partial.AZURE_CLIENT_SECRET
    delete partial.VIZOR_AZURE_SIGNING_PROFILE
    expect(() => signingPlan(partial)).toThrow(/VIZOR_AZURE_SIGNING_PROFILE, AZURE_CLIENT_SECRET are not set/)
    expect(() => signingPlan({ ...STORE, ...AZURE })).toThrow(/more than one way/)
    expect(() => signingPlan({ ...STORE, VIZOR_SIGN_CERT_SHA1: 'not-a-thumbprint' })).toThrow(/40 hexadecimal/)
    // Blank values count as not set.
    expect(signingPlan({ VIZOR_SIGN_CERT_SHA1: '  ', VIZOR_SIGN_PUBLISHER: '' }).mode).toBe('unsigned')
  })

  it('the hash-pinned engines and PresentMon are never re-signed, in every mode', () => {
    for (const env of [{}, STORE, AZURE]) {
      const exts = signingPlan(env).config.win.signExts as string[]
      expect(exts).toEqual(UNSIGNED_SHIPPED_EXES.map((n) => `!${n}`))
    }
    // Every exe the build ships besides the app exe is in the list.
    const yml = fs.readFileSync(path.join(ROOT, 'electron-builder.yml'), 'utf8')
    const shipped = [...yml.matchAll(/from: engine-bundle\/(.+\.exe)/g)].map((m) => m[1])
    expect(shipped.length).toBe(3)
    for (const exe of shipped) expect(UNSIGNED_SHIPPED_EXES).toContain(exe)
    expect(fs.readdirSync(path.join(ROOT, 'resources', 'presentmon')).filter((f) => f.endsWith('.exe'))).toEqual(['PresentMon.exe'])
  })

  it('pnpm build uses the signing config, and build:signed checks first', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> }
    expect(pkg.scripts.build).toContain('electron-builder --config electron-builder.config.ts')
    expect(pkg.scripts['build:signed']).toMatch(/^node scripts\/signing\.mts --require && pnpm run build$/)
    const cfg = fs.readFileSync(path.join(ROOT, 'electron-builder.config.ts'), 'utf8')
    expect(cfg).toContain("extends: 'file:electron-builder.yml'")
  })
})

describe('update signing rules (src/shared/update-signing.ts)', () => {
  const signed = buildSignatureFrom({ status: 'Valid', subject: 'CN="Open Source Developer, Test Person", O=Open Source Developer, L=Istanbul, C=TR' })
  const unsigned = buildSignatureFrom({ status: 'NotSigned', subject: null })

  it('reads the Windows signature status', () => {
    expect(signed.state).toBe('signed')
    expect(unsigned.state).toBe('unsigned')
    expect(buildSignatureFrom({ status: 'HashMismatch', subject: 'CN=x' }).state).toBe('invalid')
    expect(unknownBuildSignature('PowerShell failed').state).toBe('unknown')
  })

  it('parses distinguished names like electron-updater does', () => {
    const dn = parseDn('CN="Open Source Developer, Test Person", O=Org\\, Inc., C=TR')
    expect(dn.get('CN')).toBe('Open Source Developer, Test Person')
    expect(dn.get('O')).toBe('Org, Inc.')
    expect(dn.get('C')).toBe('TR')
    expect(parseDn('Test Person').size).toBe(0)
    expect(parseDn('Open Source Developer, Test Person').size).toBe(0)
  })

  it('matches a publisher by CN or by every part of a full DN', () => {
    expect(publisherMatches(['Open Source Developer, Test Person'], signed.subject as string)).toBe(true)
    expect(publisherMatches(['CN=Open Source Developer\\, Test Person, C=TR'], signed.subject as string)).toBe(true)
    expect(publisherMatches(['CN=Open Source Developer\\, Test Person, C=DE'], signed.subject as string)).toBe(false)
    expect(publisherMatches(['Test Person'], signed.subject as string)).toBe(false)
    expect(publisherMatches(['Someone else', 'Open Source Developer, Test Person'], signed.subject as string)).toBe(true)
  })

  it('reads publisherName from app-update.yml in every form electron-builder writes', () => {
    const base = 'owner: 0xmortuex\nrepo: vizor\nprovider: github\nupdaterCacheDirName: vizor-updater\n'
    expect(parsePublisherNames(base)).toEqual([])
    expect(parsePublisherNames(`${base}publisherName:\n  - Test Person\n`)).toEqual(['Test Person'])
    expect(parsePublisherNames(`publisherName:\n  - 'Open Source Developer, Test Person'\n  - "B \\"q\\""\n${base}`)).toEqual(['Open Source Developer, Test Person', 'B "q"'])
    expect(parsePublisherNames(`${base}publisherName: Test Person\r\n`)).toEqual(['Test Person'])
    expect(parsePublisherNames(`${base}publisherName: ['A', B]\n`)).toEqual(['A', 'B'])
    expect(() => parsePublisherNames(`${base}publisherName: [A, B\n`)).toThrow(/not a list/)
  })

  it('verification is on exactly when app-update.yml names a publisher, and flags the odd cases', () => {
    const names = ['Open Source Developer, Test Person']
    expect(updateVerification(signed, names, true)).toBe('active')
    expect(updateVerification(signed, ['Someone else'], true)).toBe('mismatch')
    expect(updateVerification(unsigned, names, true)).toBe('active-unsigned')
    expect(updateVerification(unknownBuildSignature('x'), names, true)).toBe('active-unknown')
    expect(updateVerification(unsigned, [], true)).toBe('off')
    expect(updateVerification(signed, [], true)).toBe('off-signed')
    expect(updateVerification(unsigned, [], false)).toBe('no-config')
  })
})

describe('readUpdateSigning (src/main/updates/signing.ts)', () => {
  const enoent = (): string => {
    throw Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' })
  }

  it('a signed installed build with a publisher: active', async () => {
    const info = await readUpdateSigning({
      exePath: 'C:\\Program Files\\Vizor\\Vizor.exe',
      appUpdateYml: 'C:\\Program Files\\Vizor\\resources\\app-update.yml',
      readSignature: async () => ({ status: 'Valid', subject: 'CN=Test Person, C=TR' }),
      readFile: () => 'provider: github\npublisherName:\n  - Test Person\n'
    })
    expect(info.verification).toBe('active')
    expect(info.publisherNames).toEqual(['Test Person'])
    expect(info.build.subject).toBe('CN=Test Person, C=TR')
  })

  it('an unsigned build: off; a dev run without app-update.yml: no-config', async () => {
    const notSigned = async (): Promise<{ status: string; subject: null }> => ({ status: 'NotSigned', subject: null })
    expect((await readUpdateSigning({ exePath: 'a', appUpdateYml: 'b', readSignature: notSigned, readFile: () => 'provider: github\n' })).verification).toBe('off')
    const dev = await readUpdateSigning({ exePath: 'a', appUpdateYml: 'b', readSignature: notSigned, readFile: enoent })
    expect(dev.verification).toBe('no-config')
    expect(dev.configFound).toBe(false)
  })

  it('a failed signature check is "unknown" with its reason, never "unsigned"', async () => {
    const info = await readUpdateSigning({
      exePath: 'a',
      appUpdateYml: 'b',
      readSignature: async () => {
        throw new Error('PowerShell timed out')
      },
      readFile: () => 'publisherName:\n  - Test Person\n'
    })
    expect(info.build).toEqual({ state: 'unknown', status: null, subject: null, error: 'PowerShell timed out' })
    expect(info.verification).toBe('active-unknown')
  })

  it('an unreadable app-update.yml is reported, not taken as "off"', async () => {
    const info = await readUpdateSigning({
      exePath: 'a',
      appUpdateYml: 'b',
      readSignature: async () => ({ status: 'NotSigned', subject: null }),
      readFile: () => {
        throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' })
      }
    })
    expect(info.verification).toBe('unknown')
    expect(info.configError).toMatch(/EACCES/)
  })
})

describe('UpdatesService signing state', () => {
  let dir: string
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-signing-'))
  })
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

  const make = (readSigning: () => Promise<never> | ReturnType<typeof readUpdateSigning>, emitted: UpdatesSnapshot[], logs: string[], safeMode = true): UpdatesService =>
    new UpdatesService({
      filePath: path.join(dir, UPDATES_FILE),
      currentVersion: '2.4.36',
      safeMode,
      isPackaged: true,
      existingInstall: true,
      gameRunning: () => false,
      createUpdater: () => {
        throw new Error('not in this test')
      },
      now: () => new Date('2026-12-06T12:00:00.000Z'),
      emit: (s) => emitted.push(s),
      notInstalled: () => undefined,
      log: { info: (l) => logs.push(`info ${l}`), error: (l) => logs.push(`error ${l}`) },
      quit: () => undefined,
      readSigning
    })

  it('reads it once at startup (also in safe mode), shows it in the snapshot and logs it', async () => {
    const emitted: UpdatesSnapshot[] = []
    const logs: string[] = []
    let reads = 0
    const s = make(
      async () => {
        reads++
        return { build: buildSignatureFrom({ status: 'Valid', subject: 'CN=Test Person' }), publisherNames: ['Someone else'], configFound: true, configError: null, verification: 'mismatch' as const }
      },
      emitted,
      logs
    )
    expect(s.snapshot().signing).toBeNull()
    s.startup()
    await new Promise((r) => setTimeout(r, 0))
    expect(reads).toBe(1)
    expect(s.snapshot().signing?.verification).toBe('mismatch')
    expect(emitted.at(-1)?.signing?.build.state).toBe('signed')
    expect(logs.some((l) => l.startsWith('info updates: this build is signed (CN=Test Person); publisher verification: mismatch (requires Someone else)'))).toBe(true)
    expect(logs.some((l) => l.startsWith('error updates: app-update.yml requires a publisher this build is not signed by'))).toBe(true)
  })

  it('a failure to read it is shown and logged', async () => {
    const emitted: UpdatesSnapshot[] = []
    const logs: string[] = []
    const s = make(() => Promise.reject(new Error('boom')), emitted, logs)
    s.startup()
    await new Promise((r) => setTimeout(r, 0))
    expect(s.snapshot().signing).toBeNull()
    expect(s.snapshot().signingError).toBe('boom')
    expect(logs).toContain('error updates: could not read the signing state: boom')
  })
})

describe('signing strings', () => {
  it('every Debug string exists in English and Turkish', () => {
    const keys = Object.keys(en.updates).filter((k) => k.startsWith('debug.build') || k.startsWith('debug.verify') || k === 'debug.signingError')
    expect(keys.length).toBe(16)
    for (const k of keys) expect((tr.updates as Record<string, string>)[k], k).toBeTruthy()
  })
})
