/**
 * Safe mode: made-up adapters and made-up NVIDIA answers in NVIDIA's real formats, so the same parsing runs
 * and nothing on this PC is read and nothing is sent. VIZOR_DRIVER_LIVE=1 uses the real reader and lookup instead.
 * VIZOR_DRIVER_SCENARIO picks the story: update (default), current, offline, amd, hybrid.
 */
import { NVIDIA_LOOKUP_BASE, NVIDIA_PRODUCTS_URL, type DetectedGpu } from '../../shared/driver'
import type { Detection } from './detect'
import { toDetectedGpus } from './detect'
import type { FetchText } from './nvidia'

export const DRIVER_SCENARIOS = ['update', 'current', 'offline', 'amd', 'hybrid'] as const
export type DriverScenario = (typeof DRIVER_SCENARIOS)[number]

/** The scenario to fake, or null when the real reader and lookup are used. Raises for an unknown scenario name. */
export function driverScenario(env: NodeJS.ProcessEnv, safeMode: boolean): DriverScenario | null {
  if (!safeMode || env['VIZOR_DRIVER_LIVE'] === '1') return null
  const s = env['VIZOR_DRIVER_SCENARIO'] ?? 'update'
  if (!(DRIVER_SCENARIOS as readonly string[]).includes(s)) throw new Error(`VIZOR_DRIVER_SCENARIO must be one of ${DRIVER_SCENARIOS.join(', ')} (got "${s}")`)
  return s as DriverScenario
}

const RTX_4060 = { Name: 'NVIDIA GeForce RTX 4060', AdapterCompatibility: 'NVIDIA', VideoProcessor: 'NVIDIA GeForce RTX 4060', InfSection: 'Section123', pciVendor: '10DE', pciDevice: '2882' }
const RTX_4060_LAPTOP = { ...RTX_4060, Name: 'NVIDIA GeForce RTX 4060 Laptop GPU', VideoProcessor: 'NVIDIA GeForce RTX 4060 Laptop GPU', pciDevice: '28A0' }
const INTEL_UHD = { Name: 'Intel(R) UHD Graphics', AdapterCompatibility: 'Intel Corporation', DriverVersion: '31.0.101.5186', DriverDate: '2024-01-12', VideoProcessor: 'Intel(R) UHD Graphics Family', InfSection: 'iTGLD_w10_DS', pciVendor: '8086', pciDevice: '9A60' }
const RADEON = { Name: 'AMD Radeon RX 7800 XT', AdapterCompatibility: 'Advanced Micro Devices, Inc.', DriverVersion: '32.0.12011.1036', DriverDate: '2024-10-14', VideoProcessor: 'AMD Radeon Graphics Processor (0x747E)', InfSection: 'ati2mtag_Navi32', pciVendor: '1002', pciDevice: '747E' }

/** 560.94 installed (update / offline / hybrid) or 566.03 (current). */
function fixtureAdapters(s: DriverScenario): object[] {
  const old = { DriverVersion: '32.0.15.6094', DriverDate: '2024-09-12' }
  const fresh = { DriverVersion: '32.0.15.6603', DriverDate: '2024-11-27' }
  switch (s) {
    case 'update':
    case 'offline':
      return [{ ...RTX_4060, ...old }]
    case 'current':
      return [{ ...RTX_4060, ...fresh }]
    case 'amd':
      return [RADEON]
    case 'hybrid':
      return [INTEL_UHD, { ...RTX_4060_LAPTOP, ...old }]
  }
}

export function fixtureGpus(s: DriverScenario): DetectedGpu[] {
  return toDetectedGpus(JSON.stringify(fixtureAdapters(s)))
}

export function fixtureDetect(s: DriverScenario): () => Promise<Detection> {
  return () => {
    const gpus = fixtureGpus(s)
    const smi = gpus.filter((g) => g.vendor === 'nvidia').map((g) => `${g.name}, ${g.publicVersion ?? '?'}`)
    return Promise.resolve({ gpus, nvidiaSmi: smi.length > 0 ? { output: smi.join('\n'), error: null } : null })
  }
}

export const FIXTURE_PRODUCT_LIST =
  '<?xml version="1.0" encoding="UTF-8"?><LookupValueSearch><LookupValues>' +
  '<LookupValue ParentID="127">\r<Name>NVIDIA GeForce RTX 4060 Ti</Name>\r<Value>1022</Value>\r</LookupValue>' +
  '<LookupValue ParentID="127">\r<Name>NVIDIA GeForce RTX 4060</Name>\r<Value>1023</Value>\r</LookupValue>' +
  '<LookupValue ParentID="129">\r<Name>GeForce RTX 4060 Laptop GPU</Name>\r<Value>1007</Value>\r</LookupValue>' +
  '</LookupValues></LookupValueSearch>'

function info(id: string, name: string, version: string, date: string, crd: boolean, whql: boolean): string {
  return (
    `{ "downloadInfo": { "Success" : "1", "ID" : "${id}", "Name" : "${encodeURIComponent(name)}", "Release" : "${version.split('.')[0]}", "Version" : "${version}", ` +
    `"IsBeta" : "0", "IsWHQL" : "${whql ? 1 : 0}", "IsFeaturePreview" : "0", "IsCRD" : "${crd ? 1 : 0}", "ReleaseDateTime" : "${date}", ` +
    `"DetailsURL" : "https://www.nvidia.com/en-us/drivers/details/${id}/", "DownloadURL" : "https://us.download.nvidia.com/Windows/${version}/${version}-desktop-win10-win11-64bit-international-dch-whql.exe" } }`
  )
}

/** A DriverManualLookup answer in NVIDIA's format: Game Ready 566.03 and Studio 566.14 newest. */
export const FIXTURE_LOOKUP =
  '{ "Success" : "4", "IDS" : [' +
  [
    info('237728', 'GeForce Game Ready Driver', '566.03', 'Tue Oct 29, 2024', false, true),
    info('237760', 'NVIDIA Studio Driver', '566.14', 'Tue Nov 12, 2024', true, false),
    info('234567', 'GeForce Game Ready Driver', '565.90', 'Tue Oct 15, 2024', false, true),
    info('233344', 'NVIDIA Studio Driver', '561.09', 'Tue Sep 24, 2024', true, false)
  ].join(', ') +
  '] }'

export function fixtureFetch(s: DriverScenario): FetchText {
  return (url) => {
    if (s === 'offline') return Promise.reject(new Error('getaddrinfo ENOTFOUND www.nvidia.com (made-up: safe mode, offline scenario)'))
    if (url === NVIDIA_PRODUCTS_URL) return Promise.resolve({ status: 200, text: FIXTURE_PRODUCT_LIST })
    if (url.startsWith(`${NVIDIA_LOOKUP_BASE}?`)) return Promise.resolve({ status: 200, text: FIXTURE_LOOKUP })
    return Promise.reject(new Error(`the safe-mode fixture has no answer for ${url}`))
  }
}
