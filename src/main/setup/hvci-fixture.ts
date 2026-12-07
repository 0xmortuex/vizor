// hvci: begin
/**
 * VIZOR_HVCI_FIXTURE=on|off, honoured in safe mode only (for screenshots and hand tests): the
 * setup checks read Memory integrity as running / not running. Every other reading stays real
 * and read-only; nothing on the PC is changed.
 */
import { SETUP_MARKER } from './checks'
import type { SetupReaders } from './service'

export type HvciFixture = 'on' | 'off'

export function hvciFixtureFrom(safeMode: boolean, value: string | undefined): HvciFixture | null {
  if (!safeMode || value === undefined || value === '') return null
  if (value === 'on' || value === 'off') return value
  throw new Error(`VIZOR_HVCI_FIXTURE must be "on" or "off", not "${value}"`)
}

/** The setup script's output with the Device Guard part replaced (the marker line is rewritten; a missing marker raises). */
export function withGuardRunning(output: string, running: number[]): string {
  const lines = output.split(/\r?\n/)
  const marker = SETUP_MARKER.trim()
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i] ?? ''
    const at = line.indexOf(marker)
    if (at < 0) continue
    const data = JSON.parse(line.slice(at + marker.length).trim()) as Record<string, unknown>
    data['guard'] = { running, err: null }
    lines[i] = `${SETUP_MARKER}${JSON.stringify(data)}`
    return lines.join('\n')
  }
  throw new Error('VIZOR_HVCI_FIXTURE: the setup script gave no answer line to change')
}

export function hvciFixtureReaders(real: SetupReaders, state: HvciFixture): SetupReaders {
  return {
    ...real,
    script: async () => withGuardRunning(await real.script(), state === 'on' ? [2] : [0]),
    hvciRegistry: () => Promise.resolve({ present: true, type: 'REG_DWORD', data: state === 'on' ? 1 : 0 })
  }
}
// hvci: end
