import { useLevel } from '../levels'
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { CircleCheck, CircleX, Info, TriangleAlert, X, type LucideIcon } from 'lucide-react'
import type { PingSample } from '../../../shared/types'
import { pressed } from '../again'
import { useApp } from '../state'
import { useT } from '../i18n'
import type { DetailLevel } from '../../../shared/levels'
import { acceleratorFromEvent, pretty } from '../format'
import { ErrorFix, FixSteps } from './ErrorFix'
import './friendly.css'

/**
 * What a page does, why it is empty, and the one button to start. Used wherever a list can be empty,
 * so an empty page is never just blank.
 */
export function EmptyState({ icon: Icon, title, children, action }: { icon?: LucideIcon; title: string; children: ReactNode; action?: ReactNode }): ReactNode {
  return (
    <div className="empty-state">
      {Icon && <Icon className="empty-icon" size={24} aria-hidden="true" />}
      <h3>{title}</h3>
      <p>{children}</p>
      {action}
    </div>
  )
}

/** `searchId`: the `data-search-id` a search result scrolls to (docs/DESIGN.md "Search"). */
export function Card({ title, icon: Icon, actions, children, className, searchId, min = 'basic' }: { title?: string; icon?: LucideIcon; actions?: ReactNode; children: ReactNode; className?: string; searchId?: string; min?: DetailLevel }): ReactNode {
  const { allows } = useLevel()
  if (!allows(min)) return null
  return (
    <section className={`card ${className ?? ''}`} aria-label={title} data-search-id={searchId}>
      {title && (
        <div className="card-head">
          {Icon && (
            <span className="card-icon" aria-hidden="true">
              <Icon size={17} />
            </span>
          )}
          <h2>{title}</h2>
          {actions && <div className="actions">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  )
}

export function Spinner({ label }: { label?: string }): ReactNode {
  const t = useT()
  return <span className="spinner" role="status" aria-label={label ?? t('common.working')} />
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'danger' | 'ghost' | 'default'
  size?: 'small' | 'normal'
  icon?: LucideIcon
  busy?: boolean
  iconOnly?: boolean
}

export function Button({ variant = 'default', size = 'normal', icon: Icon, busy, iconOnly, children, className, disabled, onClick, ...rest }: BtnProps): ReactNode {
  const cls = ['btn', variant !== 'default' ? variant : '', size === 'small' ? 'small' : '', iconOnly ? 'icon-only' : '', className ?? ''].join(' ')
  return (
    <button type="button" className={cls} disabled={disabled || busy} aria-busy={busy || undefined} onClick={onClick && ((e) => void pressed(async () => onClick(e)))} {...rest}>
      {busy ? <Spinner /> : Icon ? <Icon size={size === 'small' ? 15 : 16} aria-hidden="true" /> : null}
      {children}
    </button>
  )
}

/** A button whose onClick returns a promise; shows a spinner until it settles. */
export function AsyncButton({ onRun, ...rest }: Omit<BtnProps, 'onClick' | 'busy'> & { onRun: () => Promise<unknown> }): ReactNode {
  const [busy, setBusy] = useState(false)
  const mounted = useRef(true)
  // Set again on mount: React StrictMode (dev) runs the cleanup once before the real mount.
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  return (
    <Button
      {...rest}
      busy={busy}
      onClick={() => {
        setBusy(true)
        void pressed(onRun).finally(() => {
          if (mounted.current) setBusy(false)
        })
      }}
    />
  )
}

export function Switch({ checked, onChange, label, disabled, describedBy }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; describedBy?: string }): ReactNode {
  return <button type="button" role="switch" className="switch" aria-checked={checked} aria-label={label} aria-describedby={describedBy} disabled={disabled} onClick={() => void pressed(async () => onChange(!checked))} />
}

export function SwitchRow({ title, desc, checked, onChange, disabled, searchId, min = 'basic' }: { title: string; desc?: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; searchId?: string; min?: DetailLevel }): ReactNode {
  const id = useId()
  const { allows } = useLevel()
  if (!allows(min)) return null
  return (
    <div className="switch-row" data-search-id={searchId}>
      <div className="text">
        <span>{title}</span>
        {desc && (
          <span className="desc" id={id}>
            {desc}
          </span>
        )}
      </div>
      <Switch checked={checked} onChange={onChange} label={title} disabled={disabled} describedBy={desc ? id : undefined} />
    </div>
  )
}

/** A native checkbox with a label and an explanation, for the library's ticked suggestions. */
export function CheckRow({ label, desc, checked, onChange, disabled, mono }: { label: string; desc?: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; mono?: boolean }): ReactNode {
  const id = useId()
  return (
    <div className="check-row">
      <input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <label htmlFor={id}>
        <span className={mono ? 'check-title mono' : 'check-title'}>{label}</span>
        {desc && <span className="check-desc">{desc}</span>}
      </label>
    </div>
  )
}

export function Badge({ tone = 'default', live, children }: { tone?: 'default' | 'ok' | 'warn' | 'danger' | 'accent'; live?: boolean; children: ReactNode }): ReactNode {
  const text = Array.isArray(children) ? children.filter((c) => typeof c === 'string' || typeof c === 'number').join('') : typeof children === 'string' ? children : undefined
  return (
    <span className={`badge ${tone === 'default' ? '' : tone} ${live ? 'live' : ''}`}>
      <span className="dot" aria-hidden="true" />
      <span className="badge-text" title={text}>
        {children}
      </span>
    </span>
  )
}

/** A red notice shows what to do under its text, and a yellow one does when its text is a known error; not when it has a button of its own (components/ErrorFix.tsx). */
/** The texts inside an element, one per line: textContent would glue a title to the error under it ("not readEACCES"). */
function textLines(el: Element): string {
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  const lines: string[] = []
  while (walk.nextNode()) lines.push(walk.currentNode.nodeValue ?? '')
  return lines.join('\n').trim()
}

/** `ownFix`: the notice's button repairs what it reports. By default any button does; false = it only closes the notice. */
export function Notice({ tone = 'info', title, children, ownFix = true }: { tone?: 'info' | 'warn' | 'danger' | 'ok'; title?: string; children?: ReactNode; ownFix?: boolean }): ReactNode {
  const body = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<{ text: string; hasButton: boolean } | null>(null)
  useEffect(() => {
    const el = body.current
    const hasButton = ownFix && !!el?.querySelector('button, a')
    const text = el && (tone === 'danger' || (tone === 'warn' && !hasButton)) ? textLines(el) : ''
    setError((was) => (text === '' ? null : was?.text === text && was.hasButton === hasButton ? was : { text, hasButton }))
  }, [tone, title, children, ownFix])
  const Icon = tone === 'warn' ? TriangleAlert : tone === 'danger' ? CircleX : tone === 'ok' ? CircleCheck : Info
  return (
    <div className={`notice ${tone === 'info' ? '' : tone}`} role={tone === 'danger' ? 'alert' : undefined}>
      <Icon size={18} aria-hidden="true" />
      <div className="notice-body">
        <div ref={body} className="notice-text">
          {title && <strong>{title}</strong>}
          {children && <div className="small">{children}</div>}
        </div>
        {error && <ErrorFix text={error.text} only={error.hasButton ? 'extra' : tone === 'warn' ? 'known' : undefined} />}
      </div>
    </div>
  )
}

export function Field({ label, hint, children, htmlFor, searchId, min = 'basic' }: { label: string; hint?: ReactNode; children: ReactNode; htmlFor?: string; searchId?: string; min?: DetailLevel }): ReactNode {
  const { allows } = useLevel()
  if (!allows(min)) return null
  return (
    <div className="field" data-search-id={searchId}>
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </div>
  )
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }): ReactNode {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Modal({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer: ReactNode }): ReactNode {
  const ref = useRef<HTMLDivElement>(null)
  const titleId = useId()
  // Callers pass an inline arrow for onClose, which is a new function on every render. Keeping the latest
  // one in a ref lets the effect below run once per dialog; with onClose as a dependency the focus was
  // pulled back to the first field whenever anything behind the dialog re-rendered (a status or data
  // event), and what the person was typing landed in the wrong field.
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    ref.current?.querySelector<HTMLElement>('button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled)')?.focus()
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onCloseRef.current()
      if (e.key === 'Tab' && ref.current) {
        const items = [...ref.current.querySelectorAll<HTMLElement>('button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])')]
        const first = items[0]
        const last = items[items.length - 1]
        if (!first || !last) return
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      prev?.focus()
    }
  }, [])
  // Drawn into document.body, not where the caller sits: a dialog opened from inside a card used to be
  // laid out relative to that card (a backdrop-filter on an ancestor makes `position: fixed` follow it), so
  // it was clipped to the card and its buttons ended up off screen.
  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby={titleId} ref={ref}>
        <h2 id={titleId}>{title}</h2>
        {children}
        <div className="btn-row" style={{ justifyContent: 'flex-end', marginTop: 18 }}>
          {footer}
        </div>
      </div>
    </div>,
    document.body
  )
}

