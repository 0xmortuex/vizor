/**
 * Graphics driver check: NVIDIA version conversion, adapter parsing, NVIDIA's product list and lookup answer,
 * the status per card, the once-a-day cache (driver-check.json) and the failure paths.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  buildLookupUrl,
  compareVersions,
  createDefaultDriverFile,
  DRIVER_CHECK_INTERVAL_MS,
  DRIVER_FILE,
  gpuStatus,
  isAllowedDownloadUrl,
  isCheckDue,
  matchProduct,
  NVIDIA_PRODUCTS_URL,
  nvidiaOsId,
  parseLookupResponse,
  parseNvidiaDate,
  parseProductList,
  primaryIndex,
  VENDOR_PAGES,
  type DetectedGpu,
  type DriverFile,
  type GpuLookup,
  shownDriverVersion
} from '../src/shared/driver'
import { nvidiaVersion } from '../src/main/extras/game-ready'
import { parseNvidiaSmi, toDetectedGpus, type Detection } from '../src/main/driver/detect'
import { lookupNvidia, type FetchText } from '../src/main/driver/nvidia'
import { DriverService, type DriverDeps } from '../src/main/driver/service'
import { driverScenario, fixtureDetect, fixtureFetch, fixtureGpus, FIXTURE_LOOKUP, FIXTURE_PRODUCT_LIST } from '../src/main/driver/fixture'

const WMI_4060 = {
  Name: 'NVIDIA GeForce RTX 4060',
  AdapterCompatibility: 'NVIDIA',
  DriverVersion: '32.0.15.6094',
  DriverDate: '2024-09-12',
  VideoProcessor: 'NVIDIA GeForce RTX 4060',
  InfSection: 'Section123',
  pciVendor: '10DE',
  pciDevice: '2882'
}

function gpu(over: Partial<typeof WMI_4060> = {}): DetectedGpu {
  return toDetectedGpus(JSON.stringify([{ ...WMI_4060, ...over }]))[0] as DetectedGpu
}

describe('driver version as people know it (display only)', () => {
  it('shows NVIDIA versions the NVIDIA way and leaves AMD, Intel and unknown strings alone', () => {
    expect(shownDriverVersion('32.0.15.9144')).toBe('591.44')
    expect(shownDriverVersion('27.21.14.5671')).toBe('456.71')
    expect(shownDriverVersion('31.0.21029.1003')).toBe('31.0.21029.1003') // AMD
    expect(shownDriverVersion('31.0.101.5590')).toBe('31.0.101.5590') // Intel
    expect(shownDriverVersion('591.44')).toBe('591.44')
  })
})

describe('NVIDIA version from Windows’ driver version', () => {
  it('takes the last five digits of the last two parts', () => {
    expect(nvidiaVersion('32.0.15.6094')).toBe('560.94')
    expect(nvidiaVersion('32.0.15.6603')).toBe('566.03')
    expect(nvidiaVersion('32.0.16.2147')).toBe('621.47')
    expect(nvidiaVersion('31.0.15.3623')).toBe('536.23')
    expect(nvidiaVersion('27.21.14.5671')).toBe('456.71')
    expect(nvidiaVersion('32.0.15.8000')).toBe('580.00')
  })
  it('returns null for a string it cannot read', () => {
    expect(nvidiaVersion('')).toBeNull()
    expect(nvidiaVersion('32.0.15')).toBeNull()
    expect(nvidiaVersion('1.2.3.4')).toBeNull()
  })
})

describe('adapters from Windows', () => {
  it('sorts vendors by PCI id and converts only NVIDIA versions', () => {
    const gpus = toDetectedGpus(
      JSON.stringify([
        WMI_4060,
        { ...WMI_4060, Name: 'Intel(R) UHD Graphics', AdapterCompatibility: 'Intel Corporation', DriverVersion: '31.0.101.5186', pciVendor: '8086' },
        { ...WMI_4060, Name: 'AMD Radeon RX 7800 XT', AdapterCompatibility: 'Advanced Micro Devices, Inc.', DriverVersion: '32.0.12011.1036', pciVendor: '1002' },
        { ...WMI_4060, Name: 'Parsec Virtual Display Adapter', AdapterCompatibility: 'Parsec Cloud, Inc.', DriverVersion: '0.45.0.0', pciVendor: null, pciDevice: null }
      ])
    )
    expect(gpus.map((g) => [g.vendor, g.publicVersion])).toEqual([
      ['nvidia', '560.94'],
      ['intel', '31.0.101.5186'],
      ['amd', '32.0.12011.1036'],
      ['other', '0.45.0.0']
    ])
    expect(gpus[0]?.versionSource).toBe('windows')
  })
  it('accepts a single object (PowerShell prints one adapter without an array) and an empty answer', () => {
    expect(toDetectedGpus(JSON.stringify(WMI_4060))).toHaveLength(1)
    expect(toDetectedGpus('')).toEqual([])
  })
  it('uses nvidia-smi’s version when Windows’ string cannot be converted', () => {
    const smi = parseNvidiaSmi('NVIDIA GeForce RTX 4060, 560.94\r\n')
    const [g] = toDetectedGpus(JSON.stringify([{ ...WMI_4060, DriverVersion: 'odd' }]), smi)
    expect(g?.publicVersion).toBe('560.94')
    expect(g?.versionSource).toBe('nvidia-smi')
  })
  it('raises for an nvidia-smi line it does not understand', () => {
    expect(() => parseNvidiaSmi('NVIDIA GeForce RTX 4060, [N/A]')).toThrow(/unexpected nvidia-smi line/)
  })
  it('raises for a WMI answer of another shape', () => {
    expect(() => toDetectedGpus('[{"Name":1}]')).toThrow()
  })
})

describe('versions, dates and Windows ids', () => {
  it('compares dotted versions numerically', () => {
    expect(compareVersions('560.94', '566.03')).toBe(-1)
    expect(compareVersions('566.03', '566.03')).toBe(0)
    expect(compareVersions('621.47', '99.99')).toBe(1)
    expect(() => compareVersions('566.03', 'abc')).toThrow(/not a version/)
  })
  it('reads NVIDIA’s release date', () => {
    expect(parseNvidiaDate('Tue Dec 01, 2026')).toBe('2026-12-01')
    expect(parseNvidiaDate('Tue Oct 29, 2024')).toBe('2024-10-29')
    expect(parseNvidiaDate('2024-10-29')).toBeNull()
  })
  it('maps Windows 10 and 11 to NVIDIA’s ids', () => {
    expect(nvidiaOsId('10.0.19045')).toBe(57)
    expect(nvidiaOsId('10.0.26340')).toBe(135)
    expect(() => nvidiaOsId('6.1.7601')).toThrow(/unsupported/)
  })
})

describe('NVIDIA’s product list', () => {
  const products = parseProductList(FIXTURE_PRODUCT_LIST)
  it('reads series and product ids', () => {
    expect(products).toContainEqual({ psid: 127, pfid: 1023, name: 'NVIDIA GeForce RTX 4060' })
  })
  it('matches Windows’ name with or without "NVIDIA", and keeps laptop chips apart', () => {
    expect(matchProduct(products, 'NVIDIA GeForce RTX 4060')?.pfid).toBe(1023)
    expect(matchProduct(products, 'NVIDIA GeForce RTX 4060 Laptop GPU')?.pfid).toBe(1007)
    expect(matchProduct(products, 'NVIDIA GeForce RTX 4060 Ti')?.pfid).toBe(1022)
    expect(matchProduct(products, 'NVIDIA GeForce RTX 9999')).toBeNull()
  })
  it('decodes XML entities in names', () => {
    expect(parseProductList('<LookupValue ParentID="1"><Name>A &amp; B</Name><Value>2</Value></LookupValue>')[0]?.name).toBe('A & B')
  })
  it('raises for a list without products', () => {
    expect(() => parseProductList('<html>maintenance</html>')).toThrow(/no products/)
  })
})

describe('what is sent', () => {
  it('the lookup carries only product, OS, language and fixed filter values', () => {
    const u = new URL(buildLookupUrl(127, 1023, 135))
    expect(u.protocol).toBe('https:')
    expect(u.hostname).toBe('gfwsl.geforce.com')
    expect([...u.searchParams.keys()].sort()).toEqual(
      ['beta', 'ctk', 'dch', 'dltype', 'func', 'isWHQL', 'languageCode', 'numberOfResults', 'osID', 'pfid', 'psid', 'qnf', 'sort1', 'upCRD'].sort()
    )
    expect(u.searchParams.get('psid')).toBe('127')
    expect(u.searchParams.get('pfid')).toBe('1023')
    expect(u.searchParams.get('osID')).toBe('135')
    expect(u.searchParams.get('isWHQL')).toBe('0')
  })
  it('the product list request has no parameters about the PC', () => {
    expect([...new URL(NVIDIA_PRODUCTS_URL).searchParams.keys()]).toEqual(['TypeID'])
  })
})

describe('NVIDIA’s lookup answer', () => {
  it('finds the newest Game Ready and Studio drivers', () => {
    const r = parseLookupResponse(FIXTURE_LOOKUP)
    expect(r.gameReady).toEqual({ version: '566.03', releaseDate: '2024-10-29', track: 'game-ready', title: 'GeForce Game Ready Driver', detailsUrl: 'https://www.nvidia.com/en-us/drivers/details/237728/' })
    expect(r.studio?.version).toBe('566.14')
    expect(r.studio?.track).toBe('studio')
  })
  it('leaves out beta and feature-preview drivers and links off nvidia.com', () => {
    const text = JSON.stringify({
      Success: '3',
      IDS: [
        { downloadInfo: { Success: '1', Version: '999.01', IsBeta: '1', IsCRD: '0', Name: 'Beta', DetailsURL: 'https://www.nvidia.com/x/' } },
        { downloadInfo: { Success: '1', Version: '998.01', IsFeaturePreview: '1', IsCRD: '0', Name: 'Preview' } },
        { downloadInfo: { Success: '1', Version: '566.03', IsCRD: '0', Name: 'GeForce%20Game%20Ready%20Driver', ReleaseDateTime: 'Tue Oct 29, 2024', DetailsURL: 'https://evil.example/x' } }
      ]
    })
    const r = parseLookupResponse(text)
    expect(r.gameReady?.version).toBe('566.03')
    expect(r.gameReady?.detailsUrl).toBeNull()
    expect(r.studio).toBeNull()
  })
  it('raises noRelease when NVIDIA lists nothing', () => {
    const text = '{ "Success" : "0", "IDS" : [{ "downloadInfo": { "Success" : "0", "ID" : "", "Messaging" : [{"MessageCode" : "DriverDownloadIDNotFound", "MessageValue" : "The Driver Download not found for Manual Lookup requested"}]}}] }'
    expect(() => parseLookupResponse(text)).toThrow(expect.objectContaining({ code: 'noRelease' }))
  })
  it('raises format for a page that is not JSON or not the expected shape', () => {
    expect(() => parseLookupResponse('<html>Access denied</html>')).toThrow(expect.objectContaining({ code: 'format' }))
    expect(() => parseLookupResponse('{"hello":1}')).toThrow(expect.objectContaining({ code: 'format' }))
    expect(() => parseLookupResponse('{"Success":"1","IDS":[]}')).toThrow(expect.objectContaining({ code: 'format' }))
  })
})

function okLookup(name = 'NVIDIA GeForce RTX 4060'): GpuLookup {
  const { gameReady, studio } = parseLookupResponse(FIXTURE_LOOKUP)
  return { ok: true, gpuName: name, productName: name, psid: 127, pfid: 1023, osId: 135, requestUrl: buildLookupUrl(127, 1023, 135), rawExcerpt: '{}', gameReady, studio }
}

function fileWith(results: GpuLookup[], at = '2026-12-06T10:00:00.000Z', track: DriverFile['track'] = 'game-ready'): DriverFile {
  return { ...createDefaultDriverFile(), track, lastCheck: { at, results } }
}

describe('status per card', () => {
  it('update, current and the Studio line', () => {
    expect(gpuStatus(gpu(), fileWith([okLookup()])).state).toBe('update')
    expect(gpuStatus(gpu(), fileWith([okLookup()])).latest?.version).toBe('566.03')
    expect(gpuStatus(gpu(), fileWith([okLookup()])).downloadUrl).toBe('https://www.nvidia.com/en-us/drivers/details/237728/')
    expect(gpuStatus(gpu({ DriverVersion: '32.0.15.6603' }), fileWith([okLookup()])).state).toBe('current')
    // A newer driver than NVIDIA lists (a hotfix) is not an update either.
    expect(gpuStatus(gpu({ DriverVersion: '32.0.15.6614' }), fileWith([okLookup()])).state).toBe('current')
    const studio = gpuStatus(gpu({ DriverVersion: '32.0.15.6603' }), fileWith([okLookup()], undefined, 'studio'))
    expect(studio.state).toBe('update')
    expect(studio.latest?.version).toBe('566.14')
  })
  it('a failed lookup is an error with the reason, never "current"', () => {
    const s = gpuStatus(gpu(), fileWith([{ ok: false, gpuName: 'NVIDIA GeForce RTX 4060', requestUrl: null, error: { code: 'offline', detail: 'ENOTFOUND' } }]))
    expect(s.state).toBe('error')
    expect(s.error).toEqual({ code: 'offline', detail: 'ENOTFOUND' })
    expect(s.downloadUrl).toBe(VENDOR_PAGES.nvidia)
  })
  it('no Studio driver listed is an error for the Studio line', () => {
    const l = { ...(okLookup() as Extract<GpuLookup, { ok: true }>), studio: null }
    expect(gpuStatus(gpu(), fileWith([l], undefined, 'studio')).error?.code).toBe('noRelease')
  })
  it('pending before the first lookup; unknown when the installed version is unreadable', () => {
    expect(gpuStatus(gpu(), createDefaultDriverFile()).state).toBe('pending')
    expect(gpuStatus(gpu({ DriverVersion: 'odd' }), fileWith([okLookup()])).state).toBe('unknown')
  })
  it('AMD and Intel link to the vendor page; other adapters have no link', () => {
    expect(gpuStatus(gpu({ pciVendor: '1002' }), createDefaultDriverFile())).toMatchObject({ state: 'manual', downloadUrl: VENDOR_PAGES.amd })
    expect(gpuStatus(gpu({ pciVendor: '8086' }), createDefaultDriverFile())).toMatchObject({ state: 'manual', downloadUrl: VENDOR_PAGES.intel })
    expect(gpuStatus(gpu({ pciVendor: '1414' }), createDefaultDriverFile())).toMatchObject({ state: 'manual', downloadUrl: null })
  })
  it('the main card is the NVIDIA one on a laptop with Intel graphics', () => {
    const gpus = fixtureGpus('hybrid')
    const file = fileWith([okLookup('NVIDIA GeForce RTX 4060 Laptop GPU')])
    const statuses = gpus.map((g) => gpuStatus(g, file))
    expect(primaryIndex(statuses)).toBe(1)
    expect(primaryIndex([])).toBeNull()
  })
  it('only vendor pages and NVIDIA driver pages may be opened', () => {
    expect(isAllowedDownloadUrl(VENDOR_PAGES.amd)).toBe(true)
    expect(isAllowedDownloadUrl('https://www.nvidia.com/en-us/drivers/details/237728/')).toBe(true)
    expect(isAllowedDownloadUrl('http://www.nvidia.com/en-us/drivers/')).toBe(false)
    expect(isAllowedDownloadUrl('https://www.nvidia.com.evil.example/')).toBe(false)
    expect(isAllowedDownloadUrl('file:///C:/Windows/System32/cmd.exe')).toBe(false)
  })
})

describe('when the automatic check is due', () => {
  const now = new Date('2026-12-06T12:00:00.000Z')
  it('never without an NVIDIA card', () => {
    expect(isCheckDue(createDefaultDriverFile(), fixtureGpus('amd'), now)).toBe(false)
  })
  it('before the first check, after 24 hours, for a new card, or for a clock that went back', () => {
    const gpus = [gpu()]
    expect(isCheckDue(createDefaultDriverFile(), gpus, now)).toBe(true)
    expect(isCheckDue(fileWith([okLookup()], '2026-12-06T10:00:00.000Z'), gpus, now)).toBe(false)
    expect(isCheckDue(fileWith([okLookup()], new Date(now.getTime() - DRIVER_CHECK_INTERVAL_MS).toISOString()), gpus, now)).toBe(true)
    expect(isCheckDue(fileWith([okLookup('NVIDIA GeForce RTX 3060')], '2026-12-06T10:00:00.000Z'), gpus, now)).toBe(true)
    expect(isCheckDue(fileWith([okLookup()], '2026-12-07T10:00:00.000Z'), gpus, now)).toBe(true)
  })
  it('a failed check also waits a day (only "Check now" retries sooner)', () => {
    const failed: GpuLookup = { ok: false, gpuName: 'NVIDIA GeForce RTX 4060', requestUrl: null, error: { code: 'offline', detail: 'x' } }
    expect(isCheckDue(fileWith([failed], '2026-12-06T10:00:00.000Z'), [gpu()], now)).toBe(false)
  })
})

/** A fake NVIDIA that counts requests. */
function countingFetch(answer: (url: string) => Promise<{ status: number; text: string }>): FetchText & { calls: string[] } {
  const calls: string[] = []
  const f = ((url: string) => {
    calls.push(url)
    return answer(url)
  }) as FetchText & { calls: string[] }
  f.calls = calls
  return f
}

