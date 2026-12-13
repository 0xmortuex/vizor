/**
 * The getting-started help: what the app remembers (guide.json, with its own version). Nothing here
 * touches the system.
 *
 * guide.json holds a few small things:
 *  - whether the "How to use this page" list on Game boost is open (open until the owner closes it);
 *  - whether the setup wizard was finished, skipped or offered by a banner (`wizard`, src/shared/wizard.ts);
 *  - what the old getting-started tour and the old "Set up" card remembered. Both are gone (the wizard
 *    replaced them); their fields are still read, because they tell an existing install from a new one.
 */
import { z } from 'zod'
import { WIZARD_MARKS } from './wizard'
import { readyFingerprintSchema } from './ready-hide' // dashwarn

export const GUIDE_FILE = 'guide.json'
export const GUIDE_FILE_VERSION = 1
/** The version of the old getting-started tour (removed); kept to read and write older files. */
export const CURRENT_TOUR_VERSION = 1

export const guideFileSchema = z
  .object({
    version: z.literal(GUIDE_FILE_VERSION),
    /** The Game boost "How to use this page" list. Open until the owner closes it. */
    boostGuideOpen: z.boolean(),
    /** The newest (old) tour the owner finished or skipped; 0 = never. */
    tourSeenVersion: z.number().int().min(0).max(1_000_000),
    /** "Set up" card on the Dashboard: steps the person skipped. Absent in older files = none. */
    setupSkipped: z.array(z.enum(['helper', 'game', 'overlay'])).max(3).optional(),
    /** The person closed the "Set up" card. */
    setupClosed: z.boolean().optional(),
    /** The overlay was on at least once while the "Set up" card was showing. */
    overlayEverOn: z.boolean().optional(),
    /** The setup wizard: finished, skipped, or offered to an existing install by a banner. Absent: not yet. */
    wizard: z.enum(WIZARD_MARKS).optional(),
    /** dashwarn: the Dashboard readiness card was hidden with these findings (src/shared/ready-hide.ts). Absent: shown. */
    readyHidden: readyFingerprintSchema.optional() // dashwarn
  })
  .strict()
export type GuideFile = z.infer<typeof guideFileSchema>

export function createDefaultGuideFile(): GuideFile {
  return { version: GUIDE_FILE_VERSION, boostGuideOpen: true, tourSeenVersion: 0 }
}

export const guidePatchSchema = z
  .object({
    boostGuideOpen: z.boolean().optional(),
    tourSeenVersion: z.number().int().min(0).max(1_000_000).optional(),
    setupSkipped: z.array(z.enum(['helper', 'game', 'overlay'])).max(3).optional(),
    setupClosed: z.boolean().optional(),
    overlayEverOn: z.boolean().optional(),
    wizard: z.enum(WIZARD_MARKS).optional(),
    readyHidden: readyFingerprintSchema.optional() // dashwarn
  })
  .strict()
export type GuidePatch = z.infer<typeof guidePatchSchema>

export interface GuideState {
  file: GuideFile
  /** Open the setup wizard even in safe mode (VIZOR_SHOW_WIZARD=1, for the screenshot and check scripts). */
  forceWizard: boolean
  /** Why changes are refused (guide.json could not be read), or null. */
  loadError: string | null
}

/** Apply a patch to the file; a tour version can only move forward. */
export function applyGuidePatch(file: GuideFile, patch: GuidePatch): GuideFile {
  const next: GuideFile = { ...file }
  if (patch.boostGuideOpen !== undefined) next.boostGuideOpen = patch.boostGuideOpen
  if (patch.tourSeenVersion !== undefined) next.tourSeenVersion = Math.max(file.tourSeenVersion, patch.tourSeenVersion)
  if (patch.setupSkipped !== undefined) next.setupSkipped = [...new Set(patch.setupSkipped)]
  if (patch.setupClosed !== undefined) next.setupClosed = patch.setupClosed
  if (patch.overlayEverOn !== undefined) next.overlayEverOn = patch.overlayEverOn
  if (patch.wizard !== undefined) next.wizard = patch.wizard
  if (patch.readyHidden !== undefined) next.readyHidden = patch.readyHidden // dashwarn
  return next
}
