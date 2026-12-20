/**
 * Power plans. Reading uses `powercfg /list` (no admin, read only).
 * Switching is done by the elevated helper (see helper/handlers.ts).
 */
import type { PowerPlanChoice } from '../../shared/schemas'
import type { PowerPlan } from '../../shared/types'
import { runFile } from '../exec'
import { t } from '../i18n'

export type { PowerPlan }

export const HIGH_PERFORMANCE_GUID = '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c'
/** Template GUID of "Ultimate Performance" (copies get new GUIDs but keep the name). */
export const ULTIMATE_PERFORMANCE_GUID = 'e9a42b02-d5df-448d-aa00-03f14749eb61'

export const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Parse `powercfg /list`. Language independent: it only relies on GUID, (name) and the * marker. */
export function parsePowercfgList(text: string): PowerPlan[] {
  const plans: PowerPlan[] = []
  const re = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\s+\((.+)\)\s*(\*)?\s*$/i
  for (const line of text.split(/\r?\n/)) {
    const m = re.exec(line)
    if (m) plans.push({ guid: (m[1] as string).toLowerCase(), name: m[2] as string, active: m[3] === '*' })
  }
  if (plans.length === 0) throw new Error('powercfg /list returned no power plans')
  return plans
}

const isUltimate = (p: PowerPlan): boolean => p.guid === ULTIMATE_PERFORMANCE_GUID || p.ultimate === true || /^ultimate performance$/i.test(p.name.trim())

/**
 * The plans whose name is Windows' own "Ultimate Performance" text (powrprof.dll string 19), from
 * `reg query ...\\PowerSchemes /s /v FriendlyName`. Copies have their own GUID and a translated name.
 */
export function parseUltimateGuids(text: string): string[] {
  const guids: string[] = []
  let guid: string | null = null
  for (const line of text.split(/\r?\n/)) {
    const key = /^HKEY_LOCAL_MACHINE\\.*\\([0-9a-f-]{36})\s*$/i.exec(line)
    if (key) guid = (key[1] as string).toLowerCase()
    else if (guid !== null && /powrprof\.dll,-19(,|\s*$)/i.test(line)) guids.push(guid)
  }
  return guids
}

export async function listPowerPlans(): Promise<PowerPlan[]> {
  const { stdout } = await runFile('powercfg.exe', ['/list'])
  const plans = parsePowercfgList(stdout)
  if (!plans.some(isUltimate)) {
    const schemes = await runFile('reg.exe', ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Power\\User\\PowerSchemes', '/s', '/v', 'FriendlyName'])
    const ultimate = parseUltimateGuids(schemes.stdout)
    for (const p of plans) if (ultimate.includes(p.guid)) p.ultimate = true
  }
  // Only a plain English name survives powercfg's code page: Windows is asked for any other one.
  const odd = plans.filter((p) => !/^[\x20-\x3e\x40-\x7e]+$/.test(p.name))
  if (odd.length > 0) {
    const { readPlanName } = await import('./plan-name')
    for (const p of odd) p.name = readPlanName(p.guid)
  }
  return plans
}

export interface PlanChoiceResult {
  plan: PowerPlan | null
  warning: string | null
}

/** Pick the plan for a boost choice from the installed plans. */
export function choosePlan(plans: readonly PowerPlan[], choice: PowerPlanChoice): PlanChoiceResult {
  if (choice === 'none') return { plan: null, warning: null }
  const high = plans.find((p) => p.guid === HIGH_PERFORMANCE_GUID) ?? null
  if (choice === 'high') {
    return high ? { plan: high, warning: null } : { plan: null, warning: t('boost.warn.noHigh') }
  }
  const ultimate =
    plans.find((p) => p.guid === ULTIMATE_PERFORMANCE_GUID) ?? plans.find(isUltimate) ?? null
  if (ultimate) return { plan: ultimate, warning: null }
  if (high) return { plan: high, warning: t('boost.warn.noUltimate') }
  return { plan: null, warning: t('boost.warn.noPerformancePlan') }
}