describe('the lookup', () => {
  const ok = (url: string): Promise<{ status: number; text: string }> => Promise.resolve({ status: 200, text: url === NVIDIA_PRODUCTS_URL ? FIXTURE_PRODUCT_LIST : FIXTURE_LOOKUP })
  it('asks for the product list once, then one lookup per card', async () => {
    const f = countingFetch(ok)
    const r = await lookupNvidia(['NVIDIA GeForce RTX 4060', 'NVIDIA GeForce RTX 4060 Ti'], 135, f)
    expect(f.calls).toEqual([NVIDIA_PRODUCTS_URL, buildLookupUrl(127, 1023, 135), buildLookupUrl(127, 1022, 135)])
    expect(r.every((x) => x.ok)).toBe(true)
  })
  it('offline: every card gets the reason', async () => {
    const r = await lookupNvidia(['NVIDIA GeForce RTX 4060'], 135, () => Promise.reject(new Error('getaddrinfo ENOTFOUND www.nvidia.com')))
    expect(r[0]).toMatchObject({ ok: false, error: { code: 'offline' } })
    expect(r[0]?.ok === false && r[0].error.detail).toMatch(/ENOTFOUND/)
  })
  it('an HTTP error status is an http error', async () => {
    const r = await lookupNvidia(['NVIDIA GeForce RTX 4060'], 135, (url) => (url === NVIDIA_PRODUCTS_URL ? ok(url) : Promise.resolve({ status: 503, text: 'busy' })))
    expect(r[0]).toMatchObject({ ok: false, error: { code: 'http', detail: expect.stringMatching(/503/) as unknown } })
  })
  it('a card NVIDIA does not list is noProduct, without a lookup', async () => {
    const f = countingFetch(ok)
    const r = await lookupNvidia(['NVIDIA Mystery Card'], 135, f)
    expect(r[0]).toMatchObject({ ok: false, error: { code: 'noProduct' } })
    expect(f.calls).toEqual([NVIDIA_PRODUCTS_URL])
  })
  it('nothing is sent without an NVIDIA card', async () => {
    const f = countingFetch(ok)
    expect(await lookupNvidia([], 135, f)).toEqual([])
    expect(f.calls).toEqual([])
  })
})

