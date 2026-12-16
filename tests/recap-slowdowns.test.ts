/**
 * "What slowed you down" in the game recap: moments come only from what Vizor recorded (lag detective
 * incidents, the throttle view's worst stretch, the ping monitor's longest spike stretch, a Black Box tab
 * reading), ranked by impact, with "cause not recorded" and what to turn on when nothing named a cause.
 * The fixtures are made by the real detectors (tests/recap-slowdown-fixtures.ts).
 */
import { describe, expect, it } from 'vitest'
import { i18nFor } from '../src/shared/i18n'
import { addRecap, buildRecap, createDefaultRecapFile, recapFileSchema, recapSchema } from '../src/shared/recap'
import {
  MAX_MOMENTS,
  buildSlowdowns,
  causeText,
  incidentSeverity,
  momentHints,
  momentSentence,
  recapSlowdownsSchema,
  slowdownSummary,
  type SlowdownInputs
} from '../src/shared/recap-slowdowns'
import { mergeSamples, type BnSample } from '../src/shared/bottleneck'
import { worstStretch } from '../src/main/recap/ping-tracker'
import { RecapService } from '../src/main/recap/service'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { cpuHogIncident, networkIncident, pingFromMonitor, session, summary, thermalSummary, unexplainedHitch, GAME_START } from './recap-slowdown-fixtures'

const en = i18nFor('en')
const tr = i18nFor('tr')
const ON: SlowdownInputs = { lagDetective: true, blackBox: true }

function must<T>(v: T | undefined): T {
  if (v === undefined) throw new Error('expected a value')
  return v
}

describe('CPU hog', () => {
  const rec = session({ incidents: [cpuHogIncident()] })
  const s = buildSlowdowns(rec, null, ON)

  it('names the program the lag detective ranked first, with its CPU share', () => {
    expect(s.status).toBe('some')
    expect(s.moments).toHaveLength(1)
    const m = s.moments[0]
    expect(m).toMatchObject({ kind: 'fps-drop', value: 60, normal: 140, seconds: 8, source: 'lag', incidentId: 'inc-cpu' })
    // The share is the detector's own reading over its window (it averages the seconds around the drop).
    const share = rec.incidents?.[0]?.suspects.find((x) => x.name === 'chrome')?.share
    expect(share).toBeGreaterThan(25)
    expect(m?.cause).toMatchObject({ type: 'program', name: 'chrome', what: 'cpu', pct: share })
    expect(recapSlowdownsSchema.safeParse(s).success).toBe(true)
  })

  it('says it in plain words: when, from what to what, how long, and who', () => {
    const line = momentSentence(en, must(s.moments[0]))
    expect(line).toMatch(/^At \d{1,2}:\d{2}( [AP]M)? FPS fell from 140 to 60 for 8 s: chrome\.exe (used|was using) \d+% of the CPU/)
    expect(slowdownSummary(en, s)).toContain('1 moment slowed you down.')
  })

  it('a "probable" cause is worded as something that happened at the same time', () => {
    const m = must(s.moments[0])
    if (m.cause.type !== 'program') throw new Error('expected a program')
    expect(causeText(en, { ...m.cause, sure: 'probable', pct: 40 })).toBe('chrome.exe was using 40% of the CPU at the same time')
    expect(causeText(en, { ...m.cause, sure: 'dominant', pct: 40 })).toBe('chrome.exe used 40% of the CPU')
  })

  it('reads in Turkish with the same numbers', () => {
    const line = momentSentence(tr, must(s.moments[0]))
    expect(line).toContain('Saat ')
    expect(line).toContain('140')
    expect(line).toContain('60')
    expect(line).toContain('chrome.exe')
    expect(line).toMatch(/%\d+/)
    expect(line).toMatch(/kullan/)
  })
})

describe('network spike', () => {
  it('a lag detective ping incident keeps its network cause', () => {
    const s = buildSlowdowns(session({ incidents: [networkIncident()] }), null, ON)
    const m = must(s.moments[0])
    expect(m).toMatchObject({ kind: 'ping', value: 180, normal: 25, seconds: 20 })
    expect(m.cause).toMatchObject({ type: 'kind', kind: 'network' })
    expect(momentSentence(en, m)).toMatch(/ping jumped from 25 to 180 ms for 20 s: .*network connection/)
  })

  it('a spike only the ping monitor saw: cause not recorded, and what to turn on', () => {
    const ping = pingFromMonitor(20)
    expect(ping.worst).toMatchObject({ seconds: 20, peakMs: 180 })
    expect(ping.worst?.at).toBe(new Date(GAME_START + 1000 + 720_000).toISOString())
    const s = buildSlowdowns(session(), ping, ON)
    const m = must(s.moments[0])
    expect(m).toMatchObject({ kind: 'ping', source: 'ping-monitor', value: 180, normal: 25, seconds: 20, incidentId: null })
    expect(m.cause).toEqual({ type: 'none', hints: ['lag-missed'] })
    expect(momentSentence(en, m)).toMatch(/ping jumped from 25 to 180 ms for 20 s: cause not recorded\.$/)
    expect(momentHints(en, m)[0]).toMatch(/lag detective did not record/)
    const off = buildSlowdowns(session(), ping, { lagDetective: false, blackBox: true })
    expect(off.moments[0]?.cause).toEqual({ type: 'none', hints: ['lag-off'] })
    expect(off.hints).toContain('lag-off')
  })

  it('the monitor stretch is not added when the lag detective already recorded a ping incident', () => {
    const s = buildSlowdowns(session({ incidents: [networkIncident()] }), pingFromMonitor(20), ON)
    expect(s.moments.filter((m) => m.kind === 'ping')).toHaveLength(1)
    expect(s.moments[0]?.source).toBe('lag')
  })

  it('a single spike is not a stretch', () => {
    expect(pingFromMonitor(2).worst).toBeNull()
  })
})

