/**
 * Start the bypass at logon through the app's own scheduled task.
 *
 * Registering the task needs admin rights, so it is done by the already
 * elevated helper (one typed command each way: bypass.autostart.enable /
 * bypass.autostart.disable). The helper builds a task whose action is fixed:
 * the app's own exe with --admin-helper and --start-bypass=<profile id>, run
 * at logon of the current user with the highest run level. Nothing the caller
 * sends becomes part of the command except a profile id that is checked
 * against the stored profiles.
 *
 * Everything that touches the system goes through the injected CommandRunner
 * and file operations, so tests drive it with fakes.
 */
import { HELPER_FLAG } from '../../shared/app'
import { idSchema } from '../../shared/schemas'
import { BYPASS_TASK_NAME, START_BYPASS_FLAG, type AutostartStatus } from '../../shared/zapret'
import { validateWinwsArgs } from '../bypass/winws-args'
import { ExecError, type ExecResult } from '../exec'
import { dataDirFromArguments, parseWhoamiSid, quoteArg, xmlEscape } from '../helper/setup' // rename: dataDirFromArguments
import { samePath } from '../data-location' // rename
import { t } from '../i18n'

export type CommandRunner = (file: string, args: readonly string[]) => Promise<ExecResult>

export interface AutostartLaunch {
  /** The exe the task runs (the installed app exe, or electron.exe in development). */
  exePath: string
  /** Development only: the app folder electron.exe loads. */
  appPath: string | null
  dataDir: string
  zapretDir: string
  /** The pin of winws.exe and the libraries and drivers next to it (winws-gate manifestPin). */
  zapretPin: string
}

export class AutostartError extends Error {
  override name = 'AutostartError'
}

export function buildBypassTaskArguments(launch: AutostartLaunch, profileId: string): string {
  if (!idSchema.safeParse(profileId).success) throw new AutostartError(`"${profileId}" is not a valid profile id`)
  const args = [
    ...(launch.appPath ? [launch.appPath] : []),
    HELPER_FLAG,
    `--data-dir=${launch.dataDir}`,
    `--zapret-dir=${launch.zapretDir}`,
    `--zapret-pin=${launch.zapretPin}`,
    `${START_BYPASS_FLAG}=${profileId}`
  ]
  return args.map(quoteArg).join(' ')
}

export function buildBypassTaskXml(launch: AutostartLaunch, profileId: string, userSid: string): string {
  if (!/^S-1-5-21(-\d+){3,4}$/.test(userSid)) throw new AutostartError(`unexpected user SID: ${userSid}`)
  if (!/^[0-9a-f]{64}$/.test(launch.zapretPin)) throw new AutostartError('the Zapret pin must be 64 hex characters (a hash)')
  return [
    '<?xml version="1.0" encoding="UTF-16"?>',
    '<Task version="1.3" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">',
    '  <RegistrationInfo>',
    `    <Description>${xmlEscape('Starts the Vizor bypass (winws) at sign-in with the profile chosen in the app.')}</Description>`,
    `    <URI>\\${xmlEscape(BYPASS_TASK_NAME)}</URI>`,
    '  </RegistrationInfo>',
    '  <Triggers>',
    '    <LogonTrigger>',
    '      <Enabled>true</Enabled>',
    `      <UserId>${userSid}</UserId>`,
    '    </LogonTrigger>',
    '  </Triggers>',
    '  <Principals>',
    '    <Principal id="Author">',
    `      <UserId>${userSid}</UserId>`,
    '      <LogonType>InteractiveToken</LogonType>',
    '      <RunLevel>HighestAvailable</RunLevel>',
    '    </Principal>',
    '  </Principals>',
    '  <Settings>',
    '    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>',
    '    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>',
    '    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>',
    '    <AllowHardTerminate>true</AllowHardTerminate>',
    '    <StartWhenAvailable>false</StartWhenAvailable>',
    '    <AllowStartOnDemand>true</AllowStartOnDemand>',
    '    <Enabled>true</Enabled>',
    '    <Hidden>false</Hidden>',
    '    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>',
    '    <Priority>7</Priority>',
    '  </Settings>',
    '  <Actions Context="Author">',
    '    <Exec>',
    `      <Command>${xmlEscape(launch.exePath)}</Command>`,
    `      <Arguments>${xmlEscape(buildBypassTaskArguments(launch, profileId))}</Arguments>`,
    '    </Exec>',
    '  </Actions>',
    '</Task>',
    ''
  ].join('\r\n')
}

function xmlUnescape(s: string): string {
  return s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
}

export interface ParsedAutostartTask {
  command: string | null
  arguments: string | null
  profileId: string | null
  hasLogonTrigger: boolean
  runLevel: string | null
}

/** Read what an existing bypass task would run (output of `schtasks /query /tn ... /xml`). */
export function parseAutostartTaskXml(xml: string): ParsedAutostartTask {
  const text = xml.replaceAll(String.fromCharCode(0), '') // tolerate UTF-16 text read as bytes
  const pick = (re: RegExp): string | null => {
    const m = re.exec(text)
    return m ? xmlUnescape((m[1] as string).trim()) : null
  }
  const args = pick(/<Arguments>([\s\S]*?)<\/Arguments>/)
  const idMatch = args ? new RegExp(`${START_BYPASS_FLAG}=([a-z0-9][a-z0-9-]{0,63})`).exec(args) : null
  return {
    command: pick(/<Command>([\s\S]*?)<\/Command>/),
    arguments: args,
    profileId: idMatch ? (idMatch[1] as string) : null,
    hasLogonTrigger: /<LogonTrigger[\s>/]/.test(text),
    runLevel: pick(/<RunLevel>([\s\S]*?)<\/RunLevel>/)
  }
}

