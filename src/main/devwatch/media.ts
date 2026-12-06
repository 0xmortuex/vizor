/**
 * Which USB devices are audio devices: the sound parts Windows knows now (device class MEDIA) whose
 * id starts with `USB\VID_....&PID_....`. A removed device counts as an audio
 * device when one of these belongs to the same USB device (same vendor and product id). Read-only.
 */
import { z } from 'zod'
import { runPowerShell } from '../exec'
import { vidPidOf, type Classify } from '../../shared/devwatch'

export interface MediaDevice {
  /** The id of the sound part, e.g. USB\VID_1038&PID_2232&MI_00\6&F0F8DE2&0&0000. */
  id: string
  /** As Windows shows it: "SteelSeries Arctis Nova 5". */
  name: string
}

export const MEDIA_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  `$list = @(Get-CimInstance -ClassName Win32_PnPEntity -Filter "PNPClass = 'MEDIA'" | Where-Object { ([string]$_.PNPDeviceID) -like 'USB\\*' } | ForEach-Object { [pscustomobject]@{ id = [string]$_.PNPDeviceID; name = [string]$_.Name } })`,
  'ConvertTo-Json -Compress -InputObject $list'
].join('\n')

const mediaListSchema = z.array(z.object({ id: z.string(), name: z.string() }))

export function parseMediaOutput(stdout: string): MediaDevice[] {
  const s = stdout.trim()
  if (s === '') return []
  return mediaListSchema.parse(JSON.parse(s))
}

export async function readMediaDevices(): Promise<MediaDevice[]> {
  return parseMediaOutput(await runPowerShell(MEDIA_SCRIPT, 30000))
}

/** A classifier from the sound parts present now. An interface (&MI_xx) name wins over another part of the same device. */
export function classifierFrom(media: readonly MediaDevice[]): Classify {
  const byVidPid = new Map<string, string>()
  for (const m of media) {
    const vp = vidPidOf(m.id)
    if (vp === null) continue
    if (!byVidPid.has(vp) || /&MI_/i.test(m.id)) byVidPid.set(vp, m.name)
  }
  return (instanceId) => {
    const vp = vidPidOf(instanceId)
    const name = vp === null ? undefined : byVidPid.get(vp)
    return name === undefined ? { audio: false, name: null } : { audio: true, name }
  }
}
