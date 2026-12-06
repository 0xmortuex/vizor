import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { messageOf } from '../src/shared/i18n'

// The renderer has no DOM test environment, so this reads the hook's source (like qa-ui-regressions).
const src = readFileSync(new URL('../src/renderer/src/components/ForecastPanel.tsx', import.meta.url), 'utf8')

describe('forecast texts follow the app language', () => {
  it('useForecast reads the forecast again when the language changes (the dashboard kept "1 thing to watch" in English)', () => {
    const start = src.indexOf('export function useForecast(')
    const body = src.slice(start, src.indexOf('\n}\n', start))
    expect(body).toContain('const { lang } = useI18n()')
    expect(body).toMatch(/\}, \[gameId, lang\]\)/)
  })

  it('the headline has a Turkish text', () => {
    expect(messageOf('tr', 'games.fc.head.watch')).toBe('Göz kulak olunacak {count} şey')
  })
})