describe('thermal throttle', () => {
  it('the throttle view\'s worst stretch, with its wall time and temperature', () => {
    const th = thermalSummary()
    expect(th.worst?.startedAt).toBe(new Date(GAME_START + 60_000 + 240_000).toISOString())
    const s = buildSlowdowns(session({ summary: summary({ throttle: th }) }), null, ON)
    const m = must(s.moments[0])
    expect(m).toMatchObject({ kind: 'throttle', source: 'throttle', seconds: 180 })
    expect(m.cause).toMatchObject({ type: 'throttle', kind: 'thermal', scope: 'gpu', tempC: 83, clockPct: 70 })
    expect(momentSentence(en, m)).toMatch(/^At \d{1,2}:\d{2}( [AP]M)? the graphics card, at 83 °C, was slowing itself down for 3 min\.$/)
  })

  it('without recorded times it says "During the game", never a made-up clock time', () => {
    const th = thermalSummary(false)
    expect(th.worst?.startedAt).toBeUndefined()
    const s = buildSlowdowns(session({ summary: summary({ throttle: th }) }), null, ON)
    expect(s.moments[0]?.at).toBeNull()
    expect(momentSentence(en, must(s.moments[0]))).toMatch(/^During the game the graphics card/)
  })

  it('a merged coach sample keeps the first time', () => {
    const a = { w: 1, at: 1000 } as BnSample
    const b = { w: 1, at: 2000 } as BnSample
    expect(mergeSamples(a, b).at).toBe(1000)
    expect('at' in mergeSamples({ w: 1 } as BnSample, { w: 1 } as BnSample)).toBe(false)
  })
})

describe('smooth session and no data', () => {
  it('frames measured, lag detective on, nothing recorded: one positive line', () => {
    const s = buildSlowdowns(session(), pingFromMonitor(0), ON)
    expect(s.status).toBe('smooth')
    expect(s.moments).toEqual([])
    expect(slowdownSummary(en, s)).toBe('It ran smoothly: Vizor recorded no FPS drops, freezes or ping spikes.')
    expect(slowdownSummary(en, buildSlowdowns(session(), null, ON))).toBe('It ran smoothly: Vizor recorded no FPS drops or freezes.')
  })

  it('nothing recorded is never called smooth: it says what to turn on', () => {
    const s = buildSlowdowns(session({ summary: null }), null, { lagDetective: false, blackBox: false })
    expect(s.status).toBe('no-data')
    expect(s.hints).toEqual(['frames', 'lag-off', 'ping-off', 'blackbox-off'])
    expect(s.recorded).toEqual({ frames: false, lagDetective: false, ping: false, blackBox: false, throttle: false })
    expect(slowdownSummary(en, s)).toMatch(/could not check/)
    // Frames but the lag detective off: still not "smooth".
    expect(buildSlowdowns(session(), null, { lagDetective: false, blackBox: true }).status).toBe('no-data')
    expect(buildSlowdowns(session(), null, { lagDetective: null, blackBox: null }).status).toBe('no-data')
  })
})

