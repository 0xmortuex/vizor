/**
 * msimode: made-up PCI devices for safe mode and the screenshots. Nothing on the PC is read or changed.
 * One of each kind: an NVIDIA card running line-based (the recommended switch), two audio controllers sharing
 * IRQ 17, a USB controller and a network adapter on MSI, an NVMe drive (shown, never changed), and an audio
 * device whose driver installed no MSI key (never offered).
 */
import type { RawPciDevice } from '../../shared/msimode'
import { MemoryMsiBackend } from './registry'

const MSG = 0xfffffff0

function dev(p: Partial<RawPciDevice> & Pick<RawPciDevice, 'instanceId' | 'name' | 'baseClass' | 'subClass'>): RawPciDevice {
  return {
    pnpClass: null,
    interruptSupport: 3,
    messageMax: 1,
    keyExists: true,
    msiSupported: { kind: 'absent', value: null },
    messageLimit: { kind: 'absent', value: null },
    irqs: [],
    ...p
  }
}

export const FIXTURE_PCI_DEVICES: RawPciDevice[] = [
  dev({ instanceId: 'PCI\\VEN_10DE&DEV_2882&SUBSYS_00000000&REV_A1\\4&1A2B3C4D&0&0008', name: 'NVIDIA GeForce RTX 4060', pnpClass: 'Display', baseClass: 3, subClass: 0, msiSupported: { kind: 'dword', value: 0 }, irqs: [16] }),
  dev({ instanceId: 'PCI\\VEN_10DE&DEV_22BE&SUBSYS_00000000&REV_A1\\4&1A2B3C4D&0&0108', name: 'High Definition Audio Controller', pnpClass: 'System', baseClass: 4, subClass: 3, msiSupported: { kind: 'dword', value: 0 }, irqs: [17] }),
  dev({ instanceId: 'PCI\\VEN_8086&DEV_7AD0&SUBSYS_00000000&REV_11\\3&11111111&0&FB', name: 'High Definition Audio Controller', pnpClass: 'System', baseClass: 4, subClass: 3, irqs: [17] }),
  dev({ instanceId: 'PCI\\VEN_8086&DEV_7AE0&SUBSYS_00000000&REV_11\\3&11111111&0&A0', name: 'USB xHCI Compliant Host Controller', pnpClass: 'USB', baseClass: 12, subClass: 3, messageMax: 8, msiSupported: { kind: 'dword', value: 1 }, irqs: [MSG] }),
  dev({ instanceId: 'PCI\\VEN_10EC&DEV_8168&SUBSYS_00000000&REV_15\\01000000000000000', name: 'Realtek PCIe GbE Family Controller', pnpClass: 'Net', baseClass: 2, subClass: 0, interruptSupport: 7, messageMax: 4, msiSupported: { kind: 'dword', value: 1 }, messageLimit: { kind: 'dword', value: 1 }, irqs: [MSG - 1] }),
  dev({ instanceId: 'PCI\\VEN_1E0F&DEV_002A&SUBSYS_00000000&REV_01\\4&22222222&0&00E4', name: 'Standard NVM Express Controller', pnpClass: 'SCSIAdapter', baseClass: 1, subClass: 8, interruptSupport: 7, messageMax: 33, msiSupported: { kind: 'dword', value: 1 }, messageLimit: { kind: 'dword', value: 2048 }, irqs: Array.from({ length: 13 }, (_, i) => MSG - 10 - i) }),
  dev({ instanceId: 'PCI\\VEN_1102&DEV_0012&SUBSYS_00000000&REV_00\\4&33333333&0&00E0', name: 'Sound Blaster Audigy', pnpClass: 'MEDIA', baseClass: 4, subClass: 1, interruptSupport: 1, messageMax: null, keyExists: false, irqs: [18] }),
  dev({ instanceId: 'PCI\\VEN_8086&DEV_7AA3&SUBSYS_00000000&REV_11\\3&11111111&0&FC', name: 'Intel(R) SMBus', pnpClass: 'System', baseClass: 12, subClass: 5, interruptSupport: 1, keyExists: false, irqs: [16] })
]

export function fixtureMsiBackend(now: () => Date = () => new Date()): MemoryMsiBackend {
  return new MemoryMsiBackend(
    FIXTURE_PCI_DEVICES.map((d) => ({ ...d, irqs: [...d.irqs] })),
    now
  )
}