export interface BypassAutostartDeps {
  run: CommandRunner
  /** What the logon task runs; null when the helper has no winws pinned (enable then refuses). */
  launch: AutostartLaunch | null
  /** The stored profiles, re-read each time (data.json can change while the helper runs). */
  profiles: () => { id: string; args: string[] }[]
  /** Where the task XML is written for schtasks (a folder ordinary users cannot edit). */
  tempDir: string
  nonce: () => string
  writeFile: (file: string, data: Buffer) => void
  removeFile: (file: string) => void
  log: (line: string) => void
}

async function taskExists(run: CommandRunner): Promise<boolean> {
  try {
    await run('schtasks.exe', ['/query', '/tn', BYPASS_TASK_NAME])
    return true
  } catch (err) {
    if (err instanceof ExecError && err.exitCode === 1) return false
    throw err
  }
}

/** The elevated side: registers and removes the task. Used by the helper's command handler. */
export class BypassAutostart {
  constructor(private readonly deps: BypassAutostartDeps) {}

  async enable(profileId: string): Promise<{ taskName: string; profileId: string }> {
    const d = this.deps
    if (!idSchema.safeParse(profileId).success) throw new AutostartError(`"${profileId}" is not a valid profile id`)
    const profile = d.profiles().find((p) => p.id === profileId)
    if (!profile) throw new AutostartError(t('bypass.autostartMain.noProfile', { id: profileId }))
    const launch = d.launch
    if (launch === null) {
      throw new AutostartError(t('bypass.autostartMain.noPin'))
    }
    validateWinwsArgs(profile.args, launch.zapretDir) // refuse now, not at the next sign-in
    const sid = parseWhoamiSid((await d.run('whoami.exe', ['/user', '/fo', 'csv', '/nh'])).stdout)
    const xml = buildBypassTaskXml(launch, profileId, sid)
    const file = `${d.tempDir.replace(/[\\/]+$/, '')}\\vizor-bypass-task-${d.nonce()}.xml`
    d.writeFile(file, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(xml, 'utf16le')]))
    try {
      await d.run('schtasks.exe', ['/create', '/tn', BYPASS_TASK_NAME, '/xml', file, '/f'])
    } finally {
      d.removeFile(file)
    }
    if (!(await taskExists(d.run))) throw new AutostartError(t('bypass.autostartMain.notCreated'))
    d.log(`bypass autostart registered for profile "${profileId}" (task "${BYPASS_TASK_NAME}")`)
    return { taskName: BYPASS_TASK_NAME, profileId }
  }

  async disable(): Promise<{ removed: boolean }> {
    const d = this.deps
    if (!(await taskExists(d.run))) {
      d.log(`bypass autostart: task "${BYPASS_TASK_NAME}" was not registered; nothing to remove`)
      return { removed: false }
    }
    await d.run('schtasks.exe', ['/delete', '/tn', BYPASS_TASK_NAME, '/f'])
    if (await taskExists(d.run)) throw new AutostartError(t('bypass.autostartMain.notRemoved', { task: BYPASS_TASK_NAME }))
    d.log(`bypass autostart removed (task "${BYPASS_TASK_NAME}")`)
    return { removed: true }
  }
}

/**
 * Read-only status for the UI (runs without admin rights). The profile comes
 * from the task itself when Windows lets us read it, else from what the app
 * recorded when it registered the task. `dataDir`: the app's data folder; a task registered with another
 * one (before the data folder moved to %APPDATA%\vizor) says so in `detail`. `currentPin`: the pin of the
 * Zapret files on disk now (null = not known); a task with another one is refused by the helper at sign-in.
 */
export async function readAutostartStatus(run: CommandRunner, recordedProfileId: string | null, dataDir?: string, currentPin: string | null = null): Promise<AutostartStatus> {
  let xml: string
  try {
    xml = (await run('schtasks.exe', ['/query', '/tn', BYPASS_TASK_NAME, '/xml'])).stdout
  } catch (err) {
    if (err instanceof ExecError && err.exitCode === 1) {
      return { registered: false, profileId: null, profileSource: 'none', detail: null, blocked: false }
    }
    return { registered: null, profileId: recordedProfileId, profileSource: recordedProfileId ? 'app-record' : 'none', detail: t('bypass.autostartMain.unreadable', { error: (err as Error).message }), blocked: false }
  }
  const parsed = parseAutostartTaskXml(xml)
  // rename: begin
  const taskDir = parsed.arguments === null ? null : dataDirFromArguments(parsed.arguments)
  // U+FFFD: schtasks wrote a non-English folder name in the console code page; the two cannot be compared.
  const oldDir = dataDir !== undefined && taskDir !== null && !taskDir.includes('\uFFFD') && !samePath(taskDir, dataDir) ? t('datamove.autostart.oldDir', { taskDir, dir: dataDir }) : null
  // A task an older version made pins only winws.exe: this version's helper refuses it at sign-in.
  const outdated = parsed.arguments?.includes('--winws-sha256=') === true ? t('bypass.autostartMain.outdatedPin') : null
  const taskPin = /--zapret-pin=([0-9a-f]{64})/.exec(parsed.arguments ?? '')?.[1] ?? null
  const changed = currentPin !== null && taskPin !== null && taskPin !== currentPin ? t('bypass.autostartMain.changedPin') : null
  const blocked = outdated !== null || changed !== null
  const detail = [oldDir, outdated, changed].filter((d) => d !== null).join(' ') || null
  if (parsed.profileId) return { registered: true, profileId: parsed.profileId, profileSource: 'task', detail, blocked }
  // rename: end
  return {
    registered: true,
    profileId: recordedProfileId,
    profileSource: recordedProfileId ? 'app-record' : 'none',
    detail: t('bypass.autostartMain.noProfileInTask'),
    blocked
  }
}
