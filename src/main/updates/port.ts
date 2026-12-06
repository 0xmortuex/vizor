/**
 * The one place that talks to electron-updater. The service (./service.ts) only sees UpdaterPort, so the
 * tests drive it with a fake. Never created in safe mode or in an unpackaged run (the service decides).
 *
 * Settings that matter:
 * - autoDownload off: the service starts the download itself, after the check.
 * - autoInstallOnAppQuit off: nothing is installed unless the person clicked "Restart to install".
 * - The installer's SHA-512 from latest.yml is checked by electron-updater before `ready`. A publisher
 *   signature is checked only when app-update.yml names a publisher, which electron-builder writes only for
 *   a signed build (scripts/signing.mts, docs/CODE-SIGNING.md). Settings › Updates › Debug shows which.
 */
import { NsisUpdater } from 'electron-updater'
import { UPDATE_FEED } from '../../shared/updates'

export interface UpdateCheck {
  /** The newest version on the feed for this channel. */
  version: string
  /** Newer than the running version. */
  available: boolean
}

export interface UpdaterPort {
  setAllowPrerelease(allow: boolean): void
  check(): Promise<UpdateCheck>
  /** Download the found update and verify it; resolves when it is ready to install. */
  download(onProgress: (percent: number) => void): Promise<void>
  /** Start the installer (silent, one Windows admin prompt, the app starts again after). False when it could not start. */
  install(): boolean
}

export function createElectronUpdaterPort(log: { info: (line: string) => void; error: (line: string) => void }): UpdaterPort {
  // Vizor is a Windows NSIS app; the NSIS updater directly (the autoUpdater singleton is typed without install()).
  const u = new NsisUpdater()
  u.autoDownload = false
  u.autoInstallOnAppQuit = false
  u.allowDowngrade = false
  u.disableWebInstaller = true
  u.logger = {
    info: (m: unknown) => log.info(`updates: ${String(m)}`),
    warn: (m: unknown) => log.info(`updates: warning: ${String(m)}`),
    error: (m: unknown) => log.error(`updates: ${String(m)}`),
    debug: (m: string) => log.info(`updates: ${m}`)
  }
  u.setFeedURL({ provider: UPDATE_FEED.provider, owner: UPDATE_FEED.owner, repo: UPDATE_FEED.repo })
  // signing: the publisher check of a download (only called when app-update.yml names a publisher), logged.
  const verifyPublisher = u.verifyUpdateCodeSignature
  u.verifyUpdateCodeSignature = async (publisherNames, file) => {
    const refusal = await verifyPublisher(publisherNames, file)
    if (refusal === null) log.info(`updates: the download is signed by the required publisher (${publisherNames.join(' | ')})`)
    else log.error(`updates: the download is NOT signed by the required publisher (${publisherNames.join(' | ')}); it is refused`)
    return refusal
  }
  // electron-updater also emits every failure as an 'error' event; without a listener EventEmitter would throw.
  // The same error rejects the check or download promise, which the service records and shows.
  u.on('error', (err: Error) => log.error(`updates: error event: ${err.message}`))
  return {
    setAllowPrerelease: (allow) => {
      u.allowPrerelease = allow
    },
    check: async () => {
      const r = await u.checkForUpdates()
      if (r === null) throw new Error('The updater is not active in this build (it only runs in the installed app).')
      return { version: r.updateInfo.version, available: r.isUpdateAvailable }
    },
    download: async (onProgress) => {
      const listener = (p: { percent: number }): void => onProgress(p.percent)
      u.on('download-progress', listener)
      try {
        await u.downloadUpdate()
      } finally {
        u.off('download-progress', listener)
      }
    },
    install: () => u.install(true, true)
  }
}
