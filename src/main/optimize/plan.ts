/**
 * Builds the "Optimize my PC" plan from what the existing features already know. Pure: it reads the
 * inputs it is given and changes nothing. No tuning decision is made here; each rule repeats one the
 * app already has:
 * - power plan: the boost's "High" choice, picked from the installed plans with `choosePlan`;
 * - boost: the Game boost page's "Recommended setup" (basic boost on, the Safe preset);
 * - start-up: the entries Tools › Start-up rates "high" impact (its built-in table), that it can change.
 */
import { PRESETS, tweakDef, type TweakId } from '../../shared/boost2'
import type { DoctorCheck } from '../../shared/doctor'
import type { StartupList } from '../../shared/extras'
import type { OptimizePlan, OptimizePlanItem, OptimizeSkip } from '../../shared/optimize'
import type { BoostConfig, PowerPlanChoice } from '../../shared/schemas'
import type { PowerPlan } from '../../shared/types'
import { choosePlan } from '../power/powercfg'
import { t } from '../i18n'
import { exeOfPath, matchProgram, matchStartup, type NeverTouchEntry } from '../../shared/never-touch' // nevertouch

export interface GameLike {
  id: string
  name: string
  boost: BoostConfig
}

export interface PlanInput {
  id: string
  at: string
  games: readonly GameLike[]
  /** The advanced boost tweaks ticked for a game now. */
  tweaksOf: (gameId: string) => readonly TweakId[]
  /** null: they could not be read (the reason is in `problems`). */
  plans: readonly PowerPlan[] | null
  startup: StartupList | null
  doctor: readonly DoctorCheck[] | null
  helperConnected: boolean
  problems: readonly string[]
  safeMode: boolean
  /** nevertouch: the owner's never-touch list; its start-up entries are never offered. Absent: none. */
  neverTouch?: readonly NeverTouchEntry[]
}

/** What safe mode shows instead of running powercfg: a Balanced PC that has High performance installed. */
export const SAFE_MODE_POWER_PLANS: readonly PowerPlan[] = [
  { guid: '381b4222-f694-41f0-9685-ff5bb260df2e', name: 'Balanced', active: true },
  { guid: '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c', name: 'High performance', active: false }
]

export const SAFE_TWEAKS: readonly TweakId[] = PRESETS.find((p) => p.id === 'safe')?.tweaks ?? []

// ---- the words the journal records (language independent, so "now" can be compared later) ---------

export function powerState(enabled: boolean, powerPlan: PowerPlanChoice): string {
  return `boost=${enabled ? 'on' : 'off'}, powerPlan=${powerPlan}`
}

export function presetState(enabled: boolean, tweaks: readonly TweakId[]): string {
  const list = [...new Set(tweaks)].sort()
  return `boost=${enabled ? 'on' : 'off'}, tweaks=${list.length > 0 ? list.join('+') : 'none'}`
}

export const powerTarget = (gameId: string): string => `optimize powerPlan ${gameId}`
export const presetTarget = (gameId: string): string => `optimize boostPreset ${gameId}`

/** What turning on a game's basic boost also does, in plain words; empty when it only switches the plan. */
function boostAlso(b: BoostConfig, neverTouch: readonly NeverTouchEntry[]): string | null {
  if (b.enabled) return null
  const parts: string[] = []
  // nevertouch: the boost leaves programs on the never-touch list alone, so they are not named here
  const closes = b.closeApps.filter((n) => !matchProgram(neverTouch, n))
  const pauses = b.suspendApps.filter((n) => !matchProgram(neverTouch, n))
  if (closes.length > 0) parts.push(t('optimize.plan.alsoClose', { names: closes.join(', ') }))
  if (pauses.length > 0) parts.push(t('optimize.plan.alsoSuspend', { names: pauses.join(', ') }))
  if (b.raisePriority) parts.push(t('optimize.plan.alsoPriority'))
  return parts.length > 0 ? t('optimize.plan.alsoBoost', { parts: parts.join('; ') }) : null
}

