/**
 * Graphics driver check (driver) on the Doctor page, and its Dashboard tile.
 * Basic: "Your NVIDIA driver 560.94 — a newer one (566.03) is available" with "Open download page", or a green
 * "Up to date" chip; a failed lookup says why and never says "up to date". AMD and Intel: the installed version
 * and the vendor's page ("can't check automatically"). Advanced: Game Ready or Studio, release dates, every card.
 * Debug: what is sent, the raw WMI values, nvidia-smi, the request URLs and the start of NVIDIA's answer.
 * Nothing is downloaded or installed; the only action opens the vendor's page in the browser.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { ExternalLink, MonitorCog, RefreshCw } from 'lucide-react'
import { compareVersions, NVIDIA_PRODUCTS_URL, type DriverError, type DriverSnapshot, type DriverTrack, type GpuDriverStatus, type GpuVendor } from '../../../../shared/driver'
import type { Translate } from '../../../../shared/i18n'
import { errorMessage, invoke } from '../../api'
import { AsyncButton, Button, Card, Notice, Segmented, Spinner } from '../../components/ui'
import { SettingRow, StatusChip } from '../../components/ds'
import { Level } from '../../levels'
import { useI18n, useT } from '../../i18n'
import { useApp } from '../../state'
import './driver.css'

export function useDriver(): { snap: DriverSnapshot | null; error: string | null; setSnap: (s: DriverSnapshot) => void } {
  const [snap, setSnap] = useState<DriverSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    invoke('driver:get').then(
      (s) => {
        if (alive) {
          setSnap(s)
          setError(null)
        }
      },
      (e: unknown) => {
        if (alive) setError(errorMessage(e))
      }
    )
    return () => {
      alive = false
    }
  }, [])
  return { snap, error, setSnap }
}

const VENDOR_NAME: Record<GpuVendor, string> = { nvidia: 'NVIDIA', amd: 'AMD', intel: 'Intel', other: '' }

export function errorText(t: Translate, e: DriverError): string {
  return t(`driver.err.${e.code}`, { detail: e.detail })
}

function installed(s: GpuDriverStatus): string {
  return s.gpu.publicVersion ?? s.gpu.windowsVersion
}

function chipFor(t: Translate, s: GpuDriverStatus): { tone: 'ok' | 'warn' | 'danger' | 'info' | 'off'; text: string } {
  switch (s.state) {
    case 'update':
      return { tone: 'warn', text: t('driver.chip.update') }
    case 'current':
      return { tone: 'ok', text: t('driver.chip.current') }
    case 'error':
      return { tone: 'danger', text: t('driver.chip.error') }
    case 'pending':
      return { tone: 'off', text: t('driver.chip.pending') }
    case 'unknown':
      return { tone: 'info', text: t('driver.chip.unknown') }
    case 'manual':
      return { tone: 'info', text: t('driver.chip.manual') }
  }
}

/** The one sentence Basic shows for a card. */
function headline(t: Translate, s: GpuDriverStatus): string {
  const vendor = VENDOR_NAME[s.gpu.vendor]
  const version = installed(s)
  switch (s.state) {
    case 'update':
      return t('driver.basic.update', { vendor, version, latest: s.latest?.version ?? '' })
    case 'current':
      // A beta or hotfix driver can be newer than anything NVIDIA lists.
      return s.latest && compareVersions(version, s.latest.version) > 0
        ? t('driver.basic.newer', { vendor, version, latest: s.latest.version })
        : t('driver.basic.current', { vendor, version })
    case 'unknown':
      return t('driver.basic.unknown', { name: s.gpu.name, raw: s.gpu.windowsVersion, latest: s.latest?.version ?? '' })
    case 'error':
    case 'pending':
      return t('driver.basic.installed', { vendor, version })
    case 'manual':
      return s.gpu.vendor === 'other' ? t('driver.basic.other', { name: s.gpu.name, version }) : t('driver.basic.manual', { vendor, version })
  }
}

function OpenButton({ url, primary }: { url: string; primary?: boolean }): ReactNode {
  const { run } = useApp()
  const t = useT()
  return (
    <Button variant={primary ? 'primary' : 'default'} icon={ExternalLink} onClick={() => void run(t('driver.openRun'), () => invoke('driver:openDownload', url))}>
      {t('driver.open')}
    </Button>
  )
}

