/**
 * drift: the made-up PC of safe mode. Every value reads as Vizor set it unless the table says otherwise, and
 * re-applying writes only into the table: nothing on this PC is read for a tweak or changed.
 *
 * VIZOR_DRIFT_FIXTURE=1 (safe mode, together with VIZOR_RESTORE_FIXTURE=1) makes Windows "undo" the
 * persistent tweaks of the made-up History, notices a made-up Windows update, adds a line that reads fine and
 * one that cannot be checked, and lets the DNS re-apply fail (the admin helper "is not connected"), so the
 * card and both outcomes can be seen and clicked.
 */
import { DRIFT_CHECKED_SOURCES, defaultDriftFile, trackedEntries, type DriftFile } from '../../shared/drift'
import type { JournalEntry } from '../../shared/restore'
import type { ChangeJournal } from '../restore/journal'
import type { DriftApplier } from './service'

const key = (e: Pick<JournalEntry, 'source' | 'target'>): string => `${e.source}\u0000${e.target}`

export class FakeDriftPc {
  private readonly values = new Map<string, string>()
  private readonly failing = new Map<string, string>()

  /** Windows changed this thing to `now`. */
  undo(e: Pick<JournalEntry, 'source' | 'target'>, now: string): void {
    this.values.set(key(e), now)
  }

  /** Re-applying this thing fails with `error`. */
  failWith(e: Pick<JournalEntry, 'source' | 'target'>, error: string): void {
    this.failing.set(key(e), error)
  }

  async read(e: JournalEntry): Promise<{ now: string | null; problem: string | null }> {
    return { now: this.values.get(key(e)) ?? e.after, problem: null }
  }

  appliers(): DriftApplier[] {
    return DRIFT_CHECKED_SOURCES.map((source) => ({
      source,
      reapply: async (e: JournalEntry) => {
        const error = this.failing.get(key(e))
        if (error) throw new Error(error)
        this.values.set(key(e), e.after)
      }
    }))
  }
}

export const FAKE_BUILD = '26100.2605'
const FIXTURE_PREVIOUS_BUILD = '26100.2454'

/** The fixture: undo the tracked lines, add two more, and say what the last check saw (an older build). */
export function seedDriftFixture(pc: FakeDriftPc, journal: Pick<ChangeJournal, 'entries' | 'begin' | 'applied'>): DriftFile {
  for (const e of trackedEntries(journal.entries())) {
    pc.undo(e, e.before)
    if (e.source === 'dns') pc.failWith(e, 'The admin helper is not connected, so the DNS could not be set. Set up the admin helper in Settings and try again.')
  }
  // A tweak that is still as Vizor set it, and one Vizor cannot read back.
  const ok = journal.begin({ source: 'schedab', what: 'Set foreground scheduling to Responsive (0x26 (38))', target: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\PriorityControl\\Win32PrioritySeparation', before: '0x2 (2)', after: '0x26 (38)', reversible: 'yes', persistent: true, ref: { before: { kind: 'dword', value: 2 } } })
  journal.applied(ok)
  const cant = journal.begin({ source: 'mixer', what: 'Set Discord.exe to 40% while you play', target: 'volume of Discord.exe', before: '100%', after: '40%', reversible: 'yes', persistent: true, ref: { kind: 'manual', exe: 'Discord.exe' } })
  journal.applied(cant)
  return { ...defaultDriftFile(), seen: { build: FIXTURE_PREVIOUS_BUILD, bootAt: null } }
}