export function Toasts(): ReactNode {
  const { toasts, dismissToast } = useApp()
  const t = useT()
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast ${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'}>
          {toast.kind === 'error' ? <CircleX size={18} aria-hidden="true" /> : <CircleCheck size={18} aria-hidden="true" />}
          {toast.plain ? (
            <div className="grow">
              <div className="plain-what">{toast.plain.what}</div>
              {toast.fix && <FixSteps found={toast.fix.found} retry={toast.fix.retry} onUsed={() => dismissToast(toast.id)} />}
              <details>
                <summary>{t('common.details')}</summary>
                <code>{toast.plain.detail}</code>
              </details>
            </div>
          ) : (
            <div className="grow">
              {toast.text}
              {toast.fix && <FixSteps found={toast.fix.found} retry={toast.fix.retry} onUsed={() => dismissToast(toast.id)} />}
            </div>
          )}
          <button type="button" className="btn ghost small icon-only" aria-label={t('common.dismiss')} onClick={() => dismissToast(toast.id)}>
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  )
}

/** Latency line graph. Lost samples are marked with red ticks at the bottom. */
export function LatencyGraph({ samples, label, maxPoints = 60, height = 90 }: { samples: PingSample[]; label: string; maxPoints?: number; height?: number }): ReactNode {
  const gradId = useId().replace(/:/g, '')
  const pts = samples.slice(-maxPoints)
  const w = 300
  const h = height
  const values = pts.map((p) => p.ms).filter((v): v is number => v !== null)
  const max = Math.max(10, ...values) * 1.3
  // Newest sample on the right edge; older ones step left.
  const x = (i: number): number => w - (pts.length - 1 - i) * (w / (maxPoints - 1))
  const y = (v: number): number => h - 6 - (v / max) * (h - 12)
  let d = ''
  pts.forEach((p, i) => {
    if (p.ms === null) return
    d += `${d === '' || pts[i - 1]?.ms === null ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.ms).toFixed(1)} `
  })
  const avg = values.length ? values.reduce((a, b) => a + b, 0) / values.length : null
  return (
    <svg className="graph" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role="img" aria-label={`${label}: ${pts.length} samples${avg !== null ? `, average ${avg.toFixed(0)} ms` : ''}`} style={{ height: h }}>
      <defs>
        <linearGradient id={gradId} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#7c6cff" />
          <stop offset="1" stopColor="#22d3ee" />
        </linearGradient>
      </defs>
      {[0.25, 0.5, 0.75].map((f) => (
        <line key={f} className="grid-line" x1="0" x2={w} y1={h * f} y2={h * f} />
      ))}
      <path className="line" d={d} stroke={`url(#${gradId})`} vectorEffect="non-scaling-stroke" />
      {pts.map((p, i) => (p.ms === null ? <rect key={i} className="loss" x={x(i) - 1.5} y={h - 8} width={3} height={8} /> : null))}
    </svg>
  )
}

