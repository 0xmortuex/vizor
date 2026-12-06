/**
 * notifprefs: "Show an example" in Settings > Notifications. Shows one sample Windows notification of a
 * kind, through the toast keeper (so its click opens the same page a real one opens), even when that kind
 * is turned off: the person asked for it. Not recorded in the notification centre (it is not news).
 * Safe mode shows nothing outside the app window, so the request is refused there in words.
 */
import { z } from 'zod'
import type { InvokeMap, NotifprefsChannel } from '../shared/ipc'
import { NOTICE_ABOUT, type NoticeAbout } from '../shared/notice-targets'
import { t } from './i18n'

export const notifprefsIpcArgSchemas: { [C in NotifprefsChannel]: z.ZodType<InvokeMap[C]['args']> } = {
  'notifprefs:example': z.tuple([z.enum(NOTICE_ABOUT as [NoticeAbout, ...NoticeAbout[]])])
}

export type NotifprefsHandlers = {
  [C in NotifprefsChannel]: (...args: InvokeMap[C]['args']) => Promise<InvokeMap[C]['result']> | InvokeMap[C]['result']
}

/** The sample text of one kind, in the current language. */
export function noticeExample(about: NoticeAbout): { title: string; body: string } {
  return { title: t(`notifprefs.ex.${about}.title`), body: t(`notifprefs.ex.${about}.body`) }
}

export function createNotifprefsHandlers(d: { safeMode: boolean; show(about: NoticeAbout, title: string, body: string): void }): NotifprefsHandlers {
  return {
    'notifprefs:example': (about) => {
      if (d.safeMode) throw new Error(t('notifprefs.safeMode'))
      const ex = noticeExample(about)
      d.show(about, ex.title, ex.body)
    }
  }
}
