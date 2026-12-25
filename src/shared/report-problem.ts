/** The prefilled GitHub issue form behind "Report a problem". The browser opens it; Vizor sends nothing. */
import type { Translate } from './i18n'
import { UPDATE_FEED } from './updates'

/** Only the Vizor version, the Windows version and headings to fill in go in the link: it ends up in browser history. */
export function problemFormUrl(t: Translate, version: string, windows: string): string {
  const title = encodeURIComponent(t('doctor.problem.formTitle', { version }))
  const body = encodeURIComponent(t('doctor.problem.formBody', { version, windows }))
  return `https://github.com/${UPDATE_FEED.owner}/${UPDATE_FEED.repo}/issues/new?title=${title}&body=${body}`
}