function BasicView({ snap }: { snap: DriverSnapshot }): ReactNode {
  const t = useT()
  if (snap.primary === null) return <p className="small muted">{t('driver.noGpu')}</p>
  const s = snap.statuses[snap.primary] as GpuDriverStatus
  const chip = chipFor(t, s)
  return (
    <div className="stack driver-basic">
      <div className="row driver-headline">
        <p className="driver-sentence">{headline(t, s)}</p>
        <StatusChip tone={chip.tone}>{chip.text}</StatusChip>
      </div>
      {s.state === 'error' && s.error && (
        <Notice tone="warn" title={t('driver.err.title')}>
          {errorText(t, s.error)}
        </Notice>
      )}
      {s.state === 'manual' && s.gpu.vendor !== 'other' && <p className="small muted">{t('driver.basic.manualWhy', { vendor: VENDOR_NAME[s.gpu.vendor] })}</p>}
      {s.state === 'update' && <p className="small muted">{t('driver.basic.howTo')}</p>}
      {s.downloadUrl && s.state !== 'current' && (
        <div className="btn-row">
          <OpenButton url={s.downloadUrl} primary={s.state === 'update'} />
        </div>
      )}
    </div>
  )
}

function release(t: Translate, fmtDate: (iso: string) => string, r: { version: string; releaseDate: string | null } | null): string {
  if (r === null) return t('driver.adv.none')
  return r.releaseDate ? t('driver.adv.release', { version: r.version, date: fmtDate(r.releaseDate) }) : r.version
}

