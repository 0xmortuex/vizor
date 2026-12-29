import { describe, expect, it } from 'vitest'
import {
  deriveReadyCheck,
  explainError,
  GLOSSARY,
  plainErrorOrNull,
  plainMicEngineError,
  type ReadyInput
} from '../src/shared/friendly'
import { i18nFor } from '../src/shared/i18n'

const en = i18nFor('en').t
const { t } = i18nFor('en')

const okInput: ReadyInput = {
  helper: 'connected',
  gameCount: 2,
  overlayFps: 'presentmon',
  hotkeyProblem: null,
  doctor: { fail: 0, warn: 0, audioFail: 0, audioWarn: 0 },
  lastError: null,
  safeMode: false
}

describe('Ready check', () => {
  it('is Ready with no next step when everything is fine', () => {
    const r = deriveReadyCheck(okInput, t)
    expect(r.state).toBe('ready')
    expect(r.next).toBeNull()
    expect(r.reasons).toEqual([])
  })
  it('is Almost when the helper is not set up, and the one button goes to Settings', () => {
    const r = deriveReadyCheck({ ...okInput, helper: 'not-installed' }, t)
    expect(r.state).toBe('almost')
    expect(r.next).toEqual({ label: 'Set up the admin helper', target: { kind: 'page', page: 'settings' } })
  })
  it('is Needs attention for a helper error and for a Doctor failure', () => {
    expect(deriveReadyCheck({ ...okInput, helper: 'error' }, t).state).toBe('attention')
    const r = deriveReadyCheck({ ...okInput, doctor: { fail: 1, warn: 0, audioFail: 0, audioWarn: 0 } }, t)
    expect(r.state).toBe('attention')
    expect(r.next?.target).toEqual({ kind: 'page', page: 'doctor' })
  })
  it('a microphone engine failure points at the microphone page', () => {
    const r = deriveReadyCheck({ ...okInput, doctor: { fail: 1, warn: 0, audioFail: 1, audioWarn: 0 } }, t)
    expect(r.state).toBe('attention')
    expect(r.next?.target).toEqual({ kind: 'page', page: 'microphone' })
    expect(r.reasons.map((x) => x.id)).toEqual(['mic-engine'])
  })
  it('attention outranks almost, and the first reason decides the button', () => {
    const r = deriveReadyCheck({ ...okInput, helper: 'not-installed', doctor: { fail: 2, warn: 1, audioFail: 0, audioWarn: 0 } }, t)
    expect(r.state).toBe('attention')
    expect(r.next?.label).toBe('Open the Doctor')
    expect(r.reasons.map((x) => x.id)).toEqual(['doctor-fail', 'helper-missing', 'doctor-warn'])
  })
  it('FPS being unavailable only matters once the helper is there to blame', () => {
    expect(deriveReadyCheck({ ...okInput, helper: 'not-installed', overlayFps: 'unavailable' }, t).reasons.map((x) => x.id)).toEqual(['helper-missing'])
    expect(deriveReadyCheck({ ...okInput, overlayFps: 'unavailable' }, t).reasons.map((x) => x.id)).toEqual(['fps'])
  })
  it('a hotkey clash and warnings make it Almost', () => {
    expect(deriveReadyCheck({ ...okInput, hotkeyProblem: 'taken' }, t).state).toBe('almost')
    expect(deriveReadyCheck({ ...okInput, doctor: { fail: 0, warn: 2, audioFail: 0, audioWarn: 0 } }, t).state).toBe('almost')
  })
  it('hotkeys being off in safe mode is not a problem', () => {
    expect(deriveReadyCheck({ ...okInput, helper: 'safe-mode', hotkeyProblem: 'Hotkeys are off in safe mode.', safeMode: true }, t).state).toBe('ready')
  })
  it('works while the Doctor has not been read yet', () => {
    expect(deriveReadyCheck({ ...okInput, doctor: null }, t).state).toBe('ready')
  })
})


describe('Plain-language errors', () => {
  it('turns an access error into a what / what to do pair and keeps the raw text', () => {
    const e = explainError('Start bypass', "EPERM: operation not permitted, open 'C:\\x'", en)
    expect(e.what).toContain('Start bypass did not work')
    expect(e.todo).toContain('Close programs') // the same advice as the steps of the "access" fix
    expect(e.detail).toContain('EPERM')
  })
  it('falls back to a generic pair for text it does not know', () => {
    const e = explainError('Restore', 'weird thing 0x80070005', en)
    expect(e.what).toBe('Restore did not work.')
    expect(e.todo).toContain('Doctor')
    expect(e.detail).toBe('weird thing 0x80070005')
  })
  it('handles an empty label', () => {
    expect(explainError('', 'timeout', en).what.startsWith('That did not work')).toBe(true)
  })
  it('explains the microphone and output on different audio systems', () => {
    const raw = 'could not start audio: Error opening Stream: Illegal combination of I/O devices [PaErrorCode -9993]'
    const e = plainErrorOrNull('Start microphone', raw, en)
    expect(e?.what).toContain('Start microphone did not work')
    expect(e?.what).toContain('different Windows audio systems')
    expect(e?.todo).toContain('Send your voice to')
    expect(e?.detail).toBe(raw)
    expect(plainMicEngineError(raw, en)).toContain('different Windows audio systems')
    expect(plainMicEngineError(raw, en)).not.toContain('PaErrorCode')
  })
  it('leaves any other engine error text as it is', () => {
    expect(plainMicEngineError("input_name '[Windows WASAPI] No Such Mic' not found", en)).toBe("input_name '[Windows WASAPI] No Such Mic' not found")
  })
})

describe('Glossary', () => {
  it('has a label and a sentence for every term', () => {
    for (const [id, t] of Object.entries(GLOSSARY)) {
      expect(t.label.length, id).toBeGreaterThan(1)
      expect(t.text.length, id).toBeGreaterThan(20)
      expect(/\p{Extended_Pictographic}/u.test(t.text), `${id} has an emoji`).toBe(false)
    }
  })
})
