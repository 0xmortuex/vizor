/**
 * mousecheck: Doctor › Mouse & controller. "Test my mouse" records the mouse's report times for 5 seconds
 * (`pointerrawupdate` + `getCoalescedEvents()`, in this window only), works out the rate and steadiness
 * (src/shared/mousecheck.ts) and main keeps the result, which the Doctor shows as a check.
 * Controllers: the connected XInput slots, read by main; their rate cannot be measured through XInput.
 * "Test controller" polls one slot through main for 3 steps of PAD_STEP_MS (hands off, circles, triggers);
 * padTest (src/shared/mousecheck.ts) turns the readings into the result main keeps.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Gamepad2, Mouse, RefreshCw } from 'lucide-react'
import {
  isSteady,
  MOUSE_TEST_MS,
  MOUSE_WARN_HZ,
  mouseRate,
  PAD_STEP_MS,
  padTest,
  stickDrifts,
  stickReachesEdges,
  suggestedDeadzone,
  triggerFull,
  type MouseCheckState,
  type PadStick
} from '../../../../shared/mousecheck'
import type { PadRaw } from '../../../../shared/qp-pad'
import { errorMessage, invoke } from '../../api'
import { useApp } from '../../state'
import { useI18n } from '../../i18n'
import { AsyncButton, Button, Card, Notice } from '../../components/ui'
import { Rows, SettingRow, StatusChip } from '../../components/ds'

/** The report times of every mouse movement during MOUSE_TEST_MS; null when the view closed first. */
function recordMouse(signal: AbortSignal): Promise<number[] | null> {
  return new Promise((resolve) => {
    const stamps: number[] = []
    const onRaw = (ev: Event): void => {
      const e = ev as PointerEvent
      if (e.pointerType !== 'mouse') return
      const all = e.getCoalescedEvents()
      if (all.length === 0) stamps.push(e.timeStamp)
      else for (const c of all) stamps.push(c.timeStamp)
    }
    const finish = (result: number[] | null): void => {
      clearTimeout(timer)
      window.removeEventListener('pointerrawupdate', onRaw)
      signal.removeEventListener('abort', onAbort)
      resolve(result)
    }
    const onAbort = (): void => finish(null)
    window.addEventListener('pointerrawupdate', onRaw)
    signal.addEventListener('abort', onAbort)
    const timer = setTimeout(() => finish(stamps), MOUSE_TEST_MS)
  })
}

const PAD_POLL_MS = 16
const PAD_STEPS = [
  { title: 'mousecheck.ui.padRestTitle', desc: 'mousecheck.ui.padRestDesc' },
  { title: 'mousecheck.ui.padCirclesTitle', desc: 'mousecheck.ui.padCirclesDesc' },
  { title: 'mousecheck.ui.padSqueezeTitle', desc: 'mousecheck.ui.padSqueezeDesc' }
] as const

/** One step's readings of a controller slot over PAD_STEP_MS; null when cancelled. Raises `unplugged` when the slot empties. */
async function readPadStep(slot: number, signal: AbortSignal, onSeconds: (s: number) => void, unplugged: string): Promise<PadRaw[] | null> {
  const out: PadRaw[] = []
  const start = performance.now()
  for (let left = PAD_STEP_MS; left > 0; left = PAD_STEP_MS - (performance.now() - start)) {
    if (signal.aborted) return null
    onSeconds(Math.ceil(left / 1000))
    const p = await invoke('mousecheck:padRead', slot)
    if (p === null) throw new Error(unplugged)
    out.push(p)
    await new Promise((r) => setTimeout(r, PAD_POLL_MS))
  }
  return signal.aborted ? null : out
}