describe('ranking and honesty', () => {
  it('ranks by impact and keeps at most three', () => {
    const incidents = [unexplainedHitch(), cpuHogIncident(), networkIncident(), { ...cpuHogIncident(), id: 'inc-cpu-2', seconds: 2 }]
    const s = buildSlowdowns(session({ incidents, summary: summary({ throttle: thermalSummary() }) }), null, ON)
    expect(s.total).toBe(5)
    expect(s.moments).toHaveLength(MAX_MOMENTS)
    const impacts = s.moments.map((m) => m.impact)
    expect([...impacts].sort((a, b) => b - a)).toEqual(impacts)
    // 180 s of throttling at 30% lost clock outranks the 20 s ping spike, which outranks the 8 s drop.
    expect(s.moments.map((m) => m.kind)).toEqual(['throttle', 'ping', 'fps-drop'])
  })

  it('severity comes from the incident\'s own numbers', () => {
    expect(incidentSeverity({ kind: 'fps-drop', value: 60, normal: 140 })).toBeCloseTo(0.571, 2)
    expect(incidentSeverity({ kind: 'frametime', value: 420, normal: 7 })).toBe(1)
    expect(incidentSeverity({ kind: 'ping', value: 100, normal: 25 })).toBe(0.5)
  })

  it('an unexplained freeze says "cause not recorded" and that nothing moved; Black Box off is a hint too', () => {
    const s = buildSlowdowns(session({ incidents: [unexplainedHitch()] }), null, { lagDetective: true, blackBox: false })
    const m = must(s.moments[0])
    expect(m.kind).toBe('hitch')
    expect(m.cause).toEqual({ type: 'none', hints: ['nothing-moved', 'blackbox-off'] })
    expect(momentSentence(en, m)).toMatch(/the game froze for 420 ms: cause not recorded\.$/)
    expect(momentHints(en, m)).toHaveLength(2)
  })

  it('a busy browser tab is used only for a moment that named no program, and only from the Black Box', () => {
    const asked: string[] = []
    const tabCause: SlowdownInputs['tabCause'] = (inc) => {
      asked.push(inc.id)
      return { host: 'youtube.com', cpuPct: 35, text: '', confidence: 0.5, evidence: ['Vex measured youtube.com'] }
    }
    const s = buildSlowdowns(session({ incidents: [unexplainedHitch(), cpuHogIncident()] }), null, { ...ON, tabCause })
    const hitch = must(s.moments.find((m) => m.kind === 'hitch'))
    const drop = must(s.moments.find((m) => m.kind === 'fps-drop'))
    expect(hitch.cause).toEqual({ type: 'tab', host: 'youtube.com', pct: 35, confidence: 0.5 })
    expect(causeText(en, hitch.cause)).toBe('a browser tab (youtube.com) was using about 35% of a CPU core at that time')
    expect(drop.cause.type).toBe('program')
    expect(asked).toEqual(['inc-hitch'])
    const off = buildSlowdowns(session({ incidents: [unexplainedHitch()] }), null, { lagDetective: true, blackBox: false, tabCause })
    expect(off.moments[0]?.cause.type).toBe('none')
  })

  it('every sentence key exists in both languages', () => {
    const incidents = [unexplainedHitch(), cpuHogIncident(), networkIncident()]
    const s = buildSlowdowns(session({ incidents, summary: summary({ throttle: thermalSummary() }) }), pingFromMonitor(20), ON)
    for (const i of [en, tr]) {
      for (const m of s.moments) {
        expect(momentSentence(i, m)).not.toMatch(/recap\.slow/)
        for (const h of momentHints(i, m)) expect(h).not.toMatch(/recap\.slow/)
      }
      expect(slowdownSummary(i, s)).not.toMatch(/recap\.slow/)
    }
  })
})

describe('in the recap', () => {
  it('buildRecap stores the moments, and recap.json accepts them; older recaps without them still load', () => {
    const rec = session({ incidents: [cpuHogIncident()] })
    const r = buildRecap(rec, [rec], null, ON)
    expect(r.slowdowns?.status).toBe('some')
    expect(recapSchema.safeParse(r).success).toBe(true)
    expect(recapFileSchema.safeParse(addRecap(createDefaultRecapFile(), r)).success).toBe(true)
    const old = buildRecap(rec, [rec], null)
    expect('slowdowns' in old).toBe(false)
    expect(recapSchema.safeParse(old).success).toBe(true)
  })

  it('the service asks what was recording when the game ends', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-lagwhy-'))
    try {
      const rec = session({ summary: null })
      const svc = new RecapService({ fixedAt: () => [], filePath: path.join(dir, 'recap.json'), now: () => GAME_START, history: () => [rec], emit: () => {}, notify: () => {}, log: () => {}, slowdowns: () => ({ lagDetective: false, blackBox: true }) })
      const r = svc.sessionFinished(rec, false)
      expect(r.slowdowns).toMatchObject({ status: 'no-data', hints: ['frames', 'lag-off', 'ping-off'] })
      const onDisk = recapFileSchema.parse(JSON.parse(fs.readFileSync(path.join(dir, 'recap.json'), 'utf8')))
      expect(onDisk.games['cs2']?.[0]?.slowdowns?.status).toBe('no-data')
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('worstStretch', () => {
  it('takes the longest run at or over the line; a lost probe ends it', () => {
    const t = [0, 2000, 4000, 6000, 8000, 10000, 12000, 14000].map((x) => x + GAME_START)
    const w = worstStretch([20, 200, 210, null, 200, 220, 230, 20], t, 100)
    expect(w).toEqual({ at: new Date(must(t[4])).toISOString(), seconds: 6, peakMs: 230, samples: 3 })
    expect(worstStretch([20, 200, 20], t.slice(0, 3), 100)).toBeNull()
    expect(worstStretch([200, 200], [], 100)).toBeNull()
    expect(worstStretch([200, 200], t.slice(0, 2), null)).toBeNull()
  })
})
