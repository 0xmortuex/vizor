/**
 * micdoc: reads (never writes) what Windows has for the recording endpoints, so a microphone that no app
 * can open can be explained: is it enabled, and which audio effect plugins (APOs) sit on it.
 *
 *   HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\MMDevices\Audio\Capture\{id}
 *     DeviceState                      1 active, 2 disabled, 4 not present, 8 unplugged (low bits)
 *     Properties\{a45c254e-...},2      the device's description ("Kulaklık Mikrofon Bölümü")
 *     Properties\{b3f8fa53-...},6      the interface's name ("SteelSeries Arctis Nova 5")
 *     Properties\{1da5d803-...},5      1 = "Audio enhancements" off (Disable_SysFx)
 *     FxProperties                     the APOs: CLSIDs, or software component instance ids (SWD\DRIVERENUM\...)
 *   HKLM\SOFTWARE\Classes\AudioEngine\AudioProcessingObjects\{clsid}   an APO's FriendlyName and Copyright
 *   HKLM\SYSTEM\CurrentControlSet\Enum\SWD\DRIVERENUM\*                 APO software components (their class GUID)
 *
 * The script is a constant: nothing from the app becomes part of it. The parser is pure (tests).
 */
import { z } from 'zod'
import { endpointName, endpointState, knownEffectName, matchEndpoint, type MicDocCheck, type MicDocEffect, type MicDocEndpoint, type RawEndpoint } from '../../shared/micdoc'

/** The AudioProcessingObject device class: an APO shipped as a driver software component ("Voice Clarity", "Sonar APO"). */
export const APO_CLASS_GUID = '{5989fce8-9cd0-467d-8a6a-5419e31529d4}'

