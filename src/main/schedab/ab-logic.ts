/**
 * schedab A/B test, the pure parts. It is the Boost Quick test's method (src/main/boost2/quick-logic.ts) with two
 * scheduling presets in place of "boost off / on": the same eight parts in ABBA BAAB order (so a session that
 * drifts does not favour one side), the same 15 s settle and 40 s of steady-play blocks per part, the same
 * frame-time 1% low per part, and the same noise rule (pairedEffect: the paired 95% interval must exclude zero
 * AND the difference must be at least 2% and 1 fps). Nothing is re-implemented here: A is the plan's "off" arm,
 * B its "on" arm. What is new is the verdict, which is about smoothness (1% lows) and names the two presets.
 */
import type { QuickArm } from '../../shared/quicktest'
import type { AbArm, AbOutcome, AbProgress } from '../../shared/schedab'
import { MIN_PAIRS, MIN_PART_BLOCKS, QUICK_PLAN, pairedEffect, planPairs, progressOf, type MetricEffect, type PartResult } from '../boost2/quick-logic'
import { mean } from '../boost2/compare'
import type { RejectReason } from '../boost2/tune-logic'
import { fmt, t } from '../i18n'

export const armOf = (q: QuickArm): AbArm => (q === 'off' ? 'a' : 'b')
export const quickArmOf = (a: AbArm): QuickArm => (a === 'a' ? 'off' : 'on')

/** The arm of each part, A first: A B B A  B A A B. */
export const AB_PLAN: readonly AbArm[] = QUICK_PLAN.map(armOf)

export function abProgressOf(part: number, secondsIntoPart: number, switching: boolean, blocks: number): AbProgress {
  const p = progressOf(part, secondsIntoPart, switching, blocks)
  return { ...p, arm: armOf(p.arm) }
}

export interface AbVerdict {
  outcome: Exclude<AbOutcome, 'ended'>
  usablePairs: number
  /** 1% low effect of B minus A (null: too few pairs had frame times). */
  low: MetricEffect | null
  avg: MetricEffect | null
  lowA: number | null
  lowB: number | null
  avgA: number | null
  avgB: number | null
  /** B against A in 1% lows, percent. */
  lowDiffPct: number | null
  rejected: Record<RejectReason, number>
}

const usable = (p: PartResult | undefined): p is PartResult => p !== undefined && p.blocks >= MIN_PART_BLOCKS && p.avgFps !== null

/** The verdict of a test that ran all its parts (in AB_PLAN order). The call is made on 1% lows. */
export function abVerdict(parts: readonly PartResult[]): AbVerdict {
  const avgPairs: { on: number; off: number }[] = []
  const lowPairs: { on: number; off: number }[] = []
  for (const [i, j] of planPairs()) {
    const x = parts[i]
    const y = parts[j]
    if (!usable(x) || !usable(y)) continue
    const b = x.arm === 'on' ? x : y
    const a = x.arm === 'on' ? y : x
    avgPairs.push({ on: b.avgFps as number, off: a.avgFps as number })
    if (a.low1 !== null && b.low1 !== null) lowPairs.push({ on: b.low1, off: a.low1 })
  }
  const rejected: Record<RejectReason, number> = { warmup: 0, idle: 0, stall: 0, capped: 0, gap: 0 }
  for (const p of parts) for (const k of Object.keys(rejected) as RejectReason[]) rejected[k] += p.rejected[k]
  const avg = pairedEffect(avgPairs)
  const low = avg ? pairedEffect(lowPairs) : null
  const lowA = lowPairs.length > 0 ? mean(lowPairs.map((p) => p.off)) : null
  const lowB = lowPairs.length > 0 ? mean(lowPairs.map((p) => p.on)) : null
  const base = {
    usablePairs: avgPairs.length,
    avg,
    low,
    lowA,
    lowB,
    avgA: avgPairs.length > 0 ? mean(avgPairs.map((p) => p.off)) : null,
    avgB: avgPairs.length > 0 ? mean(avgPairs.map((p) => p.on)) : null,
    lowDiffPct: low && low.base !== 0 ? (low.diff / low.base) * 100 : null,
    rejected
  }
  if (!avg || !low) return { outcome: 'not-enough', ...base }
  const outcome = low.call === 'up' ? 'b-smoother' : low.call === 'down' ? 'a-smoother' : 'same'
  return { outcome, ...base }
}

const num = (n: number): string => fmt().number(Math.round(n * 10) / 10 || 0, { maximumFractionDigits: 1, useGrouping: false })

const REJECT_ORDER: readonly RejectReason[] = ['idle', 'stall', 'capped', 'gap']

/** The one plain sentence. `a` and `b` are the presets' names. */
export function abSentence(v: AbVerdict, a: string, b: string): string {
  if (v.outcome === 'not-enough') {
    const parts = REJECT_ORDER.filter((k) => v.rejected[k] > 0).map((k) => t(`tune.reject.${k}`, { n: String(v.rejected[k]) }))
    const why = parts.length > 0 ? t('tune.quick.leftOut', { parts: parts.join(', ') }) : v.usablePairs >= MIN_PAIRS ? t('schedab.ab.v.noFrames') : t('tune.quick.noSteady')
    return t('schedab.ab.v.notEnough', { usable: String(v.usablePairs), pairs: String(planPairs().length), min: String(MIN_PAIRS), why })
  }
  const lows = { lowA: num(v.lowA ?? 0), lowB: num(v.lowB ?? 0) }
  const pct = num(Math.abs(v.lowDiffPct ?? 0))
  if (v.outcome === 'b-smoother') return t('schedab.ab.v.smoother', { win: b, lose: a, pct, ...lows, a, b })
  if (v.outcome === 'a-smoother') return t('schedab.ab.v.smoother', { win: a, lose: b, pct, ...lows, a, b })
  return t('schedab.ab.v.same', { ...lows, a, b })
}
