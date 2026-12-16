import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// The elevated helper trusts a pipe server whose exe is Vizor.exe; these fuses stop that exe from running other code.
describe('packaging: Electron fuses', () => {
  it('electron-builder.yml turns off RunAsNode, NODE_OPTIONS and --inspect', () => {
    const yml = fs.readFileSync(path.join(__dirname, '..', 'electron-builder.yml'), 'utf8')
    const block = /^electronFuses:\r?\n((?:[ \t]+.*\r?\n?)*)/m.exec(yml)?.[1] ?? ''
    const fuses = Object.fromEntries([...block.matchAll(/^\s+(\w+):\s*(\S+)/gm)].map((m) => [m[1], m[2]]))
    expect(fuses).toMatchObject({ runAsNode: 'false', enableNodeOptionsEnvironmentVariable: 'false', enableNodeCliInspectArguments: 'false' })
  })
})
