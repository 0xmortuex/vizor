import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { deleteFileNoLinks, LinkedFileError, readFileNoLinks } from '../src/main/helper/safe-file'

const dirs: string[] = []
function tmp(): string {
  const d = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-safefile-')))
  dirs.push(d)
  return d
}
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})

describe('readFileNoLinks / deleteFileNoLinks (real files and junctions)', () => {
  it('reads a plain file and deletes exactly it', () => {
    const d = tmp()
    const f = path.join(d, 'helper-session.json')
    fs.writeFileSync(f, '{"a":1}')
    expect(readFileNoLinks(f, 1000, true).toString()).toBe('{"a":1}')
    expect(fs.existsSync(f)).toBe(false)
  })

  it('reads without deleting when not asked to', () => {
    const d = tmp()
    const f = path.join(d, 'list.txt')
    fs.writeFileSync(f, 'roblox.com\n')
    expect(readFileNoLinks(f, 1000).toString()).toBe('roblox.com\n')
    expect(fs.existsSync(f)).toBe(true)
  })

  it('refuses a file reached through a junctioned folder, and leaves the target alone', () => {
    const d = tmp()
    const target = path.join(d, 'elsewhere')
    fs.mkdirSync(target)
    fs.writeFileSync(path.join(target, 'helper-session.json'), 'secret')
    const data = path.join(d, 'data')
    fs.symlinkSync(target, data, 'junction')
    const f = path.join(data, 'helper-session.json')
    expect(() => readFileNoLinks(f, 1000, true)).toThrow(LinkedFileError)
    expect(() => readFileNoLinks(f, 1000, true)).toThrow(/link or junction/)
    expect(() => deleteFileNoLinks(f)).toThrow(LinkedFileError)
    expect(fs.readFileSync(path.join(target, 'helper-session.json'), 'utf8')).toBe('secret')
  })

  it('refuses when a folder higher up is the junction', () => {
    const d = tmp()
    const real = path.join(d, 'real')
    fs.mkdirSync(path.join(real, 'sub'), { recursive: true })
    fs.writeFileSync(path.join(real, 'sub', 'x.txt'), 'x')
    fs.symlinkSync(real, path.join(d, 'j'), 'junction')
    expect(() => deleteFileNoLinks(path.join(d, 'j', 'sub', 'x.txt'))).toThrow(LinkedFileError)
    expect(fs.existsSync(path.join(real, 'sub', 'x.txt'))).toBe(true)
  })

  it('refuses a junction in place of the file itself, and a folder (Windows will not open a folder as a file)', () => {
    const d = tmp()
    const target = path.join(d, 't')
    fs.mkdirSync(target)
    fs.writeFileSync(path.join(target, 'keep.txt'), 'k')
    const f = path.join(d, 'helper-session.json')
    fs.symlinkSync(target, f, 'junction')
    expect(() => readFileNoLinks(f, 1000, true)).toThrow(/Windows error 5/)
    expect(() => deleteFileNoLinks(f)).toThrow(/Windows error 5/)
    expect(() => deleteFileNoLinks(target)).toThrow(/Windows error 5/)
    expect(fs.readFileSync(path.join(target, 'keep.txt'), 'utf8')).toBe('k')
  })

  it('refuses a file with a second name (hard link)', () => {
    const d = tmp()
    const a = path.join(d, 'a.txt')
    fs.writeFileSync(a, 'a')
    fs.linkSync(a, path.join(d, 'b.txt'))
    expect(() => readFileNoLinks(a, 1000)).toThrow(/hard link/)
  })

  it('says ENOENT for a missing file and refuses a file over the size limit', () => {
    const d = tmp()
    expect(() => readFileNoLinks(path.join(d, 'none'), 10)).toThrow(expect.objectContaining({ code: 'ENOENT' }))
    fs.writeFileSync(path.join(d, 'big'), 'x'.repeat(20))
    expect(() => readFileNoLinks(path.join(d, 'big'), 10)).toThrow(/larger than 10 bytes/)
  })
})
