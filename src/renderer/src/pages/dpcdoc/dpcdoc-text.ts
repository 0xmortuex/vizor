/** dpcdoc: the card's sentences, kept out of the component so they can be tested. */
import { DPC_FIXES, OTHER_MODULES, UNKNOWN_MODULE, splitDuration, type DpcFocus, type DpcModuleReport } from '../../../../shared/dpcdoc'
import type { I18n } from '../../../../shared/i18n'

/** "3.2 ms" / "850 µs". */
export function durationText(i: Pick<I18n, 't' | 'fmt'>, us: number): string {
  const d = splitDuration(us)
  return d.unit === 'ms' ? i.t('dpcdoc.unit.ms', { n: i.fmt.number(d.value) }) : i.t('dpcdoc.unit.us', { n: i.fmt.number(d.value) })
}

export function moduleName(i: Pick<I18n, 't'>, m: DpcModuleReport): string {
  if (m.file === UNKNOWN_MODULE) return i.t('dpcdoc.tbl.unknown')
  if (m.file === OTHER_MODULES) return i.t('dpcdoc.tbl.other')
  return m.file
}

/** "Your Wi-Fi driver (Intel, netwtw10.sys) blocks the processor for up to 3.2 ms. This causes stutter." */
export function culpritSentence(i: Pick<I18n, 't' | 'fmt'>, m: DpcModuleReport, focus: DpcFocus): string {
  const kind = i.t(`dpcdoc.kind.${m.kind}`)
  const what = m.vendor ? i.t('dpcdoc.res.what', { kind, vendor: m.vendor, file: m.file }) : i.t('dpcdoc.res.whatPlain', { kind, file: m.file })
  return i.t(focus === 'audio' ? 'dpcdoc.res.sentence.audio' : 'dpcdoc.res.sentence.stutter', { what, time: durationText(i, m.maxUs) })
}

export function fixTexts(i: Pick<I18n, 't'>, m: DpcModuleReport): string[] {
  const vendor = m.vendor ?? i.t('dpcdoc.res.theMaker')
  return DPC_FIXES[m.kind].map((id) => i.t(`dpcdoc.fix.${id}` as 'dpcdoc.fix.updateVendor', { vendor }))
}

export function riskText(i: Pick<I18n, 't'>, m: DpcModuleReport): { text: string; tone: 'danger' | 'warn' | 'ok' } {
  if (m.stutterRisk && m.crackleRisk) return { text: i.t('dpcdoc.risk.both'), tone: 'danger' }
  if (m.crackleRisk) return { text: i.t('dpcdoc.risk.crackle'), tone: 'danger' }
  if (m.stutterRisk) return { text: i.t('dpcdoc.risk.stutter'), tone: 'warn' }
  return { text: i.t('dpcdoc.risk.none'), tone: 'ok' }
}
