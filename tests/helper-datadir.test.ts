/**
 * rename: a helper (or bypass sign-in) task registered with the old data folder after the data moved to
 * %APPDATA%\vizor. The app reads the task's --data-dir, says what is wrong and asks the owner to set the
 * helper up again; it never re-registers the task itself.
 */
import { describe, expect, it } from 'vitest'
import { HelperConnection, helperDataDirProblem } from '../src/main/helper/connection'
import type { HelperListener } from '../src/main/helper/host'
import { buildHelperArguments, dataDirFromArguments, quoteArg, splitArgs } from '../src/main/helper/setup'
import { buildBypassTaskXml, readAutostartStatus } from '../src/main/zapret/autostart'

const OLD = 'C:\\Users\\Owner Name\\AppData\\Roaming\\game-control-center'
const NEW = 'C:\\Users\\Owner Name\\AppData\\Roaming\\vizor'

describe('reading the data folder back from a task', () => {
  it('splitArgs undoes quoteArg, including spaces, quotes and trailing backslashes', () => {
    const args = ['C:\\dev\\vizor', '--admin-helper', `--data-dir=${NEW}`, 'a"b', 'C:\\with space\\', '', 'plain']
    expect(splitArgs(args.map(quoteArg).join(' '))).toEqual(args)
  })

  it('finds --data-dir in what buildHelperArguments wrote', () => {
    const args = buildHelperArguments({ exePath: 'C:\\Program Files\\Vizor\\Vizor.exe', appPath: null, dataDir: OLD, zapretDir: null, winwsSha256: null })
    expect(dataDirFromArguments(args)).toBe(OLD)
    expect(dataDirFromArguments('--admin-helper')).toBeNull()
  })

  it('names the mismatch in plain words, ignoring letter case and a trailing backslash', () => {
    expect(helperDataDirProblem(NEW.toUpperCase() + '\\', NEW)).toBeNull()
    expect(helperDataDirProblem(OLD, NEW)).toMatch(/still uses the data folder .*game-control-center.*Set up the admin helper again/)
    expect(helperDataDirProblem(null, NEW)).toMatch(/does not name a data folder/)
  })
})

describe('HelperConnection with a task registered for the old folder', () => {
  function make(taskDir: string | null): { c: HelperConnection; ran: string[] } {
    const ran: string[] = []
    const c = new HelperConnection({
      safeMode: false,
      isInstalled: async () => true,
      listen: async (): Promise<HelperListener> => {
        ran.push('listen')
        return { helper: new Promise(() => undefined), close: async () => undefined }
      },
      writeSession: () => ran.push('session'),
      removeSession: () => undefined,
      runTask: async () => void ran.push('runTask'),
      logPath: 'L',
      taskDataDir: async () => taskDir,
      dataDir: NEW
    })
    return { c, ran }
  }

  it('refresh shows the reason as an error, so Settings offers "Set up admin helper"', async () => {
    const { c } = make(OLD)
    await c.refresh()
    expect(c.status.state).toBe('error')
    expect(c.status.message).toMatch(/game-control-center/)
  })

  it('starting the helper is refused with the reason, without running the task', async () => {
    const { c, ran } = make(OLD)
    await expect(c.ensure()).rejects.toThrow(/Set up the admin helper again/)
    expect(ran).toEqual([])
  })

  it('a task for this folder is simply installed', async () => {
    const { c } = make(NEW)
    await c.refresh()
    expect(c.status).toMatchObject({ state: 'installed', message: null })
  })
})

describe('the bypass sign-in task', () => {
  const SID = 'S-1-5-21-2195970716-2979504007-4125265674-1001'
  const launch = { exePath: 'C:\\Program Files\\Vizor\\Vizor.exe', appPath: null, dataDir: OLD, zapretDir: `${OLD}\\zapret`, winwsSha256: 'a'.repeat(64) }
  const xml = buildBypassTaskXml(launch, 'discord', SID)

  it('says when it still reads the profiles from the old folder', async () => {
    const s = await readAutostartStatus(async () => ({ stdout: xml, stderr: '' }), null, NEW)
    expect(s).toMatchObject({ registered: true, profileId: 'discord', detail: expect.stringMatching(/Turn autostart off and on again/) })
  })

  it('says nothing when the folder matches', async () => {
    const s = await readAutostartStatus(async () => ({ stdout: xml, stderr: '' }), null, OLD)
    expect(s.detail).toBeNull()
  })
})
