/**
 * The setup wizard: one question per screen on the first launch, every step skippable, re-openable from
 * Settings. It replaces the old getting-started tour and the Dashboard's three-step "Set up" card.
 * What it remembers lives in guide.json (`wizard`, src/shared/guide.ts). Pure and unit tested
 * (tests/wizard.test.ts).
 */

export const WIZARD_STEPS = ['language', 'look', 'level', 'requirements', 'games', 'saves', 'startup', 'done'] as const
export type WizardStepId = (typeof WIZARD_STEPS)[number]

/** What guide.json remembers: 'banner' = an existing install was offered the wizard by a banner. */
export const WIZARD_MARKS = ['banner', 'done', 'skipped'] as const
export type WizardMark = (typeof WIZARD_MARKS)[number]

/** What each step ended as, for the summary on the last screen. */
export type StepOutcome = 'done' | 'skipped' | 'unseen'

export interface WizardState {
  index: number
  outcomes: Readonly<Record<WizardStepId, StepOutcome>>
}

export function startWizard(): WizardState {
  return { index: 0, outcomes: Object.fromEntries(WIZARD_STEPS.map((s) => [s, 'unseen'])) as Record<WizardStepId, StepOutcome> }
}

export function currentStep(s: WizardState): WizardStepId {
  const id = WIZARD_STEPS[s.index]
  if (id === undefined) throw new Error(`wizard step ${s.index} does not exist`)
  return id
}

export function isLastStep(s: WizardState): boolean {
  return s.index === WIZARD_STEPS.length - 1
}

function mark(s: WizardState, outcome: StepOutcome): WizardState {
  const id = currentStep(s)
  // a step that was done once stays done when the person comes back and skips past it
  const keep = s.outcomes[id] === 'done' && outcome === 'skipped'
  return { ...s, outcomes: { ...s.outcomes, [id]: keep ? 'done' : outcome } }
}

/** Next: the current step counts as done. On the last step nothing moves. */
export function nextStep(s: WizardState): WizardState {
  const m = mark(s, 'done')
  return isLastStep(s) ? m : { ...m, index: s.index + 1 }
}

/** Skip: the current step counts as skipped. */
export function skipStep(s: WizardState): WizardState {
  const m = mark(s, 'skipped')
  return isLastStep(s) ? m : { ...m, index: s.index + 1 }
}

export function backStep(s: WizardState): WizardState {
  return { ...s, index: Math.max(0, s.index - 1) }
}

/** Jump straight to a step (the progress dots), e.g. from the summary's "finish later" links. */
export function goToStep(s: WizardState, id: WizardStepId): WizardState {
  return { ...s, index: WIZARD_STEPS.indexOf(id) }
}

/** What is really there at the end: an extra (admin helper or VB-Cable) is installed, a game was added. */
export interface WizardSummaryFacts {
  extras: boolean
  games: boolean
}

/**
 * The steps shown on the summary (all but 'done') with how they ended; an unseen step counts as skipped,
 * and so do the extras and games steps when Next was pressed without installing or adding anything.
 */
export function wizardSummary(s: WizardState, facts: WizardSummaryFacts): { id: Exclude<WizardStepId, 'done'>; outcome: 'done' | 'skipped' }[] {
  return WIZARD_STEPS.filter((id): id is Exclude<WizardStepId, 'done'> => id !== 'done').map((id) => {
    const empty = (id === 'requirements' && !facts.extras) || (id === 'games' && !facts.games)
    return { id, outcome: s.outcomes[id] === 'done' && !empty ? 'done' : 'skipped' }
  })
}

/** What the guide.json file says about the old help, enough to tell an existing install from a new one. */
export interface WizardFileFacts {
  wizard?: WizardMark | undefined
  tourSeenVersion: number
  setupClosed?: boolean | undefined
  setupSkipped?: readonly string[] | undefined
  overlayEverOn?: boolean | undefined
  boostGuideOpen: boolean
}

export interface WizardOfferInput {
  file: WizardFileFacts
  /** data.json was written by a version before the levels (it has `uiMode`, or neither `uiMode` nor `uiLevel`). */
  settings: { uiMode?: string | undefined; uiLevel?: string | undefined }
  safeMode: boolean
  /** Open it even in safe mode (VIZOR_SHOW_WIZARD=1, for the screenshot scripts). */
  force: boolean
}

/**
 * What to show at start:
 *  - 'wizard': the full wizard (a new install that has not seen it);
 *  - 'banner': a dismissable banner offering it once (an existing install, or one already offered);
 *  - 'none'.
 * An existing install is never forced through the wizard: one that used the old tour or Set up card, or whose
 * data.json comes from before the levels. Safe mode shows nothing unless forced.
 */
export function wizardOffer(i: WizardOfferInput): 'wizard' | 'banner' | 'none' {
  const f = i.file
  if (f.wizard === 'done' || f.wizard === 'skipped') return 'none'
  if (i.safeMode && !i.force) return 'none'
  if (f.wizard === 'banner') return 'banner'
  if (i.force) return 'wizard'
  return isExistingInstall(i) ? 'banner' : 'wizard'
}

export function isExistingInstall(i: Pick<WizardOfferInput, 'file' | 'settings'>): boolean {
  const f = i.file
  const usedOldHelp = f.tourSeenVersion > 0 || f.setupClosed === true || (f.setupSkipped?.length ?? 0) > 0 || f.overlayEverOn === true || !f.boostGuideOpen
  const oldData = i.settings.uiMode !== undefined || i.settings.uiLevel === undefined
  return usedOldHelp || oldData
}