/** onSaved: runs after a test is kept, so the Doctor can scan again and show the new mouse row at once. */
export function MouseCheckView({ onSaved }: { onSaved?: () => void }): ReactNode {
  const { run } = useApp()
  const { t, fmt } = useI18n()
  const [state, setState] = useState<MouseCheckState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [testing, setTesting] = useState(false)
  const [pads, setPads] = useState<number[] | null>(null)
  const [padError, setPadError] = useState<string | null>(null)
  const [padRun, setPadRun] = useState<{ slot: number; step: number; seconds: number } | null>(null)

  const readPads = useCallback(async () => {
    try {
      setPads(await invoke('mousecheck:pads'))
      setPadError(null)
    } catch (e) {
      setPadError(errorMessage(e))
    }
  }, [])

  // a test still running when the view closes stops at once (listener and timer removed)
  const recording = useRef<AbortController | null>(null)
  const padRec = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      recording.current?.abort()
      padRec.current?.abort()
    },
    []
  )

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
      const ac = new AbortController()
      recording.current = ac
      let stamps: number[] | null
      try {
        stamps = await recordMouse(ac.signal)
      } finally {
        setTesting(false)
      }
      if (stamps === null) return // the view closed during the test: nothing measured, nothing to save
      const rate = mouseRate(stamps)
      if (rate === null) throw new Error(t('mousecheck.ui.tooLittle'))
      setState(await invoke('mousecheck:save', rate))
      onSaved?.()
    })

  const testPad = (slot: number): Promise<unknown> =>
    run(t('mousecheck.ui.padTest'), async () => {
      const ac = new AbortController()
      padRec.current = ac
      const steps: PadRaw[][] = []
      try {
        for (let step = 0; step < PAD_STEPS.length; step++) {
          const got = await readPadStep(slot, ac.signal, (seconds) => setPadRun({ slot, step, seconds }), t('mousecheck.ui.padUnplugged'))
          if (got === null) return // cancelled, or the view closed: nothing saved
          steps.push(got)
        }
      } finally {
        padRec.current = null
        setPadRun(null)
      }
      const [rest, circles, squeeze] = steps as [PadRaw[], PadRaw[], PadRaw[]]
      setState(await invoke('mousecheck:savePad', padTest(rest, circles, squeeze)))
      onSaved?.()
    })

  const stickChips = (s: PadStick): ReactNode => (
    <div className="stack tight">
      <span>
        <StatusChip tone={stickDrifts(s) ? 'warn' : 'ok'}>
          {stickDrifts(s) ? t('mousecheck.ui.stickDrift', { pct: s.driftPct, deadzone: suggestedDeadzone(s.driftPct) }) : t('mousecheck.ui.stickFine', { pct: s.driftPct })}
        </StatusChip>
      </span>
      <span>
        <StatusChip tone={stickReachesEdges(s) ? 'ok' : 'warn'}>{stickReachesEdges(s) ? t('mousecheck.ui.stickEdges') : t('mousecheck.ui.stickShort', { pct: s.reachPct })}</StatusChip>
      </span>
    </div>
  )
  const triggerChip = (v: number): ReactNode => <StatusChip tone={triggerFull(v) ? 'ok' : 'warn'}>{triggerFull(v) ? t('mousecheck.ui.triggerFull') : t('mousecheck.ui.triggerShort', { pct: v })}</StatusChip>

  const pad = state?.pad ?? null
  const padProblem = pad !== null && ([pad.left, pad.right].some((s) => stickDrifts(s) || !stickReachesEdges(s)) || ![pad.lt, pad.rt].every(triggerFull))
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
            {pads.map((slot) => {
              const live = padRun?.slot === slot ? padRun : null
              const step = live ? PAD_STEPS[live.step] : undefined
              return (
                <SettingRow
                  key={slot}
                  title={live ? t('mousecheck.ui.padStep', { slot: slot + 1, step: live.step + 1 }) : t('mousecheck.ui.padSlot', { slot: slot + 1 })}
                  extra={
                    live &&
                    step && (
                      <div className="stack tight" role="status">
                        <strong>{t(step.title)}</strong>
                        <span className="small">{t(step.desc, { seconds: live.seconds })}</span>
                      </div>
                    )
                  }
                >
                  {live ? (
                    <Button onClick={() => padRec.current?.abort()}>{t('mousecheck.ui.padCancel')}</Button>
                  ) : (
                    <>
                      <StatusChip tone="ok">{t('mousecheck.ui.connected')}</StatusChip>
                      <AsyncButton icon={Gamepad2} disabled={padRun !== null} onRun={() => testPad(slot)}>
                        {t('mousecheck.ui.padTest')}
                      </AsyncButton>
                    </>
                  )}
                </SettingRow>
              )
            })}
          </Rows>
        )}
        {pad && (
          <Rows>
            <SettingRow title={t('mousecheck.ui.padResult', { at: fmt.date(new Date(pad.at), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) })}>
              <StatusChip tone={padProblem ? 'warn' : 'ok'}>{padProblem ? t('mousecheck.ui.padSomeProblems') : t('mousecheck.ui.padAllFine')}</StatusChip>
            </SettingRow>
            <SettingRow title={t('mousecheck.ui.leftStick')} tone={stickDrifts(pad.left) || !stickReachesEdges(pad.left) ? 'warn' : undefined}>
              {stickChips(pad.left)}
            </SettingRow>
            <SettingRow title={t('mousecheck.ui.rightStick')} tone={stickDrifts(pad.right) || !stickReachesEdges(pad.right) ? 'warn' : undefined}>
              {stickChips(pad.right)}
            </SettingRow>
            <SettingRow title={t('mousecheck.ui.lt')} tone={triggerFull(pad.lt) ? undefined : 'warn'}>
              {triggerChip(pad.lt)}
            </SettingRow>
            <SettingRow title={t('mousecheck.ui.rt')} tone={triggerFull(pad.rt) ? undefined : 'warn'}>
              {triggerChip(pad.rt)}
            </SettingRow>
          </Rows>
        )}
        <p className="small muted" style={{ margin: 0 }}>{t('mousecheck.ui.padNote')}</p>
      </Card>
    </div>
  )
}