export function HotkeyInput({ value, onChange, label, emptyText }: { value: string; onChange: (accel: string) => void; label: string; emptyText?: string }): ReactNode {
  const [recording, setRecording] = useState(false)
  const t = useT()
  const shown = value === '' && emptyText ? emptyText : pretty(value)
  return (
    <button
      type="button"
      className="input mono"
      style={{ textAlign: 'left', cursor: 'pointer' }}
      aria-label={t('common.hotkeyAria', { label, keys: shown })}
      onClick={() => setRecording(true)}
      onBlur={() => setRecording(false)}
      onKeyDown={(e) => {
        if (!recording) return
        if (e.key === 'Escape') {
          setRecording(false)
          return
        }
        e.preventDefault()
        const accel = acceleratorFromEvent(e)
        if (accel) {
          setRecording(false)
          onChange(accel)
        }
      }}
    >
      {recording ? t('common.hotkeyRecording') : shown}
    </button>
  )
}

export function curvePath(fn: (x: number) => number, w: number, h: number, steps = 64): string {
  let d = ''
  for (let i = 0; i <= steps; i++) {
    const xv = i / steps
    const yv = fn(xv)
    d += `${i === 0 ? 'M' : 'L'}${(xv * w).toFixed(1)},${(h - yv * h).toFixed(1)} `
  }
  return d
}
