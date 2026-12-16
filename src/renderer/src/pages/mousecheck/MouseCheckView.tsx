/**
 * mousecheck: Doctor › Mouse & controller. "Test my mouse" records the mouse's report times for 5 seconds
 * (`pointerrawupdate` + `getCoalescedEvents()`, in this window only), works out the rate and steadiness
 * (src/shared/mousecheck.ts) and main keeps the result, which the Doctor shows as a check.
 * Controllers: the connected XInput slots, read by main; their rate cannot be measured through XInput.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Gamepad2, Mouse, RefreshCw } from 'lucide-react'
import { isSteady, MOUSE_TEST_MS, MOUSE_WARN_HZ, mouseRate, type MouseCheckState } from '../../../../shared/mousecheck'
import { errorMessage, invoke } from '../../api'
import { useApp } from '../../state'
import { useI18n } from '../../i18n'
import { AsyncButton, Card, Notice } from '../../components/ui'
import { Rows, SettingRow, StatusChip } from '../../components/ds'

/** The report times of every mouse movement during MOUSE_TEST_MS. */
function recordMouse(): Promise<number[]> {
  return new Promise((resolve) => {
    const stamps: number[] = []
    const onRaw = (ev: Event): void => {
      const e = ev as PointerEvent
      if (e.pointerType !== 'mouse') return
      const all = e.getCoalescedEvents()
      if (all.length === 0) stamps.push(e.timeStamp)
      else for (const c of all) stamps.push(c.timeStamp)
    }
    window.addEventListener('pointerrawupdate', onRaw)
    setTimeout(() => {
      window.removeEventListener('pointerrawupdate', onRaw)
      resolve(stamps)
    }, MOUSE_TEST_MS)
  })
}

export function MouseCheckView(): ReactNode {
  const { run } = useApp()
  const { t, fmt } = useI18n()
  const [state, setState] = useState<MouseCheckState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [testing, setTesting] = useState(false)
  const [pads, setPads] = useState<number[] | null>(null)
  const [padError, setPadError] = useState<string | null>(null)

  const readPads = useCallback(async () => {
    try {
      setPads(await invoke('mousecheck:pads'))
      setPadError(null)
    } catch (e) {
      setPadError(errorMessage(e))
    }
  }, [])

  useEffect(() => {
    let alive = true
    invoke('mousecheck:get').then(
      (s) => alive && setState(s),
      (e: unknown) => alive && setError(errorMessage(e))
    )
    void readPads()
    return () => {
      alive = false
    }
  }, [readPads])

  const test = (): Promise<unknown> =>
    run(t('mousecheck.ui.test'), async () => {
      if (!('onpointerrawupdate' in window)) throw new Error(t('mousecheck.ui.unsupported'))
      setTesting(true)
      let stamps: number[]
      try {
        stamps = await recordMouse()
      } finally {
        setTesting(false)
      }
      const rate = mouseRate(stamps)
      if (rate === null) throw new Error(t('mousecheck.ui.tooLittle'))
      setState(await invoke('mousecheck:save', rate))
    })

  const last = state?.last ?? null
  const low = last !== null && last.hz < MOUSE_WARN_HZ
  const jitter = last ? fmt.number(last.jitterMs, { maximumFractionDigits: 2 }) : ''
  return (
    <div className="lyt-stack">
      <Card title={t('mousecheck.ui.mouseTitle')} icon={Mouse} searchId="mousecheck.mouse">
        {error && <Notice tone="danger">{error}</Notice>}
        {state?.loadError && <Notice tone="warn">{t('mousecheck.doc.loadError', { error: state.loadError })}</Notice>}
        <Rows>
          <SettingRow
            title={last ? t('mousecheck.ui.hz', { hz: fmt.number(last.hz) }) : t('mousecheck.ui.notTested')}
            desc={last ? t('mousecheck.ui.lastTest', { at: fmt.date(new Date(last.at), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) }) : t('mousecheck.ui.hint')}
            tone={low ? 'warn' : undefined}
            extra={
              last && (
                <div className="stack tight">
                  <span>
                    <StatusChip tone={isSteady(last) ? 'ok' : 'warn'}>{isSteady(last) ? t('mousecheck.ui.steady', { jitter }) : t('mousecheck.ui.uneven', { jitter })}</StatusChip>
                  </span>
                  {low && <span className="small">{t('mousecheck.ui.lowNote')}</span>}
                </div>
              )
            }
          >
            <AsyncButton variant="primary" icon={Mouse} onRun={test}>
              {t('mousecheck.ui.test')}
            </AsyncButton>
          </SettingRow>
        </Rows>
        {testing && (
          <p className="small" role="status" style={{ margin: 0 }}>
            {t('mousecheck.ui.moving')}
          </p>
        )}
        {last && !testing && <p className="small muted" style={{ margin: 0 }}>{t('mousecheck.ui.hint')}</p>}
      </Card>
      <Card
        title={t('mousecheck.ui.padsTitle')}
        icon={Gamepad2}
        actions={
          <AsyncButton size="small" variant="ghost" icon={RefreshCw} onRun={readPads}>
            {t('mousecheck.ui.padsRefresh')}
          </AsyncButton>
        }
      >
        {padError && <Notice tone="danger">{t('mousecheck.ui.padsError', { error: padError })}</Notice>}
        {pads !== null && pads.length === 0 && <p className="muted" style={{ margin: 0 }}>{t('mousecheck.ui.noPads')}</p>}
        {pads !== null && pads.length > 0 && (
          <Rows>
            {pads.map((slot) => (
              <SettingRow key={slot} title={t('mousecheck.ui.padSlot', { slot: slot + 1 })}>
                <StatusChip tone="ok">{t('mousecheck.ui.connected')}</StatusChip>
              </SettingRow>
            ))}
          </Rows>
        )}
        <p className="small muted" style={{ margin: 0 }}>{t('mousecheck.ui.padNote')}</p>
      </Card>
    </div>
  )
}
