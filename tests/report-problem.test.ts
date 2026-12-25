import { describe, expect, it } from 'vitest'
import { i18nFor } from '../src/shared/i18n'
import { problemFormUrl } from '../src/shared/report-problem'

describe('the GitHub form link', () => {
  it.each([
    ['en', 'Problem in Vizor 4.5.97', '### What happened\n\n\n### What you expected\n\n\n### Steps\n\n1. \n'],
    ['tr', 'Vizor 4.5.97 sürümünde sorun', '### Ne oldu\n\n\n### Ne bekliyordunuz\n\n\n### Adımlar\n\n1. \n']
  ] as const)('holds the versions and the headings and nothing else (%s)', (lang, title, headings) => {
    const url = new URL(problemFormUrl(i18nFor(lang).t, '4.5.97', '10.0.26340'))
    expect(url.origin + url.pathname).toBe('https://github.com/0xmortuex/vizor/issues/new')
    expect([...url.searchParams]).toEqual([
      ['title', title],
      ['body', `Vizor: 4.5.97\nWindows: 10.0.26340\n\n${headings}`]
    ])
    expect(url.hash).toBe('')
  })
})
