/**
 * The setup wizard (src/shared/wizard.ts) and what guide.json remembers of it: the step state, when the
 * wizard or its banner is offered (a new install sees the wizard once, an existing one is never forced
 * through it), persistence across restarts, and older guide.json files still loading.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applyGuidePatch, createDefaultGuideFile, guideFileSchema, guidePatchSchema, type GuideFile } from '../src/shared/guide'
import { backStep, currentStep, goToStep, isLastStep, nextStep, skipStep, startWizard, wizardOffer, wizardSummary, WIZARD_STEPS } from '../src/shared/wizard'
import { allKeys } from '../src/shared/i18n'
import { GuideService } from '../src/main/guide/service'
import { dataFileSpec, inspectDataFile } from '../src/main/doctor/data-files'
import { validateIpcArgs } from '../src/main/ipc-validation'

let dir: string
let file: string
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-wizard-test-'))
  file = path.join(dir, 'guide.json')
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

const svc = (over: { safeMode?: boolean; forceWizard?: boolean } = {}): GuideService => new GuideService({ filePath: file, safeMode: false, forceWizard: false, ...over })

/** Settings of a new install (uiLevel written) and of one from before the levels. */
const NEW = { uiLevel: 'basic' }
const OLD_SIMPLE = { uiMode: 'simple' }
const OLD_OWNER = {}

describe('steps', () => {
  it('has the eight steps in order (saves: game saves right after games)', () => {
    expect([...WIZARD_STEPS]).toEqual(['language', 'look', 'level', 'requirements', 'games', 'saves', 'startup', 'done'])
  })

  it('Next marks a step done, Skip marks it skipped, Back moves without marking', () => {
    let s = startWizard()
    expect(currentStep(s)).toBe('language')
    s = nextStep(s)
    expect(s.outcomes.language).toBe('done')
    expect(currentStep(s)).toBe('look')
    s = skipStep(s)
    expect(s.outcomes.look).toBe('skipped')
    s = backStep(s)
    expect(currentStep(s)).toBe('look')
    expect(s.outcomes.look).toBe('skipped')
    expect(backStep(backStep(backStep(s))).index).toBe(0)
  })

  it('a done step stays done when skipped past later, and can be done after a skip', () => {
    let s = nextStep(startWizard())
    s = skipStep(goToStep(s, 'language'))
    expect(s.outcomes.language).toBe('done')
    s = nextStep(goToStep(skipStep(goToStep(s, 'level')), 'level'))
    expect(s.outcomes.level).toBe('done')
  })

  it('stops at the last step', () => {
    let s = goToStep(startWizard(), 'done')
    expect(isLastStep(s)).toBe(true)
    s = nextStep(s)
    expect(currentStep(s)).toBe('done')
  })

  it('the summary lists every step but the last; one never reached counts as skipped', () => {
    let s = startWizard()
    s = nextStep(s) // language done
    s = skipStep(s) // look skipped
    s = goToStep(s, 'done') // the dots jump to the end
    expect(wizardSummary(s, { extras: false, games: false })).toEqual([
      { id: 'language', outcome: 'done' },
      { id: 'look', outcome: 'skipped' },
      { id: 'level', outcome: 'skipped' },
      { id: 'requirements', outcome: 'skipped' },
      { id: 'games', outcome: 'skipped' },
      { id: 'saves', outcome: 'skipped' },
      { id: 'startup', outcome: 'skipped' }
    ])
  })

  it('extras and games count as done only when something is there', () => {
    let s = startWizard()
    while (!isLastStep(s)) s = nextStep(s)
    const outcome = (extras: boolean, games: boolean): string[] => wizardSummary(s, { extras, games }).flatMap((x) => (x.outcome === 'skipped' ? [x.id] : []))
    expect(outcome(false, false)).toEqual(['requirements', 'games'])
    expect(outcome(true, true)).toEqual([])
  })

  it('every step has a name in both languages', () => {
    for (const lang of ['en', 'tr'] as const) {
      const keys = new Set(allKeys(lang))
      for (const id of WIZARD_STEPS) expect(keys.has(`ui.wizard.step.${id}`)).toBe(true)
    }
  })
})

