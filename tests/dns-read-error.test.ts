import { describe, expect, it, vi } from 'vitest'
import { ExecError } from '../src/main/exec'

vi.mock('../src/main/exec', async (orig) => {
  const real = await orig<typeof import('../src/main/exec')>()
  return {
    ...real,
    runPowerShell: vi.fn(async (script: string) => {
      throw new real.ExecError(`powershell.exe -Command ${script} failed: Command failed [exit code 1, stderr: Get-NetAdapter : Invalid class]`, 1, '', 'Get-NetAdapter : Invalid class')
    })
  }
})

const { readDns } = await import('../src/main/network/dns')

describe('readDns failure', () => {
  it('says what failed and why, without the script (it used to fill the error toast)', async () => {
    const err = await readDns().then(
      () => null,
      (e: unknown) => e
    )
    expect(err).toBeInstanceOf(ExecError)
    const msg = (err as ExecError).message
    expect(msg).toMatch(/^Windows did not report the DNS settings: /)
    expect(msg).toContain('exit code 1')
    expect(msg).toContain('Invalid class')
    expect(msg).not.toContain('Get-DnsClientServerAddress')
    expect((err as ExecError).exitCode).toBe(1)
  })
})
