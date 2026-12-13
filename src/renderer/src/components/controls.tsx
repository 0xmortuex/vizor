/**
 * Rich controls of option C (docs/vizor-plan-c.md section 6). Each wraps a control that already exists, with
 * the same actions. Re-exported from components/ds.tsx.
 */
import type { CSSProperties, InputHTMLAttributes, ReactNode } from 'react'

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