function failing(doctor: readonly DoctorCheck[] | null, id: string): DoctorCheck | null {
  const c = doctor?.find((x) => x.id === id)
  return c && c.status !== 'pass' ? c : null
}

export function buildOptimizePlan(i: PlanInput): OptimizePlan {
  const items: OptimizePlanItem[] = []
  const skipped: OptimizeSkip[] = []
  const problems = [...i.problems]
  const neverTouch = i.neverTouch ?? []

  // ---- start-up apps ----
  if (i.startup) {
    for (const e of i.startup.entries) {
      if (e.impact !== 'high' || !e.enabled || e.isSelf) continue
      // nevertouch: begin
      const hit = matchStartup(neverTouch, e)
      if (hit) {
        const match = hit.by === 'startupId' ? t('nevertouch.match.startupId', { id: e.id }) : t('nevertouch.match.exe', { exe: exeOfPath(e.path) ?? '' })
        skipped.push({ kind: 'startup', subject: e.name, reason: t('nevertouch.skipReason'), match })
        continue
      }
      // nevertouch: end
      if (!e.canChange) {
        skipped.push({ kind: 'startup', subject: e.name, reason: e.readOnlyReason ?? t('optimize.skip.startupReadOnly') })
        continue
      }
      items.push({
        id: `startup:${e.id}`,
        kind: 'startup',
        subject: e.name,
        // shown but not ticked: many players want Steam or Discord to start with Windows (the owner's choice)
        recommended: false,
        needsHelper: false,
        doctor: null,
        note: e.impactNote,
        startup: { id: e.id, name: e.name, path: e.path }, // nevertouch
        target: `startup ${e.id}`,
        before: 'on',
        after: 'off'
      })
    }
  }

  // ---- power plan while playing ----
  const powerCheck = failing(i.doctor, 'power-plan')
  if (i.plans) {
    const high = choosePlan(i.plans, 'high')
    for (const g of i.games) {
      if (g.boost.enabled && g.boost.powerPlan !== 'none') {
        skipped.push({ kind: 'powerPlan', subject: g.name, reason: t('optimize.skip.powerSet') })
        continue
      }
      if (!high.plan) {
        skipped.push({ kind: 'powerPlan', subject: g.name, reason: high.warning ?? t('optimize.skip.noHigh') })
        continue
      }
      const powerPlan = g.boost.powerPlan === 'none' ? 'high' : g.boost.powerPlan
      items.push({
        id: `powerPlan:${g.id}`,
        kind: 'powerPlan',
        subject: g.name,
        recommended: true,
        needsHelper: !i.helperConnected,
        doctor: powerCheck ? powerCheck.detail : null,
        note: boostAlso(g.boost, neverTouch),
        target: powerTarget(g.id),
        before: powerState(g.boost.enabled, g.boost.powerPlan),
        after: powerState(true, powerPlan)
      })
    }
  }

  // ---- the Safe boost preset ----
  const modeCheck = failing(i.doctor, 'game-mode')
  const presetNeedsHelper = SAFE_TWEAKS.some((id) => tweakDef(id).needsHelper)
  for (const g of i.games) {
    const now = i.tweaksOf(g.id)
    if (now.length > 0) {
      skipped.push({ kind: 'boostPreset', subject: g.name, reason: t('optimize.skip.presetSet', { count: now.length }) })
      continue
    }
    items.push({
      id: `boostPreset:${g.id}`,
      kind: 'boostPreset',
      subject: g.name,
      recommended: true,
      needsHelper: presetNeedsHelper && !i.helperConnected,
      doctor: modeCheck ? modeCheck.detail : null,
      note: boostAlso(g.boost, neverTouch),
      target: presetTarget(g.id),
      before: presetState(g.boost.enabled, now),
      after: presetState(true, SAFE_TWEAKS)
    })
  }

  const disk = failing(i.doctor, 'disk-space')
  return {
    id: i.id,
    at: i.at,
    items,
    skipped,
    problems,
    helperConnected: i.helperConnected,
    gameCount: i.games.length,
    diskNote: disk ? disk.detail : null,
    safeMode: i.safeMode
  }
}
