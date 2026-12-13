import { describe, expect, it } from 'vitest'
import { bypassTone, doctorTone, effectiveLiveBar, meterOn, micTone, showFps } from '../src/shared/livebar'

describe('live bar model', () => {
  it('defaults to full', () => {
    expect(effectiveLiveBar({})).toBe('full')
    expect(effectiveLiveBar({ liveBar: 'hidden' })).toBe('hidden')
  })

  it('doctor tone: never run, fail beats warn, else ok', () => {
    expect(doctorTone(null)).toBeNull()
    expect(doctorTone({ counts: { warn: 2, fail: 1 } })).toBe('danger')
    expect(doctorTone({ counts: { warn: 1, fail: 0 } })).toBe('warn')
    expect(doctorTone({ counts: { warn: 0, fail: 0 } })).toBe('ok')
  })

  it('mic and bypass tones', () => {
    expect(micTone({ running: true, phase: 'ready' })).toBe('ok')
    expect(micTone({ running: false, phase: 'idle' })).toBe('off')
    expect(micTone({ running: false, phase: 'failed' })).toBe('warn')
    expect(bypassTone('error')).toBe('danger')
    expect(bypassTone('external')).toBe('ok')
    expect(bypassTone('starting')).toBe('warn')
    expect(bypassTone('stopped')).toBe('off')
  })

  it('FPS chip only in full, with a game and the overlay on', () => {
    expect(showFps('full', true, true)).toBe(true)
    expect(showFps('full', true, false)).toBe(false)
    expect(showFps('full', false, true)).toBe(false)
    expect(showFps('compact', true, true)).toBe(false)
  })

  it('meter runs only when nothing forbids it', () => {
    const ok = { mode: 'full', micRunning: true, gameRunning: false, pageVisible: true, windowShown: true } as const
    expect(meterOn(ok)).toBe(true)
    expect(meterOn({ ...ok, mode: 'compact' })).toBe(false)
    expect(meterOn({ ...ok, micRunning: false })).toBe(false)
    expect(meterOn({ ...ok, gameRunning: true })).toBe(false)
    expect(meterOn({ ...ok, pageVisible: false })).toBe(false)
    expect(meterOn({ ...ok, windowShown: false })).toBe(false)
  })
})
