/**
 * The tray icon shown while Vizor waits after sign-in: "Starting in N s" as its tooltip, and a menu
 * with Start now, Open Vizor and Quit. A click on the icon opens Vizor (as the normal tray icon does).
 * It is removed when the wait ends; the normal tray icon is created by the app after that.
 */
import { Menu, Tray } from 'electron'
import { APP_NAME } from '../../shared/app'
import { t } from '../i18n'
import type { WaitActions, WaitView } from './gate'

export function createWaitTray(iconPath: string, actions: WaitActions): WaitView {
  const tray = new Tray(iconPath)
  tray.on('click', actions.open)
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: t('startopts.tray.startNow'), click: actions.startNow },
      { label: t('startopts.tray.open', { app: APP_NAME }), click: actions.open },
      { type: 'separator' },
      { label: t('startopts.tray.quit'), click: actions.quit }
    ])
  )
  return {
    show: (secondsLeft) => tray.setToolTip(`${APP_NAME}\n${t('startopts.tray.startingIn', { seconds: secondsLeft })}`),
    close: () => tray.destroy()
  }
}
