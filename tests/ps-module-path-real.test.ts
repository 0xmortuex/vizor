import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { readAuthenticodeSignature } from '../src/main/overlay/signature-read'

it.skipIf(process.platform !== 'win32')('reads a signature although Vizor inherited the module path of PowerShell 7', async () => {
  const saved = process.env['PSModulePath']
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-ps7-modules-'))
  try {
    // A stand-in for PowerShell 7's own module, which Windows PowerShell finds first and cannot load.
    const name = 'Microsoft.PowerShell.Security'
    fs.mkdirSync(path.join(dir, name))
    fs.writeFileSync(path.join(dir, name, `${name}.psd1`), "@{ ModuleVersion = '7.0.0.0'; PowerShellVersion = '7.0'; CompatiblePSEditions = @('Core'); CmdletsToExport = @('Get-AuthenticodeSignature') }")
    const system32 = path.join(process.env['SystemRoot'] as string, 'System32')
    delete process.env['PSModulePath']
    process.env['PSMODULEPATH'] = `${dir};${path.join(system32, 'WindowsPowerShell', 'v1.0', 'Modules')}`
    const read = () => readAuthenticodeSignature(path.join(system32, 'notepad.exe'))
    await expect(read()).rejects.toThrow('signature check failed')

    await import('../src/main/ps-module-path')
    expect((await read()).status).toBe('Valid')
  } finally {
    delete process.env['PSModulePath']
    if (saved !== undefined) process.env['PSModulePath'] = saved
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
