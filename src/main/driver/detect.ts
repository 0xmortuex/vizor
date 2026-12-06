/**
 * Reads the graphics adapters and their driver versions. Read-only: one fixed PowerShell script over
 * Win32_VideoController, and `nvidia-smi --query-gpu=name,driver_version` when there is an NVIDIA card and
 * nvidia-smi is installed. Only the PCI vendor and device ids are kept from PNPDeviceID, never the instance id.
 */
import fs from 'node:fs'
import { z } from 'zod'
import { vendorOf, type DetectedGpu } from '../../shared/driver'
import { runFile, runPowerShell } from '../exec'
import { nvidiaVersion } from '../extras/game-ready'
import { NVIDIA_SMI } from '../overlay/sensors'

const SCRIPT = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
$g = @(Get-CimInstance Win32_VideoController | ForEach-Object {
  $m = [regex]::Match([string]$_.PNPDeviceID, 'VEN_([0-9A-Fa-f]{4})&DEV_([0-9A-Fa-f]{4})')
  [ordered]@{
    Name = [string]$_.Name
    AdapterCompatibility = [string]$_.AdapterCompatibility
    DriverVersion = [string]$_.DriverVersion
    DriverDate = $(if ($_.DriverDate) { $_.DriverDate.ToString('yyyy-MM-dd') } else { $null })
    VideoProcessor = [string]$_.VideoProcessor
    InfSection = [string]$_.InfSection
    pciVendor = $(if ($m.Success) { $m.Groups[1].Value.ToUpper() } else { $null })
    pciDevice = $(if ($m.Success) { $m.Groups[2].Value.ToUpper() } else { $null })
  }
})
ConvertTo-Json -InputObject $g -Depth 3 -Compress
`

const rawGpuSchema = z.object({
  Name: z.string(),
  AdapterCompatibility: z.string(),
  DriverVersion: z.string(),
  DriverDate: z.string().nullable(),
  VideoProcessor: z.string(),
  InfSection: z.string(),
  pciVendor: z.string().nullable(),
  pciDevice: z.string().nullable()
})
const rawListSchema = z.preprocess((v) => (v === null ? [] : Array.isArray(v) ? v : [v]), z.array(rawGpuSchema))
export type RawGpu = z.infer<typeof rawGpuSchema>

/** `nvidia-smi --query-gpu=name,driver_version --format=csv,noheader`: "NVIDIA GeForce RTX 4060, 560.94" per line. */
export function parseNvidiaSmi(output: string): { name: string; version: string }[] {
  const out: { name: string; version: string }[] = []
  for (const line of output.split(/\r?\n/)) {
    const s = line.trim()
    if (s === '') continue
    const i = s.lastIndexOf(',')
    const version = i < 0 ? '' : s.slice(i + 1).trim()
    if (i < 0 || !/^\d+\.\d+$/.test(version)) throw new Error(`unexpected nvidia-smi line "${s}"`)
    out.push({ name: s.slice(0, i).trim(), version })
  }
  return out
}

/** The adapters from the script's JSON; nvidia-smi's versions fill in an NVIDIA version Windows' string did not give. */
export function toDetectedGpus(json: string, smi: { name: string; version: string }[] = []): DetectedGpu[] {
  const raw = rawListSchema.parse(JSON.parse(json.trim() === '' ? 'null' : json))
  return raw.map((r) => {
    const vendor = vendorOf(r.pciVendor, r.AdapterCompatibility, r.Name)
    let publicVersion: string | null = r.DriverVersion
    let versionSource: DetectedGpu['versionSource'] = r.DriverVersion === '' ? null : 'windows'
    if (vendor === 'nvidia') {
      publicVersion = nvidiaVersion(r.DriverVersion)
      versionSource = publicVersion === null ? null : 'windows'
      if (publicVersion === null) {
        const hit = smi.find((x) => x.name === r.Name)
        if (hit) {
          publicVersion = hit.version
          versionSource = 'nvidia-smi'
        }
      }
    }
    if (publicVersion === '') publicVersion = null
    return { name: r.Name, vendor, windowsVersion: r.DriverVersion, publicVersion, versionSource, driverDate: r.DriverDate, raw: r }
  })
}

export interface Detection {
  gpus: DetectedGpu[]
  nvidiaSmi: { output: string | null; error: string | null } | null
}

/** The real reader. Raises when Windows' adapter list cannot be read; an nvidia-smi failure is reported, not raised (it is only a cross-check). */
export async function detectGpus(): Promise<Detection> {
  const json = await runPowerShell(SCRIPT, 30_000)
  const first = toDetectedGpus(json)
  if (!first.some((g) => g.vendor === 'nvidia') || !fs.existsSync(NVIDIA_SMI)) return { gpus: first, nvidiaSmi: null }
  let output: string
  try {
    output = (await runFile(NVIDIA_SMI, ['--query-gpu=name,driver_version', '--format=csv,noheader'], 10_000)).stdout
  } catch (err) {
    return { gpus: first, nvidiaSmi: { output: null, error: (err as Error).message } }
  }
  try {
    return { gpus: toDetectedGpus(json, parseNvidiaSmi(output)), nvidiaSmi: { output: output.trim(), error: null } }
  } catch (err) {
    return { gpus: first, nvidiaSmi: { output: output.trim(), error: (err as Error).message } }
  }
}
