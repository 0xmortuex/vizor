/**
 * micdoc: the ONE thing the admin helper's `audio.restartServices` command does: restart the Windows audio
 * services (AudioEndpointBuilder and Audiosrv), start again any service that depends on them and was
 * running, and read their state back. The script is a constant; the command has no fields, so nothing from
 * the app becomes part of it. All sound on the PC stops for a few seconds while it runs.
 */

/** The services restarted, in the order Windows needs them. */
export const AUDIO_SERVICES = ['AudioEndpointBuilder', 'Audiosrv'] as const

export const RESTART_AUDIO_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$names = @('AudioEndpointBuilder', 'Audiosrv')
$dependents = @()
foreach ($n in $names) {
  foreach ($d in (Get-Service -Name $n).DependentServices) {
    if ($d.Status -eq 'Running' -and $names -notcontains $d.Name -and $dependents -notcontains $d.Name) { $dependents += $d.Name }
  }
}
Restart-Service -Name 'AudioEndpointBuilder' -Force
foreach ($n in $names) { if ((Get-Service -Name $n).Status -ne 'Running') { Start-Service -Name $n } }
foreach ($d in $dependents) {
  try { if ((Get-Service -Name $d).Status -ne 'Running') { Start-Service -Name $d } } catch { Write-Output ("dependent-failed={0}" -f $d) }
}
$deadline = (Get-Date).AddSeconds(20)
foreach ($n in $names + $dependents) {
  $s = Get-Service -Name $n
  while ($s.Status -ne 'Running' -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 250; $s.Refresh() }
  Write-Output ("{0}={1}" -f $s.Name, $s.Status)
}
`

export interface AudioRestartResult {
  /** Each service named in the output with its state after the restart ("Running"). */
  services: Record<string, string>
  /** Dependent services that were running before and could not be started again. */
  dependentsFailed: string[]
}

/** Read the script's "Name=Status" lines. Raises when either audio service is not running afterwards. */
export function parseRestartOutput(text: string): AudioRestartResult {
  const services: Record<string, string> = {}
  const dependentsFailed: string[] = []
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([\w.-]+)=(\S+)\s*$/.exec(line)
    if (!m) continue
    const [, name, value] = m as unknown as [string, string, string]
    if (name === 'dependent-failed') dependentsFailed.push(value)
    else services[name] = value
  }
  for (const n of AUDIO_SERVICES) {
    const state = Object.entries(services).find(([k]) => k.toLowerCase() === n.toLowerCase())?.[1]
    if (state === undefined) throw new Error(`the restart did not report the state of ${n}`)
    if (state !== 'Running') throw new Error(`${n} is ${state} after the restart, not Running`)
  }
  return { services, dependentsFailed }
}

/** Run the fixed script (elevated, in the helper) and check both services run again. */
export async function restartAudioServices(run: (script: string) => Promise<string>, log: (line: string) => void): Promise<AudioRestartResult> {
  log('audio.restartServices: restarting AudioEndpointBuilder and Audiosrv')
  const result = parseRestartOutput(await run(RESTART_AUDIO_SCRIPT))
  log(`audio.restartServices: ${Object.entries(result.services).map(([k, v]) => `${k}=${v}`).join(', ')}${result.dependentsFailed.length > 0 ? `; not started again: ${result.dependentsFailed.join(', ')}` : ''}`)
  return result
}
