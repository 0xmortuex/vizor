/** The bundled CHANGELOG.md (part of the renderer build) and one entry drawn as headings, lists and paragraphs. */
import type { ReactNode } from 'react'
import changelogText from '../../../../../CHANGELOG.md?raw'
import { changelogBlocks, parseChangelog, plainInline, type ChangelogEntry } from '../../../../shared/updates'

/** Parsed once. A malformed CHANGELOG.md fails here loudly (tests/updates.test.ts parses the same file). */
export const CHANGELOG: readonly ChangelogEntry[] = parseChangelog(changelogText)

export function changelogFor(version: string): ChangelogEntry | null {
  return CHANGELOG.find((e) => e.version === version) ?? null
}

export function ChangelogBody({ entry, headingLevel }: { entry: ChangelogEntry; headingLevel: 3 | 4 }): ReactNode {
  const H = headingLevel === 3 ? 'h3' : 'h4'
  return (
    <div className="changelog-body">
      {changelogBlocks(entry.lines).map((b, i) =>
        b.kind === 'heading' ? (
          <H key={i}>{plainInline(b.text)}</H>
        ) : b.kind === 'list' ? (
          <ul key={i}>
            {b.items.map((item, j) => (
              <li key={j}>{plainInline(item)}</li>
            ))}
          </ul>
        ) : (
          <p key={i}>{plainInline(b.text)}</p>
        )
      )}
    </div>
  )
}
