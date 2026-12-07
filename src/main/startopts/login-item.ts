/**
 * "Start with Windows": Electron's login item, always registered with START_AT_LOGIN_ARG (the
 * registration has used that argument since the option exists; Windows matches the entry by it).
 * Windows can refuse the change (policy, a security tool, a locked Run key) without an error from
 * Electron, so the setting is read back and a difference is raised in words.
 */
import { START_AT_LOGIN_ARG } from '../../shared/startopts'
import { t } from '../i18n'

export interface LoginItemApi {
  getLoginItemSettings: (o: { args: string[] }) => { openAtLogin: boolean }
  setLoginItemSettings: (o: { openAtLogin: boolean; args: string[] }) => void
}

export function loginItemOn(api: LoginItemApi): boolean {
  return api.getLoginItemSettings({ args: [START_AT_LOGIN_ARG] }).openAtLogin
}

export function setLoginItem(api: LoginItemApi, on: boolean): boolean {
  try {
    api.setLoginItemSettings({ openAtLogin: on, args: [START_AT_LOGIN_ARG] })
  } catch (err) {
    throw new Error(t('startopts.loginItem.failed', { error: (err as Error).message }), { cause: err })
  }
  const now = loginItemOn(api)
  if (now !== on) throw new Error(t(on ? 'startopts.loginItem.refusedOn' : 'startopts.loginItem.refusedOff'))
  return now
}
