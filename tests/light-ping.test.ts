import { describe, expect, it } from 'vitest'
import { ipv4ToIpAddr } from '../src/main/network/icmp-win'
import { pingOnce } from '../src/main/network/ping'

describe('in-process ping (light)', () => {
  it('writes an IPv4 address in the byte order Windows wants', () => {
    expect(ipv4ToIpAddr('127.0.0.1')).toBe(0x0100007f)
    expect(ipv4ToIpAddr('1.2.3.4')).toBe(0x04030201)
    expect(ipv4ToIpAddr('255.255.255.255')).toBe(0xffffffff)
    expect(() => ipv4ToIpAddr('1.2.3')).toThrow()
    expect(() => ipv4ToIpAddr('1.2.3.256')).toThrow()
  })

  it.runIf(process.platform === 'win32')('pings the loopback address without ping.exe', async () => {
    const ms = await pingOnce('127.0.0.1', 1000)
    expect(ms).not.toBeNull()
    expect(ms as number).toBeGreaterThanOrEqual(1)
    expect(ms as number).toBeLessThan(1000)
  })

  it.runIf(process.platform === 'win32')('a name that does not exist is a lost sample, as with ping.exe', async () => {
    expect(await pingOnce('no-such-host.invalid', 500)).toBeNull()
  })
})
