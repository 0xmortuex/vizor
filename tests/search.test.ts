/**
 * The header search (src/shared/search.ts): matching and ranking, grouping, level filtering and the
 * "turn the level on first" offer. Also checks the seeded registry (src/renderer/src/search/entries.ts):
 * unique ids, texts in both languages, anchors that exist on their page.
 */
import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { flattenResults, normalize, scoreSearchItem, searchChoice, searchListed, searchResults, searchTag, assertUniqueIds, type SearchItem } from '../src/shared/search'
import { allKeys } from '../src/shared/i18n'
import { GAME_PAGE, openGamePage } from '../src/renderer/src/pages/games-logic'
import { AUDIO_VIEWS, audioView, resolveAudioPage, type AudioView } from '../src/shared/audio-hub'

const item = (over: Partial<SearchItem> & Pick<SearchItem, 'id' | 'title'>): SearchItem => ({ kind: 'setting', where: '', keywords: [], min: 'basic', ...over })

const index: SearchItem[] = [
  item({ id: 's:res', title: 'Screen resolution', where: 'Display › Screen', keywords: ['stretched', '1440'] }),
  item({ id: 's:custom', title: 'Custom resolution (NVIDIA)', where: 'Display › Screen › Add a resolution', min: 'advanced' }),
  item({ id: 's:diag', title: 'Diagnostics report', where: 'Doctor', keywords: ['logs'], min: 'debug' }),
  item({ id: 'f:restore', kind: 'feature', title: 'Restore everything after a boost', where: 'Game boost', keywords: ['undo'] }),
  item({ id: 'f:overlay', kind: 'feature', title: 'Show or hide the overlay', keywords: ['fps'] }),
  item({ id: 'p:network', kind: 'page', title: 'Network', where: 'Ping, DNS and the connection check', keywords: ['ping', 'dns'], min: 'advanced' }),
  item({ id: 'p:overlay', kind: 'page', title: 'Overlay', where: 'FPS on top of the game', keywords: ['fps'] }),
  item({ id: 'g:roblox', kind: 'game', title: 'Roblox', where: 'Game profile', keywords: ['RobloxPlayerBeta.exe'] })
]

describe('matching and ranking', () => {
  it('exact title beats a title prefix beats a word start beats a keyword', () => {
    const exact = scoreSearchItem(item({ id: 'a', title: 'Network' }), 'network')
    const prefix = scoreSearchItem(item({ id: 'b', title: 'Network quality' }), 'network')
    const word = scoreSearchItem(item({ id: 'c', title: 'Check network' }), 'network')
    const keyword = scoreSearchItem(item({ id: 'd', title: 'Ping', keywords: ['network'] }), 'network')
    expect(exact).toBeGreaterThan(prefix)
    expect(prefix).toBeGreaterThan(word)
    expect(word).toBeGreaterThan(keyword)
    expect(keyword).toBeGreaterThan(0)
  })

  it('finds by keyword and by breadcrumb, without case', () => {
    expect(scoreSearchItem(index[0] as SearchItem, 'STRETCH')).toBeGreaterThan(0)
    expect(scoreSearchItem(index[0] as SearchItem, 'display')).toBeGreaterThan(0)
  })

  it('every word of the query has to match somewhere', () => {
    expect(scoreSearchItem(index[0] as SearchItem, 'screen res')).toBeGreaterThan(0)
    expect(scoreSearchItem(index[0] as SearchItem, 'screen banana')).toBe(0)
  })

  it('folds the Turkish dotted and dotless i', () => {
    expect(normalize('İSTANBUL')).toBe('istanbul')
    expect(normalize('IŞIK')).toBe('işik')
    expect(scoreSearchItem(item({ id: 'x', title: 'Mikrofonu başlat' }), 'MİKROFON')).toBeGreaterThan(0)
  })

  it('an empty query lists everything listed at the level', () => {
    expect(flattenResults(searchResults(index, '', 'debug', 99)).length).toBe(index.length)
  })
})

describe('grouping', () => {
  it('groups in the order Settings, Features, Pages, Games and leaves out empty groups', () => {
    const groups = searchResults(index, 'fps', 'basic')
    expect(groups.map((g) => g.kind)).toEqual(['feature', 'page'])
    expect(searchResults(index, '', 'debug').map((g) => g.kind)).toEqual(['setting', 'feature', 'page', 'game'])
  })

  it('caps each group', () => {
    const many = Array.from({ length: 20 }, (_, i) => item({ id: `s${i}`, title: `Setting ${i}` }))
    expect(searchResults(many, 'setting', 'basic', 6)[0]?.items.length).toBe(6)
  })

  it('finds the person\'s games', () => {
    expect(flattenResults(searchResults(index, 'roblox', 'basic')).map((r) => r.id)).toEqual(['g:roblox'])
    expect(flattenResults(searchResults(index, 'robloxplayer', 'basic')).map((r) => r.id)).toEqual(['g:roblox'])
  })
})

