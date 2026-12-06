/**
 * The real readers and actions for the old-app cleanup, and the in-memory fake used in safe mode
 * (VIZOR_OLDAPP_FIXTURE=1 shows a made-up old install; =running also pretends it is running).
 */
import fs from 'node:fs'
import { ExecError, runFile, runPowerShell } from '../exec'
import { listProcesses } from '../processes/list'
import { LEGACY_EXE_NAME, LEGACY_HELPER_TASK_NAME, LEGACY_UNINSTALL_KEY, type OldAppEntry, type OldAppTask } from '../../shared/oldapp'
import { buildUninstallQueryScript, parseUninstallEntries, readOldTask } from './detect'
import type { OldAppDeps } from './service'

type Backend = Pick<OldAppDeps, 'readEntries' | 'readTask' | 'runningPids' | 'exists' | 'runUninstaller' | 'deleteTask'>

/** Read-only detection on the real PC; the two actions run only from the removal button. */
export function realOldAppBackend(deleteTaskThroughHelper: () => Promise<{ removed: boolean }>): Backend {
  return {
    readEntries: async () => parseUninstallEntries(await runPowerShell(buildUninstallQueryScript(), 20000)),
    readTask: () => readOldTask((file, args) => runFile(file, args, 10000)),
    runningPids: async () => (await listProcesses()).filter((p) => p.name.toLowerCase() === LEGACY_EXE_NAME.toLowerCase()).map((p) => p.pid),
    exists: (file) => fs.existsSync(file),
    runUninstaller: async (exe, args) => {
      try {
        await runFile(exe, args, 10 * 60_000)
        return 0
      } catch (err) {
        // A non-zero exit is not the verdict: the entry being gone is (checked by the service).
        if (err instanceof ExecError && err.exitCode !== null && !err.timedOut) return err.exitCode
        throw err
      }
    },
    deleteTask: deleteTaskThroughHelper
  }
}

const FAKE_DIR = 'C:\\Program Files\\Game Control Center'
const FAKE_UNINSTALLER = `${FAKE_DIR}\\Uninstall Game Control Center.exe`

/** Safe mode: a made-up old install in memory. Nothing on the PC is read or changed. */
export function fixtureOldAppBackend(mode: string | null, log: (line: string) => void): Backend {
  let entries: OldAppEntry[] =
    mode === null
      ? []
      : [
          {
            hive: 'HKLM',
            view: '64',
            key: `HKEY_LOCAL_MACHINE\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${LEGACY_UNINSTALL_KEY}`,
            displayName: 'Game Control Center 2.4.35',
            displayVersion: '2.4.35',
            publisher: '',
            installLocation: '',
            uninstallString: `"${FAKE_UNINSTALLER}" /allusers`,
            quietUninstallString: `"${FAKE_UNINSTALLER}" /allusers /S`
          }
        ]
  let task: OldAppTask | null =
    mode === null
      ? null
      : {
          name: LEGACY_HELPER_TASK_NAME,
          command: `${FAKE_DIR}\\Game Control Center.exe`,
          arguments: '--admin-helper --data-dir=C:\\Users\\player\\AppData\\Roaming\\game-control-center',
          runLevel: 'HighestAvailable',
          looksLikeHelper: true
        }
  let uninstallerPresent = mode !== null
  return {
    readEntries: () => Promise.resolve(entries),
    readTask: () => Promise.resolve(task),
    runningPids: () => Promise.resolve(mode === 'running' ? [4242] : []),
    exists: (file) => (file === FAKE_UNINSTALLER ? uninstallerPresent : file.toLowerCase().endsWith('data.json')),
    runUninstaller: (exe, args) => {
      log(`safe mode: would run "${exe}" ${args.join(' ')}`)
      entries = []
      uninstallerPresent = false
      return Promise.resolve(0)
    },
    deleteTask: () => {
      log(`safe mode: would delete the task "${LEGACY_HELPER_TASK_NAME}"`)
      const removed = task !== null
      task = null
      return Promise.resolve({ removed })
    }
  }
}
