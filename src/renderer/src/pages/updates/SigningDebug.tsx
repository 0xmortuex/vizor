/**
 * Settings › Updates › Debug rows: is this build signed, and does the updater check the publisher of an
 * update (src/shared/update-signing.ts, docs/CODE-SIGNING.md). Rendered inside the card's <dl>.
 */
import type { ReactNode } from 'react'
import type { UpdateSigningInfo } from '../../../../shared/update-signing'
import type { UpdatesSnapshot } from '../../../../shared/updates'
import { useI18n } from '../../i18n'

function verificationText(t: ReturnType<typeof useI18n>['t'], g: UpdateSigningInfo): string {
  const names = g.publisherNames.join(' | ')
  switch (g.verification) {
    case 'active':
      return t('updates.debug.verify.active', { names })
    case 'mismatch':
      return t('updates.debug.verify.mismatch', { names })
    case 'active-unsigned':
      return t('updates.debug.verify.activeUnsigned', { names })
    case 'active-unknown':
      return t('updates.debug.verify.activeUnknown', { names })
    case 'off':
      return t('updates.debug.verify.off')
    case 'off-signed':
      return t('updates.debug.verify.offSigned')
    case 'no-config':
      return t('updates.debug.verify.noConfig')
    case 'unknown':
      return t('updates.debug.verify.unknown', { error: g.configError ?? '?' })
  }
}

export function SigningDebugRows({ s }: { s: UpdatesSnapshot }): ReactNode {
  const { t } = useI18n()
  if (s.signingError !== null) {
    return (
      <>
        <dt>{t('updates.debug.build')}</dt>
        <dd className="mono updates-raw">{t('updates.debug.signingError', { error: s.signingError })}</dd>
      </>
    )
  }
  const g = s.signing
  if (g === null) {
    return (
      <>
        <dt>{t('updates.debug.build')}</dt>
        <dd className="mono">{t('updates.debug.build.reading')}</dd>
      </>
    )
  }
  const b = g.build
  const build =
    b.state === 'signed'
      ? t('updates.debug.build.signed', { subject: b.subject ?? '?' })
      : b.state === 'unsigned'
        ? t('updates.debug.build.unsigned')
        : b.state === 'invalid'
          ? t('updates.debug.build.invalid', { status: b.status ?? '?' })
          : t('updates.debug.build.unknown', { error: b.error ?? '?' })
  return (
    <>
      <dt>{t('updates.debug.build')}</dt>
      <dd className="mono updates-raw">{build}</dd>
      <dt>{t('updates.debug.verify')}</dt>
      <dd className="mono updates-raw">{verificationText(t, g)}</dd>
    </>
  )
}