describe('levels', () => {
  it('lists an entry at most one level above the level in effect', () => {
    expect(searchListed({ min: 'advanced' }, 'basic')).toBe(true)
    expect(searchListed({ min: 'debug' }, 'basic')).toBe(false)
    expect(searchListed({ min: 'debug' }, 'advanced')).toBe(true)
  })

  it('Basic finds Advanced results with a tag, but not Debug ones', () => {
    const ids = flattenResults(searchResults(index, '', 'basic', 99)).map((r) => r.id)
    expect(ids).toContain('s:custom')
    expect(ids).toContain('p:network')
    expect(ids).not.toContain('s:diag')
    expect(searchTag({ min: 'advanced' }, 'basic')).toBe('advanced')
    expect(searchTag({ min: 'basic' }, 'basic')).toBeNull()
    expect(searchTag({ min: 'advanced' }, 'advanced')).toBeNull()
  })

  it('Advanced finds Debug results with a tag; Debug finds everything untagged', () => {
    expect(flattenResults(searchResults(index, 'diagnostics', 'advanced')).map((r) => r.id)).toEqual(['s:diag'])
    expect(searchTag({ min: 'debug' }, 'advanced')).toBe('debug')
    expect(searchTag({ min: 'debug' }, 'debug')).toBeNull()
  })

  it('at an equal score the result at the level in effect comes before the tagged one', () => {
    const a = item({ id: 'adv', title: 'Resolution', min: 'advanced' })
    const b = item({ id: 'basic', title: 'Resolution' })
    expect(flattenResults(searchResults([a, b], 'resolution', 'basic')).map((r) => r.id)).toEqual(['basic', 'adv'])
  })

  it('choosing a tagged setting or feature first offers to turn the level on; pages and games open', () => {
    expect(searchChoice({ kind: 'setting', min: 'advanced' }, 'basic')).toEqual({ kind: 'offer-level', level: 'advanced' })
    expect(searchChoice({ kind: 'feature', min: 'debug' }, 'advanced')).toEqual({ kind: 'offer-level', level: 'debug' })
    expect(searchChoice({ kind: 'setting', min: 'advanced' }, 'advanced')).toEqual({ kind: 'open' })
    expect(searchChoice({ kind: 'page', min: 'advanced' }, 'basic')).toEqual({ kind: 'open' })
    expect(searchChoice({ kind: 'game', min: 'basic' }, 'basic')).toEqual({ kind: 'open' })
  })
})

