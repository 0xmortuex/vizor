import { describe, expect, it } from 'vitest'
import { findInOneDrive, insideFolder, oneDriveCheck, oneDriveRoots } from '../src/main/doctor/onedrive'

describe('oneDriveRoots', () => {
  it('keeps set roots once, case and trailing slash ignored', () => {
    expect(oneDriveRoots({ OneDrive: 'C:\\Users\\a\\OneDrive', OneDriveConsumer: 'c:\\users\\A\\OneDrive\\', OneDriveCommercial: undefined })).toEqual(['C:\\Users\\a\\OneDrive'])
    expect(oneDriveRoots({ OneDrive: '', OneDriveCommercial: 'D:\\OneDrive - Work' })).toEqual(['D:\\OneDrive - Work'])
    expect(oneDriveRoots({})).toEqual([])
  })
})

describe('insideFolder', () => {
  const root = 'C:\\Users\\a\\OneDrive'
  it('matches the root and folders below it, case ignored', () => {
    expect(insideFolder('C:\\Users\\a\\OneDrive', root)).toBe(true)
    expect(insideFolder('c:\\users\\A\\onedrive\\Documents\\My Games\\X', root)).toBe(true)
    expect(insideFolder('C:/Users/a/OneDrive/Saves', root)).toBe(true)
  })
  it('does not match siblings with the same prefix, parents or other drives', () => {
    expect(insideFolder('C:\\Users\\a\\OneDrive - Work\\X', root)).toBe(false)
    expect(insideFolder('C:\\Users\\a\\OneDriveBackup', root)).toBe(false)
    expect(insideFolder('C:\\Users\\a', root)).toBe(false)
    expect(insideFolder('D:\\Users\\a\\OneDrive\\X', root)).toBe(false)
  })
})

describe('findInOneDrive', () => {
  it('counts distinct folders and names games once, in order', () => {
    const f = findInOneDrive(
      ['C:\\Users\\a\\OneDrive'],
      [
        { name: 'A', folders: ['C:\\Users\\a\\OneDrive\\A', 'c:\\users\\a\\onedrive\\a\\', 'D:\\Games\\A'] },
        { name: 'B', folders: ['D:\\Games\\B'] },
        { name: 'C', folders: ['C:\\Users\\a\\OneDrive\\Documents\\C'] }
      ]
    )
    expect(f).toEqual({ folders: 2, games: ['A', 'C'] })
  })
  it('finds nothing without roots', () => {
    expect(findInOneDrive([], [{ name: 'A', folders: ['C:\\Users\\a\\OneDrive\\A'] }])).toEqual({ folders: 0, games: [] })
  })
})

describe('oneDriveCheck', () => {
  it('passes when no folder is inside, whatever OneDrive does', () => {
    const row = oneDriveCheck({ folders: 0, games: [] }, true, true)
    expect(row.status).toBe('pass')
    expect(row.info).toBeUndefined()
    expect(row.todo).toBeNull()
  })
  it('does not claim save folders are fine when the save list is not loaded', () => {
    const row = oneDriveCheck({ folders: 0, games: [] }, true, false)
    expect(row).toMatchObject({ status: 'pass', info: true })
    expect(row.detail).toContain('not checked')
  })
  it('warns while OneDrive runs, with a to-do', () => {
    const row = oneDriveCheck({ folders: 2, games: ['A', 'B'] }, true, true)
    expect(row).toMatchObject({ id: 'onedrive', group: 'system', status: 'warn' })
    expect(row.detail).toContain('A, B')
    expect(row.detail).toContain('2')
    expect(row.todo).not.toBeNull()
  })
  it('is passed information while OneDrive is closed', () => {
    const row = oneDriveCheck({ folders: 1, games: ['A'] }, false, true)
    expect(row).toMatchObject({ status: 'pass', info: true, todo: null })
    expect(row.detail).toContain('A')
  })
  it('names up to 3 games, then how many more', () => {
    const row = oneDriveCheck({ folders: 5, games: ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo'] }, true, true)
    expect(row.detail).toContain('Alpha, Bravo, Charlie and 2 more')
    expect(row.detail).not.toContain('Delta')
    expect(oneDriveCheck({ folders: 3, games: ['A', 'B', 'C'] }, true, true).detail).not.toContain('more')
  })
})