export const ENDPOINT_SCAN_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$base = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\MMDevices\Audio\Capture'
$endpoints = @()
foreach ($k in Get-ChildItem -LiteralPath $base) {
  $state = $k.GetValue('DeviceState')
  $desc = ''; $iface = ''; $sysfx = $null
  $props = $k.OpenSubKey('Properties')
  if ($props -ne $null) {
    $desc = [string]$props.GetValue('{a45c254e-df1c-4efd-8020-67d146a850e0},2')
    $iface = [string]$props.GetValue('{b3f8fa53-0004-438e-9003-51a46e139bfc},6')
    $sysfx = $props.GetValue('{1da5d803-d492-4edd-8c23-e0c0ffee7f0e},5')
    $props.Close()
  }
  $fx = @()
  $fxKey = $k.OpenSubKey('FxProperties')
  if ($fxKey -ne $null) {
    foreach ($n in $fxKey.GetValueNames()) {
      $v = $fxKey.GetValue($n)
      if ($v -is [string]) { $fx += [pscustomobject]@{ key = $n; values = @($v) } }
      elseif ($v -is [string[]]) { $fx += [pscustomobject]@{ key = $n; values = @($v) } }
    }
    if ($sysfx -eq $null) { $sysfx = $fxKey.GetValue('{1da5d803-d492-4edd-8c23-e0c0ffee7f0e},5') }
    $fxKey.Close()
  }
  $endpoints += [pscustomobject]@{ id = $k.PSChildName; deviceState = $state; desc = $desc; iface = $iface; sysfxOff = ($sysfx -eq 1); fx = @($fx) }
}
$apos = @()
$apoBase = 'HKLM:\SOFTWARE\Classes\AudioEngine\AudioProcessingObjects'
if (Test-Path -LiteralPath $apoBase) {
  foreach ($a in Get-ChildItem -LiteralPath $apoBase) {
    $apos += [pscustomobject]@{ clsid = $a.PSChildName; name = [string]$a.GetValue('FriendlyName'); copyright = [string]$a.GetValue('Copyright') }
  }
}
$components = @()
$swd = 'HKLM:\SYSTEM\CurrentControlSet\Enum\SWD\DRIVERENUM'
if (Test-Path -LiteralPath $swd) {
  foreach ($c in Get-ChildItem -LiteralPath $swd -ErrorAction SilentlyContinue) {
    $components += [pscustomobject]@{ instance = $c.PSChildName; classGuid = [string]$c.GetValue('ClassGUID'); friendly = [string]$c.GetValue('FriendlyName'); desc = [string]$c.GetValue('DeviceDesc') }
  }
}
$clsids = @()
$seen = @{}
foreach ($e in $endpoints) { foreach ($f in $e.fx) { foreach ($v in $f.values) {
  if ($v -match '^\{[0-9A-Fa-f-]{36}\}$' -and -not $seen.ContainsKey($v.ToLower())) {
    $seen[$v.ToLower()] = $true
    $ck = Get-Item -LiteralPath ('HKLM:\SOFTWARE\Classes\CLSID\' + $v) -ErrorAction SilentlyContinue
    if ($ck -ne $null) { $clsids += [pscustomobject]@{ clsid = $v; name = [string]$ck.GetValue('') } }
  }
} } }
[pscustomobject]@{ endpoints = @($endpoints); apos = @($apos); clsids = @($clsids); components = @($components) } | ConvertTo-Json -Depth 6 -Compress
`

const str = z.preprocess((v) => (v === null || v === undefined ? '' : v), z.string())
/** ConvertTo-Json writes a one-element array as the element itself in older PowerShell: accept both. */
const list = <T extends z.ZodTypeAny>(item: T) => z.preprocess((v) => (v === null || v === undefined ? [] : Array.isArray(v) ? v : [v]), z.array(item))

export const endpointScanSchema = z.object({
  endpoints: list(
    z.object({
      id: z.string(),
      deviceState: z.number().int().nullable().optional(),
      desc: str,
      iface: str,
      sysfxOff: z.boolean().optional(),
      fx: list(z.object({ key: z.string(), values: list(str) }))
    })
  ),
  apos: list(z.object({ clsid: z.string(), name: str, copyright: str })),
  /** The COM class name of each GUID found in FxProperties (when registered), for APOs missing from the list above. */
  clsids: list(z.object({ clsid: z.string(), name: str })),
  components: list(z.object({ instance: z.string(), classGuid: str, friendly: str, desc: str }))
})
export type EndpointScan = z.infer<typeof endpointScanSchema>

/** Parse the script's JSON. Raises with the reason when it is not what the script writes. */
export function parseEndpointScan(text: string): EndpointScan {
  const trimmed = text.trim()
  if (trimmed === '') throw new Error('the endpoint scan printed nothing')
  let raw: unknown
  try {
    raw = JSON.parse(trimmed)
  } catch (err) {
    throw new Error(`the endpoint scan did not print JSON (${(err as Error).message})`, { cause: err })
  }
  const r = endpointScanSchema.safeParse(raw)
  if (!r.success) throw new Error(`the endpoint scan printed something unexpected: ${r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`)
  return r.data
}

const GUID = /^\{[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\}$/i
const ZERO_GUID = '{00000000-0000-0000-0000-000000000000}'
const SWD_INSTANCE = /^SWD\\DRIVERENUM\\(.+)$/i
/**
 * PKEY_FX_* ({d04e05a6-...},N): the ids that name an APO class. 0 is the association (a node type), 3 the
 * enhancements property page, 4 a display name: not effects. {d3993a3f-...} lists processing modes, also not effects.
 */
const FX_CLSID_KEY = /^\{d04e05a6-594b-4fb6-a80d-01af5eed7d1d\},(\d+)$/i
const NOT_AN_EFFECT = new Set([0, 3, 4])

function isEffectKey(key: string): boolean {
  const m = FX_CLSID_KEY.exec(key.trim())
  return m !== null && !NOT_AN_EFFECT.has(Number(m[1]))
}

/** "@oem12.inf,%apo.componentdesc%;Voice Clarity" -> "Voice Clarity". */
export function componentName(c: { friendly: string; desc: string }): string {
  if (c.friendly.trim() !== '') return c.friendly.trim()
  const d = c.desc
  const semi = d.lastIndexOf(';')
  return (semi >= 0 ? d.slice(semi + 1) : d).trim()
}

function isApoComponent(c: { classGuid: string }): boolean {
  return c.classGuid.trim().toLowerCase() === APO_CLASS_GUID
}

/** Windows' own APOs (Microsoft's copyright) are not reported: they are on nearly every endpoint and are not the usual suspects. */
function isMicrosoftApo(a: { name: string; copyright: string }): boolean {
  return /microsoft/i.test(a.copyright) || /microsoft/i.test(a.name)
}

/** The effect plugins on one endpoint, from its FxProperties values. */
export function endpointEffects(fx: EndpointScan['endpoints'][number]['fx'], scan: Pick<EndpointScan, 'apos' | 'clsids' | 'components'>): MicDocEffect[] {
  const apos = new Map(scan.apos.map((a) => [a.clsid.toLowerCase(), a] as const))
  const classes = new Map(scan.clsids.map((c) => [c.clsid.toLowerCase(), c.name.trim()] as const))
  const components = new Map(scan.components.map((c) => [c.instance.toLowerCase(), c] as const))
  const out: MicDocEffect[] = []
  const seen = new Set<string>()
  for (const entry of fx) {
    for (const value of entry.values) {
      const v = value.trim()
      const ref = v.toLowerCase()
      if (seen.has(ref)) continue
      if (GUID.test(v)) {
        if (!isEffectKey(entry.key) || ref === ZERO_GUID) continue
        const apo = apos.get(ref)
        const className = classes.get(ref) ?? ''
        if (apo ? isMicrosoftApo(apo) : /microsoft/i.test(className)) continue
        seen.add(ref)
        out.push({ name: knownEffectName(apo?.name.trim() || className || v, v), ref: v })
        continue
      }
      const swd = SWD_INSTANCE.exec(v)
      if (swd) {
        seen.add(ref)
        const c = components.get((swd[1] as string).toLowerCase())
        out.push({ name: knownEffectName(c ? componentName(c) : v, v), ref: v })
      }
    }
  }
  return out
}

/** The check for one microphone from a scan: its endpoint (or null) and the APO packages installed on the PC. */
export function checkFromScan(device: string, scan: EndpointScan, at: string): MicDocCheck {
  const raws: (RawEndpoint & { source: EndpointScan['endpoints'][number] })[] = scan.endpoints.map((e) => ({ id: e.id, deviceState: e.deviceState ?? null, desc: e.desc, iface: e.iface, source: e }))
  const hit = matchEndpoint(device, raws)
  const endpoint: MicDocEndpoint | null = hit
    ? {
        id: hit.id,
        name: endpointName(hit),
        state: endpointState(hit.deviceState),
        enhancementsOff: hit.source.sysfxOff === true,
        effects: endpointEffects(hit.source.fx, scan)
      }
    : null
  const installed = [...new Set(scan.components.filter(isApoComponent).map((c) => knownEffectName(componentName(c), c.instance)).filter((n) => n !== ''))]
  return { device, endpoint, installed, error: null, at }
}

/** Safe mode and screenshots: the owner's Arctis Nova 5 with Voice Clarity on it and Sonar installed. Nothing is read. */
export function fixtureScan(): EndpointScan {
  return {
    endpoints: [
      {
        id: '{243ded93-df2d-46ab-a9b7-2cc518b07cce}',
        deviceState: 1,
        desc: 'Kulaklık Mikrofon Bölümü',
        iface: 'SteelSeries Arctis Nova 5',
        sysfxOff: false,
        fx: [{ key: '{9e6136e0-57ab-4949-b57a-3627be142855},100', values: ['SWD\\DRIVERENUM\\{96bedf2c-18cb-4a15-b821-5e95ed0fea61}#VocaEffectPack&1&370cfc78&0'] }]
      },
      { id: '{a600f847-f1b6-499c-8fcc-f265ca796b88}', deviceState: 1, desc: 'CABLE Output', iface: 'VB-Audio Virtual Cable', sysfxOff: false, fx: [] },
      { id: '{11111111-2222-3333-4444-555555555555}', deviceState: 1, desc: 'Microphone', iface: 'Fake USB Mic', sysfxOff: false, fx: [] }
    ],
    apos: [{ clsid: '{C9453E73-8C5C-4463-9984-AF8BAB2F5447}', name: 'WM audio LFX APO', copyright: 'Copyright Microsoft' }],
    clsids: [],
    components: [
      { instance: '{96bedf2c-18cb-4a15-b821-5e95ed0fea61}#VocaEffectPack&1&370cfc78&0', classGuid: APO_CLASS_GUID, friendly: '', desc: '@oem12.inf,%apo.componentdesc%;Voice Clarity' },
      { instance: '{e83b603a-aba0-4d94-bf87-3bba62f4b383}#APOSwc&1&2a215b38&0', classGuid: APO_CLASS_GUID, friendly: '', desc: '@oem53.inf,%apo.componentdesc%;Sonar APO' }
    ]
  }
}