describe('the registry', () => {
  it('refuses an id registered twice', () => {
    expect(() => assertUniqueIds([{ id: 'a' }, { id: 'b' }, { id: 'a' }])).toThrow(/registered twice/)
  })

  describe('the seeded entries', () => {
    let defs: readonly import('../src/renderer/src/search/registry').SearchDef[] = []
    beforeAll(async () => {
      await Promise.all([
        import('../src/renderer/src/search/entries'),
        import('../src/renderer/src/search/entries-play'),
        import('../src/renderer/src/search/entries-perf'),
        import('../src/renderer/src/search/entries-display'),
        import('../src/renderer/src/search/entries-sound'),
        import('../src/renderer/src/search/entries-devices'),
        import('../src/renderer/src/search/entries-settings')
      ])
      defs = (await import('../src/renderer/src/search/registry')).registeredSearch()
    })

    it('has settings and features, each id once', () => {
      expect(defs.filter((d) => d.kind === 'setting').length).toBeGreaterThanOrEqual(20)
      expect(defs.filter((d) => d.kind === 'feature').length).toBeGreaterThanOrEqual(8)
      expect(() => assertUniqueIds(defs)).not.toThrow()
    })

    it('every text key exists in English and Turkish', () => {
      const en = new Set(allKeys('en'))
      const tr = new Set(allKeys('tr'))
      for (const d of defs) {
        for (const k of [d.title, d.keywords, ...d.crumbs]) {
          expect(en.has(k), `${d.id}: ${k}`).toBe(true)
          expect(tr.has(k), `${d.id}: ${k}`).toBe(true)
        }
      }
    })

    it('every anchor is set on its page (data-search-id / searchId)', () => {
      const root = path.join(__dirname, '..', 'src', 'renderer', 'src')
      const files = [...fs.readdirSync(path.join(root, 'pages'), { recursive: true }).map((f) => path.join(root, 'pages', String(f))), path.join(root, 'components', 'ds.tsx')]
      const text = files.filter((f) => /\.tsx$/.test(f)).map((f) => fs.readFileSync(f, 'utf8')).join('\n')
      for (const d of defs) {
        if (d.kind !== 'setting' || !d.anchor) continue
        expect(text.includes(`searchId="${d.anchor}"`) || text.includes(`data-search-id="${d.anchor}"`), d.anchor).toBe(true)
      }
    })
  })

  // planc step 3: a game's settings live on its own page (`games/<id>`), no longer in an expanded card of the list
  describe('per-game entries open the game page', () => {
    let defs: readonly import('../src/renderer/src/search/registry').SearchDef[] = []
    beforeAll(async () => {
      await Promise.all([
        import('../src/renderer/src/search/entries-play'),
        import('../src/renderer/src/search/entries-f-profiles'),
        import('../src/renderer/src/search/entries-launch'),
        import('../src/renderer/src/search/entries-nvprofile'),
        import('../src/renderer/src/search/entries-profaudio'),
        import('../src/renderer/src/search/entries-corepark'),
        import('../src/renderer/src/search/entries-footeq'),
        import('../src/renderer/src/search/entries-obs')
      ])
      defs = (await import('../src/renderer/src/search/registry')).registeredSearch()
    })

    it('every setting on the Games page routes to the game page view', () => {
      const games = defs.filter((d) => d.kind === 'setting' && d.page === 'games')
      // the plan's list: games.play, the profile, resolution, CPU, Game EQ, NVIDIA, output, voice, OBS, bypass, gamma, boost preset
      for (const id of ['games.play', 'games.profile', 'games.profile.resolution', 'games.profile.cpu', 'games.profile.eq', 'games.nvprofile', 'games.profile.output', 'games.profile.voice', 'games.profile.obs', 'p.play.games.games.bypassWhenStarts', 'p.play.games.games.gammaWhilePlaying', 'games.boostPreset']) {
        expect(games.map((d) => d.id), id).toContain(id)
      }
      for (const d of games) expect(d.kind === 'setting' ? d.tab : null, d.id).toBe(GAME_PAGE)
    })

    it('opens the game asked for, else the first game; with no games the list', () => {
      const games = [{ id: 'roblox' }, { id: 'cs2' }]
      expect(openGamePage(GAME_PAGE, 'cs2', games)).toBe('cs2')
      expect(openGamePage(GAME_PAGE, null, games)).toBe('roblox')
      expect(openGamePage(GAME_PAGE, 'deleted-game', games)).toBe('roblox')
      expect(openGamePage(GAME_PAGE, null, [])).toBeNull()
      expect(openGamePage(GAME_PAGE, 'cs2', [])).toBeNull()
      expect(openGamePage('list', 'cs2', games)).toBeNull()
    })
  })

  // planc step 4: the Audio page is one side list (AUDIO_VIEWS) and only its open view is mounted, so every Audio
  // entry must name the view its anchor is in; the old tab ids still land on the right view
  describe('Audio entries open the right side-list view', () => {
    let defs: readonly import('../src/renderer/src/search/registry').SettingDef[] = []
    beforeAll(async () => {
      await Promise.all([import('../src/renderer/src/search/entries'), import('../src/renderer/src/search/entries-sound')])
      defs = (await import('../src/renderer/src/search/registry')).registeredSearch().flatMap((d) => (d.kind === 'setting' && d.page === 'audio' ? [d] : []))
    })

    it('every Audio setting names a view of the side list, never the old App volumes tab', () => {
      expect(defs.length).toBeGreaterThanOrEqual(20)
      for (const d of defs) {
        expect(d.audioTab, d.id).toBeDefined()
        expect(d.audioTab, d.id).not.toBe('mixer')
        if (d.audioTab) expect(AUDIO_VIEWS, d.id).toContain(audioView(d.audioTab))
      }
    })

    it('the groups that were inside App volumes open their own view', () => {
      const groups: [RegExp, AudioView][] = [
        [/^audio\.mixer$/, 'volumes'],
        [/^audio\.appout/, 'devices'],
        [/^limiter\./, 'limiter'],
        [/^audio\.(footeq|hpeq)/, 'eq'],
        [/^dpcdoc\.audio$/, 'crackle']
      ]
      for (const [anchor, view] of groups) {
        const hits = defs.filter((d) => d.anchor !== undefined && anchor.test(d.anchor))
        expect(hits.length, String(anchor)).toBeGreaterThan(0)
        for (const d of hits) expect(d.audioTab, d.id).toBe(view)
      }
    })

    it('the old page ids and tab values land on the right view', () => {
      expect(audioView('mixer')).toBe('volumes')
      for (const v of AUDIO_VIEWS) expect(audioView(v)).toBe(v)
      expect(resolveAudioPage('microphone')?.tab).toBe('microphone')
      expect(resolveAudioPage('sounds')?.tab).toBe('soundboard')
      expect(resolveAudioPage('audio:mixer')?.tab).toBe('volumes')
      expect(resolveAudioPage('audio:limiter')?.tab).toBe('limiter')
      expect(resolveAudioPage('audio:voicefx')?.tab).toBe('voicefx')
      expect(resolveAudioPage('audio/routing')?.tab).toBe('routing')
    })
  })
})
