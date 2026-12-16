/**
 * shaderdriver: the driver change decision (baseline / changed / unchanged / unknown) and the note's state:
 * one notification per new driver, held while a game runs, kept over a restart until dismissed or cleaned.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { afterDriverRead, createDefaultShaderDriverFile, driverChange, SHADERDRIVER_FILE, withoutNote } from '../src/shared/shaderdriver'
import { ShaderDriverService } from '../src/main/shaderdriver/service'

describe('driverChange', () => {
  it('saves a baseline on the first read, never counts an unreadable version as a change', () => {
    expect(driverChange(null, '591.44')).toBe('baseline')
    expect(driverChange('590.12', '591.44')).toBe('changed')
    expect(driverChange('591.44', '591.44')).toBe('unchanged')
    expect(driverChange('591.44', null)).toBe('unknown')
    expect(driverChange(null, null)).toBe('unknown')
  })
})

describe('afterDriverRead / withoutNote', () => {
  it('sets the note and its notification only for a new version', () => {
    const base = afterDriverRead(createDefaultShaderDriverFile(), '590.12')
    expect(base).toMatchObject({ lastSeen: '590.12', note: null, notify: false })
    expect(afterDriverRead(base, '590.12')).toBe(base)
    expect(afterDriverRead(base, null)).toBe(base)
    const changed = afterDriverRead(base, '591.44')
    expect(changed).toMatchObject({ lastSeen: '591.44', note: '591.44', notify: true })
    expect(withoutNote(changed)).toMatchObject({ lastSeen: '591.44', note: null, notify: false })
  })
})

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})

function setup(dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-shaderdriver-'))) {
  if (!dirs.includes(dir)) dirs.push(dir)
  const state = { playing: false }
  const told: string[] = []
  const service = new ShaderDriverService({ filePath: path.join(dir, SHADERDRIVER_FILE), playing: () => state.playing, notify: (v) => told.push(v), log: () => undefined })
  return { dir, state, told, service }
}

describe('ShaderDriverService', () => {
  it('the first read is only a baseline: no notification, no note', () => {
    const s = setup()
    s.service.seen('590.12')
    expect(s.told).toEqual([])
    expect(s.service.state()).toEqual({ note: null })
  })

  it('a new version is told once, held while a game runs', () => {
    const s = setup()
    s.service.seen('590.12')
    const again = setup(s.dir)
    again.state.playing = true
    again.service.seen('591.44')
    expect(again.told).toEqual([])
    expect(again.service.state()).toEqual({ note: '591.44' })
    again.service.tick()
    expect(again.told).toEqual([])
    again.state.playing = false
    again.service.tick()
    again.service.tick()
    expect(again.told).toEqual(['591.44'])
  })

  it('the note stays over a restart (not told again) until dismissed; an unreadable version changes nothing', () => {
    const s = setup()
    s.service.seen('590.12')
    s.service.seen('591.44')
    expect(s.told).toEqual(['591.44'])
    const restarted = setup(s.dir)
    restarted.service.seen('591.44')
    restarted.service.seen(null)
    expect(restarted.told).toEqual([])
    expect(restarted.service.state()).toEqual({ note: '591.44' })
    expect(restarted.service.dismiss()).toEqual({ note: null })
    expect(setup(s.dir).service.state()).toEqual({ note: null })
  })

  it('a notification still held at quit is told after the next start', () => {
    const s = setup()
    s.service.seen('590.12')
    s.state.playing = true
    s.service.seen('591.44')
    const restarted = setup(s.dir)
    restarted.service.seen('591.44')
    expect(restarted.told).toEqual(['591.44'])
  })
})
