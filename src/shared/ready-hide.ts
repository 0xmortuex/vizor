/**
 * dashwarn: "Got it" on the Dashboard's readiness card. Hiding keeps a fingerprint of what the card listed
 * (in guide.json, `readyHidden`); the card stays folded to one quiet line until the findings hold something
 * NEW or WORSE than that fingerprint:
 *  - a finding that was not there (a new reason, a new forecast item for a game);
 *  - a finding whose level went up (watch -> fix, almost -> needs attention);
 *  - a finding whose count went up (the Doctor's warnings, a game's items).
 * A finding that went away, went down or kept its count never brings the card back. The Doctor page still
 * lists everything; nothing here hides a check there. Unit tested in tests/ready-hide.test.ts.
 */
import { z } from 'zod'
import type { ForecastLevel } from './forecast'
import type { ReadyInput, ReadyReason } from './friendly'

/** 1 = worth a look (warn / watch / almost), 2 = needs attention (fail / fix). Fine and info are not findings. */
export type FindingRank = 1 | 2

export interface ReadyFinding {
  /** Stable across runs: `ready:<reason id>` or `game:<game id>:<cause>`. */
  key: string
  rank: FindingRank
  count: number
}

/** What guide.json keeps: key -> level (r) and count (n). */
export const readyFingerprintSchema = z
  .record(z.string().min(1).max(140), z.object({ r: z.number().int().min(1).max(2), n: z.number().int().min(0).max(100_000) }).strict())
  .refine((r) => Object.keys(r).length <= 300, 'at most 300 findings')
export type ReadyFingerprint = z.infer<typeof readyFingerprintSchema>

/** One game's forecast as the card has it (null while loading or when it could not be read). */
export interface GameForecastItems {
  gameId: string
  items: readonly { cause: string; level: ForecastLevel }[] | null
}

const FORECAST_RANK: Readonly<Record<ForecastLevel, FindingRank | 0>> = { fix: 2, watch: 1, fine: 0 }

/** How many of a reason the card stands for (the Doctor reasons count their checks). */
function reasonCount(id: string, doctor: ReadyInput['doctor']): number {
  if (!doctor) return 1
  if (id === 'doctor-fail') return Math.max(1, doctor.fail - doctor.audioFail)
  if (id === 'doctor-warn') return Math.max(1, doctor.warn - doctor.audioWarn)
  if (id === 'mic-engine') return Math.max(1, doctor.audioFail)
  return 1
}

/** The card's findings: its reasons (from deriveReadyCheck) and every forecast item that is not "likely fine". */
export function readyFindings(reasons: readonly ReadyReason[], doctor: ReadyInput['doctor'], games: readonly GameForecastItems[]): ReadyFinding[] {
  const out: ReadyFinding[] = reasons.map((r) => ({ key: `ready:${r.id}`, rank: r.severity === 'attention' ? 2 : 1, count: reasonCount(r.id, doctor) }))
  for (const g of games) {
    for (const it of g.items ?? []) {
      const rank = FORECAST_RANK[it.level]
      if (rank !== 0) out.push({ key: `game:${g.gameId}:${it.cause}`, rank, count: 1 })
    }
  }
  return out
}

/** The total the folded line shows ("5 things to watch"). */
export function findingTotal(findings: readonly ReadyFinding[]): number {
  return findings.reduce((n, f) => n + f.count, 0)
}

/** True when the findings hold something the hidden fingerprint did not: new, a higher level or a higher count. */
export function isNewOrWorse(findings: readonly ReadyFinding[], hidden: ReadyFingerprint | undefined): boolean {
  if (!hidden) return findings.length > 0
  return findings.some((f) => {
    const seen = hidden[f.key]
    return seen === undefined || f.rank > seen.r || f.count > seen.n
  })
}

/**
 * The fingerprint to keep after "Got it": what was hidden before, raised to what is shown now. Keeping the
 * old keys means a finding that went away and comes back at the same level does not bring the card back.
 */
export function hideFingerprint(findings: readonly ReadyFinding[], before: ReadyFingerprint | undefined): ReadyFingerprint {
  const next: ReadyFingerprint = { ...(before ?? {}) }
  for (const f of findings) {
    const seen = next[f.key]
    next[f.key] = { r: Math.max(seen?.r ?? 0, f.rank), n: Math.max(seen?.n ?? 0, f.count) }
  }
  // Bounded: when it grows past the schema's limit, the findings shown now are what is kept.
  if (Object.keys(next).length > 300) return hideFingerprint(findings, undefined)
  return next
}