describe('DriverService (cache file)', () => {
  let dir: string
  let clock: Date
  let opened: string[]
  const logs: string[] = []
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-driver-'))
    clock = new Date('2026-12-06T12:00:00.000Z')
    opened = []
    logs.length = 0
  })
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

  function service(over: Partial<DriverDeps> = {}): DriverService {
    return new DriverService({
      filePath: path.join(dir, DRIVER_FILE),
      detect: fixtureDetect('update'),
      fetchText: fixtureFetch('update'),
      osRelease: '10.0.26340',
      now: () => clock,
      fake: false,
      safeMode: false,
      openExternal: (url) => {
        opened.push(url)
        return Promise.resolve()
      },
      log: { info: (l) => logs.push(l), error: (l) => logs.push(`ERROR ${l}`) },
      safeRefusal: () => 'refused in safe mode',
      ...over
    })
  }

  it('looks up once a day and keeps the answer in driver-check.json', async () => {
    const f = countingFetch(fixtureFetch('update'))
    const svc = service({ fetchText: f })
    const s1 = await svc.snapshot()
    expect(s1.statuses[0]).toMatchObject({ state: 'update', latest: { version: '566.03' } })
    expect(f.calls).toHaveLength(2)
    await svc.snapshot()
    expect(f.calls).toHaveLength(2)
    // A new start reads the file: still no request.
    const again = service({ fetchText: f })
    expect((await again.snapshot()).statuses[0]?.state).toBe('update')
    expect(f.calls).toHaveLength(2)
    const saved = JSON.parse(fs.readFileSync(path.join(dir, DRIVER_FILE), 'utf8')) as DriverFile
    expect(saved.version).toBe(1)
    expect(saved.lastCheck?.at).toBe('2026-12-06T12:00:00.000Z')
    expect(s1.nextCheckAt).toBe('2026-12-07T12:00:00.000Z')
    // A day later it asks again.
    clock = new Date('2026-12-07T12:00:01.000Z')
    await again.snapshot()
    expect(f.calls).toHaveLength(4)
  })

  it('"Check now" always asks', async () => {
    const f = countingFetch(fixtureFetch('update'))
    const svc = service({ fetchText: f })
    await svc.snapshot()
    await svc.check()
    expect(f.calls).toHaveLength(4)
  })

  it('two pages asking at once share one lookup and one adapter read', async () => {
    const f = countingFetch(fixtureFetch('update'))
    let detects = 0
    const detect = fixtureDetect('update')
    const svc = service({
      fetchText: f,
      detect: () => {
        detects++
        return detect()
      }
    })
    await Promise.all([svc.snapshot(), svc.snapshot()])
    expect(f.calls).toHaveLength(2)
    expect(detects).toBe(1)
  })

  it('offline: the reason is stored and shown, not "up to date", and logged', async () => {
    const svc = service({ fetchText: fixtureFetch('offline') })
    const s = await svc.snapshot()
    expect(s.statuses[0]).toMatchObject({ state: 'error', error: { code: 'offline' } })
    expect(logs.some((l) => l.startsWith('ERROR') && l.includes('offline'))).toBe(true)
  })

  it('AMD only: no request at all, the vendor page to open', async () => {
    const f = countingFetch(fixtureFetch('amd'))
    const s = await service({ detect: fixtureDetect('amd'), fetchText: f }).snapshot()
    expect(f.calls).toEqual([])
    expect(s.statuses[0]).toMatchObject({ state: 'manual', downloadUrl: VENDOR_PAGES.amd })
    expect(s.nextCheckAt).toBeNull()
  })

  it('a failed adapter read is shown with its reason', async () => {
    const s = await service({ detect: () => Promise.reject(new Error('Get-CimInstance: access denied')) }).snapshot()
    expect(s.detectError).toMatch(/access denied/)
    expect(s.gpus).toEqual([])
    expect(s.primary).toBeNull()
  })

  it('the Studio line is saved and changes the comparison', async () => {
    const svc = service({ detect: fixtureDetect('current') })
    expect((await svc.snapshot()).statuses[0]?.state).toBe('current')
    const s = svc.setTrack('studio')
    expect(s.statuses[0]).toMatchObject({ state: 'update', latest: { version: '566.14' } })
    expect((JSON.parse(fs.readFileSync(path.join(dir, DRIVER_FILE), 'utf8')) as DriverFile).track).toBe('studio')
  })

  it('opens only allowed pages, and nothing in safe mode', async () => {
    const svc = service()
    await svc.openDownloadPage('https://www.nvidia.com/en-us/drivers/details/237728/')
    expect(opened).toEqual(['https://www.nvidia.com/en-us/drivers/details/237728/'])
    await expect(svc.openDownloadPage('https://example.com/driver.exe')).rejects.toThrow(/Not a driver download page/)
    await expect(service({ safeMode: true }).openDownloadPage(VENDOR_PAGES.nvidia)).rejects.toThrow(/safe mode/)
    expect(opened).toHaveLength(1)
  })

  it('an unreadable file is kept, checks are refused until it is reset', async () => {
    fs.writeFileSync(path.join(dir, DRIVER_FILE), '{ not json')
    const f = countingFetch(fixtureFetch('update'))
    const svc = service({ fetchText: f })
    const s = await svc.snapshot()
    expect(s.loadError).toMatch(/not valid JSON/)
    expect(f.calls).toEqual([])
    await expect(svc.check()).rejects.toThrow(/start fresh/)
    expect(svc.resetBroken().loadError).toBeNull()
    expect(fs.readdirSync(dir).some((n) => n.startsWith(`${DRIVER_FILE}.broken-`))).toBe(true)
    expect((await svc.check()).statuses[0]?.state).toBe('update')
  })

  it('a file from a newer app version is not overwritten', async () => {
    fs.writeFileSync(path.join(dir, DRIVER_FILE), JSON.stringify({ version: 2, track: 'studio', lastCheck: null }))
    const s = await service().snapshot()
    expect(s.loadError).toMatch(/newer version/)
  })
})

describe('safe mode', () => {
  it('uses made-up data unless VIZOR_DRIVER_LIVE=1, and refuses an unknown scenario', () => {
    expect(driverScenario({}, false)).toBeNull()
    expect(driverScenario({}, true)).toBe('update')
    expect(driverScenario({ VIZOR_DRIVER_SCENARIO: 'offline' }, true)).toBe('offline')
    expect(driverScenario({ VIZOR_DRIVER_LIVE: '1' }, true)).toBeNull()
    expect(() => driverScenario({ VIZOR_DRIVER_SCENARIO: 'nope' }, true)).toThrow(/VIZOR_DRIVER_SCENARIO/)
  })
  it('the made-up adapters read like the real thing', async () => {
    const d: Detection = await fixtureDetect('hybrid')()
    expect(d.gpus.map((g) => g.vendor)).toEqual(['intel', 'nvidia'])
    expect(d.nvidiaSmi?.output).toBe('NVIDIA GeForce RTX 4060 Laptop GPU, 560.94')
  })
})
