/**
 * dpcdoc: the Windows Performance Recorder (wpr.exe, part of Windows 10 and 11) side of the stutter driver
 * finder. Only fixed text and fixed argument lists: nothing from the app goes into a command line except the
 * recording length, which the helper's schema bounds.
 *
 * The profile records the kernel's DPC and ISR events and the image rundown (Loader), which names the driver
 * each DPC/ISR routine belongs to. ProcessThread is part of every kernel trace WPR merges. File mode, so a
 * busy minute is never cut short by a full memory ring; the temporary files go to the helper's own
 * admin-only folder (-recordtempto). A fixed instance name keeps Vizor's recording apart from any WPR
 * recording the person runs themselves: Vizor only ever stops or cancels its own instance.
 */
import path from 'node:path'

/** WPR's instance name (must be the last argument of every wpr command that uses it). */
export const WPR_INSTANCE = 'VizorDpcDoc'
export const WPR_PROFILE_NAME = 'VizorDpc'
export const WPR_PROFILE_FILE = 'vizor-dpc.wprp'
export const WPR_TRACE_FILE = 'vizor-dpc.etl'

/** The recording profile. The profile Id must be Name.DetailLevel.LoggingMode. */
export const WPR_PROFILE = `<?xml version="1.0" encoding="utf-8"?>
<WindowsPerformanceRecorder Version="1.0" Author="Vizor" Comments="Vizor stutter driver finder: DPC and ISR times per driver">
  <Profiles>
    <SystemCollector Id="SC_VizorDpc" Name="Vizor DPC Kernel Logger">
      <BufferSize Value="1024"/>
      <Buffers Value="64"/>
    </SystemCollector>
    <SystemProvider Id="SP_VizorDpc">
      <Keywords>
        <Keyword Value="ProcessThread"/>
        <Keyword Value="Loader"/>
        <Keyword Value="DPC"/>
        <Keyword Value="Interrupt"/>
      </Keywords>
    </SystemProvider>
    <Profile Id="VizorDpc.Verbose.File" Name="VizorDpc" Description="Vizor stutter driver finder (DPC and ISR per driver)" LoggingMode="File" DetailLevel="Verbose">
      <Collectors>
        <SystemCollectorId Value="SC_VizorDpc">
          <SystemProviderId Value="SP_VizorDpc"/>
        </SystemCollectorId>
      </Collectors>
    </Profile>
  </Profiles>
</WindowsPerformanceRecorder>
`

/** wpr.exe in System32 (never from PATH). */
export function wprExe(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'wpr.exe')
}

export function wprStartArgs(workDir: string): string[] {
  return ['-start', `${path.join(workDir, WPR_PROFILE_FILE)}!${WPR_PROFILE_NAME}`, '-filemode', '-recordtempto', workDir, '-instancename', WPR_INSTANCE]
}

export function wprStopArgs(workDir: string): string[] {
  return ['-stop', path.join(workDir, WPR_TRACE_FILE), 'Vizor stutter driver finder', '-skipPdbGen', '-instancename', WPR_INSTANCE]
}

export function wprCancelArgs(): string[] {
  return ['-cancel', '-instancename', WPR_INSTANCE]
}

/** What wpr printed, on one line (it writes its errors to stdout). */
export function wprOutputText(stdout: string, stderr: string): string {
  return `${stdout} ${stderr}`.replace(/\s+/g, ' ').trim().slice(0, 400)
}
