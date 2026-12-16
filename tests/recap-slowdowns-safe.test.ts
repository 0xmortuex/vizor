/**
 * recapsafe: "What slowed you down" can never cost the whole recap, and Basic's open list does not repeat
 * its first moment in the summary line.
 *  - When reading what was recorded (lag detective, Black Box) throws as the game ends, the recap is still
 *    saved without that section; the failure is stored in it (code + reason, worded in both languages),
 *    shown on the card after a restart too, and logged.
 *  - The section's view logic (the renderer has no DOM test environment, so slowdownView is tested here).
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { i18nFor } from '../src/shared/i18n'
import { buildRecap, recapFileSchema, recapSchema, type Recap } from '../src/shared/recap'
import {
  SLOWDOWN_FAILURE_REASON_MAX,
  buildSlowdowns,
  momentSentence,
  slowdownCount,
  slowdownSummary,
  slowdownView,
  slowdownsFailureText,
  type SlowdownInputs
} from '../src/shared/recap-slowdowns'
import { RecapService } from '../src/main/recap/service'
import { cpuHogIncident, networkIncident, session, unexplainedHitch, GAME_START } from './recap-slowdown-fixtures'

const en = i18nFor('en')
const tr = i18nFor('tr')
const ON: SlowdownInputs = { lagDetective: true, blackBox: true }

describe('a failed read of what was recorded', () => {
  let dir = ''
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-recapsafe-'))
  })
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  const service = (slowdowns: () => SlowdownInputs, logs: string[], notes: string[]): RecapService =>
    new RecapService({ fixedAt: () => [],
      filePath: path.join(dir, 'recap.json'),
      now: () => GAME_START,
      history: () => [],
      emit: () => {},
      notify: (title, body) => notes.push(`${title} | ${body}`),
      log: (line) => logs.push(line),
      slowdowns
    })

  it('a throwing slowdowns reader: the recap is saved without the section, the failure is stored and logged', () => {
    const rec = session({ incidents: [cpuHogIncident()] })
    const logs: string[] = []
    const notes: string[] = []
    const svc = service(() => {
      throw new Error('blackbox.json is locked')
    }, logs, notes)

    const r = svc.sessionFinished(rec, true)
    expect(r.slowdowns).toBeUndefined()
    expect(r.slowdownsError).toEqual({ code: 'read-failed', reason: 'blackbox.json is locked' })
    // Every other field is what a recap without the section has.
    expect({ ...r, slowdownsError: undefined }).toEqual({ ...buildRecap(rec, [], null), slowdownsError: undefined })
    expect(recapSchema.safeParse(r).success).toBe(true)
    // The notification still went out, and the failure was logged in plain words.
    expect(notes).toHaveLength(1)
    expect(logs).toHaveLength(1)
    expect(logs[0]).toContain('Counter-Strike 2')
    expect(logs[0]).toContain('blackbox.json is locked')
    expect(svc.snapshot().latest?.sessionId).toBe(rec.id)

    // After a restart: read back from recap.json, the failure is still there to show.
    const onDisk = recapFileSchema.parse(JSON.parse(fs.readFileSync(path.join(dir, 'recap.json'), 'utf8')))
    expect(onDisk.games['cs2']?.[0]?.slowdownsError).toEqual({ code: 'read-failed', reason: 'blackbox.json is locked' })
    const again = service(() => ON, [], [])
    const kept = again.snapshot().latest as Recap
    expect(kept.slowdownsError?.reason).toBe('blackbox.json is locked')
    expect(slowdownsFailureText(en.t, { code: 'read-failed', reason: 'blackbox.json is locked' })).toBe(
      'Vizor could not read what was recorded during this game, so this part of the recap is missing: blackbox.json is locked'
    )
  })

  it('a throwing Black Box tab reading (asked while the moments are built) is caught the same way', () => {
    const rec = session({ incidents: [unexplainedHitch()] })
    const logs: string[] = []
    const svc = service(
      () => ({
        ...ON,
        tabCause: () => {
          throw new Error('events folder unreadable')
        }
      }),
      logs,
      []
    )
    const r = svc.sessionFinished(rec, false)
    expect(r.slowdowns).toBeUndefined()
    expect(r.slowdownsError).toEqual({ code: 'read-failed', reason: 'events folder unreadable' })
    expect(logs).toHaveLength(1)
  })

  it('a non-Error throw and a very long reason are kept in words that fit recap.json', () => {
    const rec = session()
    const svc = service(() => {
      throw 'x'.repeat(SLOWDOWN_FAILURE_REASON_MAX + 50)
    }, [], [])
    const r = svc.sessionFinished(rec, false)
    expect(r.slowdownsError?.reason).toHaveLength(SLOWDOWN_FAILURE_REASON_MAX)
    expect(recapSchema.safeParse(r).success).toBe(true)
  })

  it('no reader at all: no section and no failure (nothing was asked)', () => {
    const svc = new RecapService({ fixedAt: () => [], filePath: path.join(dir, 'recap.json'), now: () => GAME_START, history: () => [], emit: () => {}, notify: () => {}, log: () => {} })
    const r = svc.sessionFinished(session(), false)
    expect('slowdowns' in r).toBe(false)
    expect('slowdownsError' in r).toBe(false)
  })

  it('the failure line exists in both languages', () => {
    for (const i of [en, tr]) {
      const text = slowdownsFailureText(i.t, { code: 'read-failed', reason: 'R' })
      expect(text).not.toMatch(/recap\.slow/)
      expect(text).toContain('R')
      expect(i.t('recap.chip.failed')).not.toMatch(/recap\./)
      expect(i.t('recap.slow.failedLog', { game: 'G', reason: 'R' })).not.toMatch(/recap\./)
    }
  })
})

describe('what the section shows', () => {
  const some = buildSlowdowns(session({ incidents: [cpuHogIncident(), networkIncident(), unexplainedHitch()] }), null, ON)
  const smooth = buildSlowdowns(session(), null, ON)
  const noData = buildSlowdowns(session({ summary: null }), null, { lagDetective: false, blackBox: false })

  it('Basic, closed: the summary names the worst moment, with "See why"', () => {
    const v = slowdownView(some, false, false)
    expect(v).toEqual({ summary: 'full', toggle: true, list: false, footHints: [] })
    const first = some.moments[0]
    if (!first) throw new Error('expected a moment')
    expect(slowdownSummary(en, some)).toContain(momentSentence(en, first))
  })

  it('Basic, opened: the summary only counts the moments, so the first one is not shown twice', () => {
    const v = slowdownView(some, false, true)
    expect(v.summary).toBe('count')
    expect(v.list).toBe(true)
    expect(v.toggle).toBe(true)
    const line = slowdownCount(en.t, some)
    expect(line).toBe('3 moments slowed you down.')
    for (const m of some.moments) expect(line).not.toContain(momentSentence(en, m))
    expect(slowdownCount(en.t, { ...some, total: 1 })).toBe('1 moment slowed you down.')
    expect(slowdownCount(tr.t, some)).not.toMatch(/recap\.slow/)
  })

  it('Basic, opened with nothing listed (smooth or no data): the summary stays as it was', () => {
    expect(slowdownView(smooth, false, true)).toMatchObject({ summary: 'full', toggle: false, list: false })
    expect(slowdownView(noData, false, true)).toMatchObject({ summary: 'full', toggle: true, list: true, footHints: noData.hints })
  })

  it('Advanced: the list replaces the summary when there are moments, as before', () => {
    expect(slowdownView(some, true, false)).toMatchObject({ summary: null, toggle: false, list: true })
    expect(slowdownView(smooth, true, false)).toMatchObject({ summary: 'full', toggle: false })
    expect(slowdownView(noData, true, false)).toMatchObject({ summary: 'full', list: true, footHints: noData.hints })
  })
})