describe('when it is offered', () => {
  const offer = (file: Partial<GuideFile>, settings: object, opts: { safeMode?: boolean; force?: boolean } = {}): string =>
    wizardOffer({ file: { ...createDefaultGuideFile(), ...file }, settings, safeMode: opts.safeMode ?? false, force: opts.force ?? false })

  it('a new install gets the wizard', () => {
    expect(offer({}, NEW)).toBe('wizard')
  })

  it('once finished or skipped it never comes back by itself', () => {
    expect(offer({ wizard: 'done' }, NEW)).toBe('none')
    expect(offer({ wizard: 'skipped' }, NEW)).toBe('none')
    expect(offer({ wizard: 'done' }, NEW, { force: true })).toBe('none')
  })

  it('an existing install is offered a banner, never the wizard itself', () => {
    expect(offer({ tourSeenVersion: 1 }, NEW)).toBe('banner') // used the old tour
    expect(offer({ setupClosed: true }, NEW)).toBe('banner') // closed the old Set up card
    expect(offer({ setupSkipped: ['helper'] }, NEW)).toBe('banner')
    expect(offer({ boostGuideOpen: false }, NEW)).toBe('banner')
    expect(offer({}, OLD_SIMPLE)).toBe('banner') // data.json from before the levels
    expect(offer({}, OLD_OWNER)).toBe('banner') // the owner's install from before any mode
  })

  it('the banner stays offered once remembered, even after the level is changed', () => {
    expect(offer({ wizard: 'banner' }, NEW)).toBe('banner')
  })

  it('safe mode shows nothing unless forced', () => {
    expect(offer({}, NEW, { safeMode: true })).toBe('none')
    expect(offer({ wizard: 'banner' }, NEW, { safeMode: true })).toBe('none')
    expect(offer({}, NEW, { safeMode: true, force: true })).toBe('wizard')
    expect(offer({ tourSeenVersion: 1 }, OLD_SIMPLE, { safeMode: true, force: true })).toBe('wizard')
  })
})

describe('guide.json', () => {
  it('an older file (tour and Set up card fields, no wizard) is still valid', () => {
    expect(guideFileSchema.safeParse({ version: 1, boostGuideOpen: true, tourSeenVersion: 1 }).success).toBe(true)
    expect(guideFileSchema.safeParse({ version: 1, boostGuideOpen: false, tourSeenVersion: 1, setupSkipped: ['game'], setupClosed: true, overlayEverOn: true }).success).toBe(true)
  })

  it('records the wizard and refuses unknown values and keys', () => {
    const f = applyGuidePatch(createDefaultGuideFile(), { wizard: 'banner' })
    expect(applyGuidePatch(f, { wizard: 'done' }).wizard).toBe('done')
    expect(guidePatchSchema.safeParse({ wizard: 'later' }).success).toBe(false)
    expect(guideFileSchema.safeParse({ ...createDefaultGuideFile(), extra: 1 }).success).toBe(false)
    expect(() => validateIpcArgs('guide:update', [{ wizard: 'nope' }])).toThrow()
    expect(validateIpcArgs('guide:update', [{ wizard: 'skipped' }])).toEqual([{ wizard: 'skipped' }])
  })
})

describe('GuideService', () => {
  it('writes nothing until something changes', () => {
    expect(svc().state()).toMatchObject({ forceWizard: false, loadError: null })
    expect(fs.existsSync(file)).toBe(false)
  })

  it('remembers a finished wizard across restarts', () => {
    svc().update({ wizard: 'done' })
    const again = svc().state()
    expect(again.file.wizard).toBe('done')
    expect(wizardOffer({ file: again.file, settings: NEW, safeMode: false, force: false })).toBe('none')
  })

  it('keeps the fields of an older file when the wizard is recorded', () => {
    fs.writeFileSync(file, JSON.stringify({ version: 1, boostGuideOpen: false, tourSeenVersion: 1, setupClosed: true }))
    svc().update({ wizard: 'banner' })
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ version: 1, boostGuideOpen: false, tourSeenVersion: 1, setupClosed: true, wizard: 'banner' })
  })

  it('a file that cannot be read is reported and never overwritten', () => {
    fs.writeFileSync(file, '{ not json')
    const s = svc()
    expect(s.state().loadError).toMatch(/not valid JSON/)
    expect(() => s.update({ wizard: 'done' })).toThrow(/not valid JSON/)
    expect(fs.readFileSync(file, 'utf8')).toBe('{ not json')
    s.resetBroken()
    expect(s.state().loadError).toBeNull()
    expect(fs.readdirSync(dir).some((n) => n.startsWith('guide.json.broken-'))).toBe(true)
  })

  it('refuses a file written by a newer app', () => {
    fs.writeFileSync(file, JSON.stringify({ version: 99, boostGuideOpen: true, tourSeenVersion: 0 }))
    expect(svc().state().loadError).toMatch(/newer version/)
  })

  it('passes the force flag for the screenshot scripts', () => {
    expect(svc({ safeMode: true, forceWizard: true }).state().forceWizard).toBe(true)
  })
})

describe('Doctor', () => {
  it('knows guide.json and says where the wizard stands', () => {
    const spec = dataFileSpec('guide.json')
    if (!spec) throw new Error('guide.json is not in the Doctor list')
    expect(inspectDataFile(spec, JSON.stringify(createDefaultGuideFile()))).toMatchObject({ state: 'ok', summary: ['setup wizard not seen yet'] })
    expect(inspectDataFile(spec, JSON.stringify({ ...createDefaultGuideFile(), wizard: 'done' }))).toMatchObject({ state: 'ok', summary: ['setup wizard finished'] })
    expect(inspectDataFile(spec, JSON.stringify({ version: 1, boostGuideOpen: 'yes', tourSeenVersion: 0 })).state).toBe('invalid')
  })
})