function AdvancedView({ snap, onTrack }: { snap: DriverSnapshot; onTrack: (t: DriverTrack) => void }): ReactNode {
  const { t, fmt } = useI18n()
  const fmtDate = (iso: string): string => fmt.date(new Date(`${iso}T12:00:00`), { year: 'numeric', month: 'short', day: 'numeric' })
  const hasNvidia = snap.gpus.some((g) => g.vendor === 'nvidia')
  return (
    <div className="stack driver-advanced">
      {hasNvidia && (
        <div className="row driver-track">
          <span className="small">{t('driver.adv.track')}</span>
          <Segmented<DriverTrack>
            label={t('driver.adv.track')}
            value={snap.track}
            onChange={onTrack}
            options={[
              { value: 'game-ready', label: t('driver.adv.gameReady') },
              { value: 'studio', label: t('driver.adv.studio') }
            ]}
          />
        </div>
      )}
      {hasNvidia && <p className="small muted">{t('driver.adv.trackHint')}</p>}
      <div className="driver-table-wrap">
        <table className="table" aria-label={t('driver.adv.allGpus')}>
          <thead>
            <tr>
              <th scope="col">{t('driver.adv.card')}</th>
              <th scope="col">{t('driver.adv.installed')}</th>
              <th scope="col">{t('driver.adv.gameReady')}</th>
              <th scope="col">{t('driver.adv.studio')}</th>
              <th scope="col">{t('driver.adv.state')}</th>
            </tr>
          </thead>
          <tbody>
            {snap.statuses.map((s, i) => {
              const chip = chipFor(t, s)
              const ok = s.lookup?.ok ? s.lookup : null
              return (
                <tr key={`${s.gpu.name}-${i}`}>
                  <td>{s.gpu.name}</td>
                  <td>
                    {installed(s)}
                    {s.gpu.driverDate && <span className="small muted"> · {fmtDate(s.gpu.driverDate)}</span>}
                  </td>
                  <td>{s.gpu.vendor === 'nvidia' ? (ok ? release(t, fmtDate, ok.gameReady) : '-') : t('driver.adv.notChecked')}</td>
                  <td>{s.gpu.vendor === 'nvidia' ? (ok ? release(t, fmtDate, ok.studio) : '-') : t('driver.adv.notChecked')}</td>
                  <td>
                    <StatusChip tone={chip.tone}>{chip.text}</StatusChip>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {snap.statuses
        .filter((s, i) => i !== snap.primary && s.state === 'error' && s.error)
        .map((s) => (
          <Notice key={s.gpu.name} tone="warn" title={s.gpu.name}>
            {errorText(t, s.error as DriverError)}
          </Notice>
        ))}
    </div>
  )
}

function DebugView({ snap }: { snap: DriverSnapshot }): ReactNode {
  const t = useT()
  const lookups = snap.statuses.flatMap((s) => (s.lookup ? [s.lookup] : []))
  return (
    <div className="stack driver-debug">
      <h3 className="driver-h3">{t('driver.debug.sentTitle')}</h3>
      <p className="small">{t('driver.debug.sent')}</p>
      <h3 className="driver-h3">{t('driver.debug.wmi')}</h3>
      {snap.gpus.length === 0 ? (
        <p className="small muted">{t('driver.noGpu')}</p>
      ) : (
        <pre className="driver-pre mono small">{JSON.stringify(snap.gpus.map((g) => g.raw), null, 2)}</pre>
      )}
      <h3 className="driver-h3">nvidia-smi</h3>
      <pre className="driver-pre mono small">
        {snap.nvidiaSmi === null ? t('driver.debug.smiNotRun') : snap.nvidiaSmi.error ? t('driver.debug.smiFailed', { error: snap.nvidiaSmi.error }) : snap.nvidiaSmi.output}
      </pre>
      <h3 className="driver-h3">{t('driver.debug.requests')}</h3>
      {lookups.length === 0 ? (
        <p className="small muted">{t('driver.debug.noRequests')}</p>
      ) : (
        <ul className="driver-urls small mono">
          <li>{NVIDIA_PRODUCTS_URL}</li>
          {lookups.map((l) => l.requestUrl && <li key={l.gpuName}>{l.requestUrl}</li>)}
        </ul>
      )}
      {lookups.map((l) => (
        <div key={l.gpuName} className="stack">
          <h3 className="driver-h3">{t('driver.debug.response', { name: l.gpuName })}</h3>
          {l.ok ? (
            <>
              <p className="small mono">{t('driver.debug.ids', { product: l.productName, psid: l.psid, pfid: l.pfid, os: l.osId })}</p>
              <pre className="driver-pre mono small">{l.rawExcerpt}</pre>
            </>
          ) : (
            <p className="small mono">
              {l.error.code}: {l.error.detail}
            </p>
          )}
        </div>
      ))}
    </div>
  )
}

export function DriverCard(): ReactNode {
  const { run } = useApp()
  const { t, fmt } = useI18n()
  const { snap, error, setSnap } = useDriver()
  const when = useCallback((iso: string) => fmt.date(new Date(iso), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }), [fmt])
  return (
    <Card
      title={t('driver.title')}
      icon={MonitorCog}
      searchId="driver.card"
      actions={
        <AsyncButton
          icon={RefreshCw}
          size="small"
          onRun={async () => {
            const s = await run(t('driver.checkRun'), () => invoke('driver:check'))
            if (s) setSnap(s)
          }}
        >
          {t('driver.checkNow')}
        </AsyncButton>
      }
    >
      {error && (
        <Notice tone="danger" title={t('driver.failedTitle')}>
          {error}
        </Notice>
      )}
      {!snap && !error && (
        <div className="row driver-loading">
          <Spinner label={t('driver.checking')} />
          <span className="small muted">{t('driver.checking')}</span>
        </div>
      )}
      {snap && (
        <div className="stack">
          {snap.fake && <p className="small muted">{t('driver.fake')}</p>}
          {snap.loadError && (
            <Notice tone="danger" title={t('driver.broken.title')}>
              <div className="stack">
                <span>{snap.loadError}</span>
                <div className="btn-row">
                  <AsyncButton
                    onRun={async () => {
                      const s = await run(t('driver.broken.reset'), () => invoke('driver:resetBroken'))
                      if (s) setSnap(s)
                    }}
                  >
                    {t('driver.broken.reset')}
                  </AsyncButton>
                </div>
              </div>
            </Notice>
          )}
          {snap.detectError && (
            <Notice tone="danger" title={t('driver.detectFailed')}>
              {snap.detectError}
            </Notice>
          )}
          <BasicView snap={snap} />
          <Level min="advanced">
            <AdvancedView
              snap={snap}
              onTrack={(track) => {
                void run(t('driver.adv.trackRun'), () => invoke('driver:setTrack', track)).then((s) => s && setSnap(s))
              }}
            />
          </Level>
          {snap.lastCheckAt && (
            <p className="small muted">
              {t('driver.checkedAt', { time: when(snap.lastCheckAt) })}
              {snap.nextCheckAt && ` ${t('driver.nextAt', { time: when(snap.nextCheckAt) })}`}
            </p>
          )}
          <Level min="debug">
            <DebugView snap={snap} />
          </Level>
        </div>
      )}
    </Card>
  )
}

/** Dashboard: one tile, only while a newer driver exists for the main card. */
/** planc step 2: a row on Home, only while a newer graphics driver exists; opens the Doctor, where the driver card is. */
export function DriverRow(): ReactNode {
  const { go } = useApp()
  const t = useT()
  const { snap } = useDriver()
  if (!snap || snap.primary === null) return null
  const s = snap.statuses[snap.primary] as GpuDriverStatus
  if (s.state !== 'update' || !s.latest) return null
  return (
    <SettingRow icon={MonitorCog} tint="display" title={t('driver.tile.label')} desc={`${t('driver.tile.value', { latest: s.latest.version })} · ${t('driver.tile.hint', { version: installed(s) })}`}>
      <Button aria-label={t('driver.tile.aria', { version: installed(s), latest: s.latest.version })} onClick={() => go('doctor')}>
        {t('layout.dash.game.open')}
      </Button>
    </SettingRow>
  )
}
