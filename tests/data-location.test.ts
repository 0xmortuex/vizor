import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { defaultDataDir } from '../src/main/data-location'
import { APP_ID, APP_MODEL_ID, APP_NAME, HELPER_TASK_NAME, LEGACY_APP_ID } from '../src/shared/app'

describe('Vizor identity and existing profiles', () => {
  const appData = path.resolve('profile-fixture')
  const current = path.join(appData, APP_ID)
  const legacy = path.join(appData, LEGACY_APP_ID)

  it('uses Vizor for all new application identities', () => {
    expect([APP_NAME, APP_ID, APP_MODEL_ID, HELPER_TASK_NAME]).toEqual(['Vizor', 'vizor', 'com.fadiraad.vizor', 'Vizor Helper'])
  })

  it('uses the new folder for a new install', () => {
    expect(defaultDataDir(appData, () => false)).toBe(current)
  })

  it('retains an existing legacy profile without moving or copying its files', () => {
    expect(defaultDataDir(appData, (file) => file === path.join(legacy, 'data.json'))).toBe(legacy)
  })

  it('prefers an existing Vizor profile when both exist', () => {
    expect(defaultDataDir(appData, () => true)).toBe(current)
  })

  it('does not let an empty new directory hide an existing profile', () => {
    expect(defaultDataDir(appData, (file) => file === current || file === path.join(legacy, 'data.json'))).toBe(legacy)
  })
})
