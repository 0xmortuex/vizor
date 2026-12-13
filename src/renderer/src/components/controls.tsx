/**
 * Rich controls of option C (docs/vizor-plan-c.md section 6). Each wraps a control that already exists, with
 * the same actions. Re-exported from components/ds.tsx.
 */
import { useRef, type CSSProperties, type InputHTMLAttributes, type KeyboardEvent, type ReactNode } from 'react'

/** How far along its track a value sits, 0 to 100 (clamped; a track with no width is empty). */
export function sliderFill(value: number, min: number, max: number): number {
  if (!(max > min)) return 0
  return Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100))
}

/**
 * A range input with the filled track: the same props as <input type="range"> (value, min, max, step,
 * onChange, onPointerUp, aria-*), so it replaces one in place. min/max default to 0/100 like the browser's.
 */
export function Slider({ className, style, min = 0, max = 100, value, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'min' | 'max'> & { value: number; min?: number; max?: number }): ReactNode {
  const fill = sliderFill(value, min, max)
  return <input {...rest} type="range" min={min} max={max} value={value} className={`slider${className ? ` ${className}` : ''}`} style={{ ...style, '--fill': `${fill}%` } as CSSProperties} />
}

/**
 * planc step 2: the readiness ring on Home. `passed` of `total` checks of the last Doctor scan, drawn as a
 * ring in the hero's tone; null before the first scan (an empty ring with "-"). `label` names it for screen readers.
 */
export function ReadyRing({ passed, total, label }: { passed: number | null; total: number | null; label: string }): ReactNode {
  const known = passed !== null && total !== null && total > 0
  return (
    <span className="ready-ring" role="img" aria-label={label} style={{ '--p': known ? sliderFill(passed, 0, total) : 0 } as CSSProperties}>
      <b aria-hidden="true">{known ? `${passed}/${total}` : '-'}</b>
    </span>
  )
}

export interface PresetCardOption<T extends string> {
  id: T
  title: string
  desc: string
}

/**
 * planc step 3: a choice of presets as cards, a radio group. One click (or an arrow key) = one `onChange`, the
 * same call the old buttons made. `value` null: none of these matches (a custom mix); the first card takes Tab.
 */
export function PresetCards<T extends string>({ label, options, value, onChange, disabled }: { label: string; options: readonly PresetCardOption<T>[]; value: T | null; onChange: (id: T) => void; disabled?: boolean }): ReactNode {
  const root = useRef<HTMLDivElement>(null)
  const focusIndex = Math.max(0, options.findIndex((o) => o.id === value))
  const onKey = (e: KeyboardEvent, index: number): void => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (step === 0 || disabled) return
    e.preventDefault()
    const next = (index + step + options.length) % options.length
    const option = options[next]
    if (!option) return
    root.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus()
    if (option.id !== value) onChange(option.id)
  }
  return (
    <div className="preset-cards" role="radiogroup" aria-label={label} aria-disabled={disabled || undefined} ref={root}>
      {options.map((o, i) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          className="preset-card"
          aria-checked={o.id === value}
          tabIndex={i === focusIndex ? 0 : -1}
          disabled={disabled}
          onClick={() => onChange(o.id)}
          onKeyDown={(e) => onKey(e, i)}
        >
          <strong>{o.title}</strong>
          <span>{o.desc}</span>
        </button>
      ))}
    </div>
  )
}

/**
 * planc step 3: beside a resolution picker, what a stretched size looks like: a frame in the screen's shape with
 * the chosen size's shape drawn inside it (dashed), filled across. Not interactive; `label` says it in words.
 */
export function StretchPreview({ size, screen, label }: { size: { width: number; height: number }; screen: { width: number; height: number }; label: string }): ReactNode {
  // how wide the chosen size's own shape is, as a share of the screen's width at the same height
  const share = sliderFill(size.width / size.height, 0, screen.width / screen.height)
  return (
    <span className="stretch-preview" role="img" aria-label={label} style={{ aspectRatio: `${screen.width} / ${screen.height}`, '--share': `${share}%` } as CSSProperties}>
      <span className="stretch-preview-src" aria-hidden="true" />
      <b aria-hidden="true">
        {size.width}×{size.height}
      </b>
    </span>
  )
}
