/**
 * The bundled CHANGELOG.md and CHANGELOG.tr.md (part of the renderer build) and one entry drawn as headings,
 * lists and paragraphs. The notes follow the UI language; a version the Turkish file lacks is shown in
 * English with a note saying so.
 */
import type { ReactNode } from 'react'
import changelogText from '../../../../../CHANGELOG.md?raw'
import changelogTrText from '../../../../../CHANGELOG.tr.md?raw'
import type { Language } from '../../../../shared/i18n'
import { changelogBlocks, localizeChangelog, parseChangelog, plainInline, type LocalizedChangelogEntry } from '../../../../shared/updates'
import { Notice } from '../../components/ui'
import { useI18n } from '../../i18n'

/** Parsed once. A malformed file fails here loudly (tests/updates.test.ts parses the same files). */
const CHANGELOG_EN = parseChangelog(changelogText)
const CHANGELOGS: Record<Language, readonly LocalizedChangelogEntry[]> = {
  en: localizeChangelog(CHANGELOG_EN, null),
  tr: localizeChangelog(CHANGELOG_EN, parseChangelog(changelogTrText, 'CHANGELOG.tr.md'))
}

export function changelogIn(lang: Language): readonly LocalizedChangelogEntry[] {
  return CHANGELOGS[lang]
}

export function changelogFor(version: string, lang: Language): LocalizedChangelogEntry | null {
  return CHANGELOGS[lang].find((e) => e.version === version) ?? null
}

export function ChangelogBody({ entry, headingLevel }: { entry: LocalizedChangelogEntry; headingLevel: 3 | 4 }): ReactNode {
  const { t } = useI18n()
  const H = headingLevel === 3 ? 'h3' : 'h4'
  return (
    <>
      {entry.englishOnly && (
        <div className="changelog-english-only">
          <Notice>{t('updates.changes.englishOnly')}</Notice>
        </div>
      )}
      <div className="changelog-body" lang={entry.englishOnly ? 'en' : undefined}>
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
    </>
  )
}
