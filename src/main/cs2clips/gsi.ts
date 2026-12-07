/**
 * cs2clips: reading CS2's Game State Integration posts, counting the person's own kills, and merging the
 * kills inside the delay into one clip. Pure: no timers of its own (the merger is given them), no I/O.
 *
 * A post looks like (only the parts Vizor reads):
 *   { "provider": { "appid": 730, "steamid": "7656..." },
 *     "map": { "name": "de_mirage", "phase": "live", "round": 7 },
 *     "player": { "steamid": "7656...", "state": { "round_kills": 2 }, "match_stats": { "kills": 14 } },
 *     "auth": { "token": "..." } }
 *
 * `provider.steamid` is the person playing; `player` is whoever the camera follows. While the person is
 * dead and watches a teammate, `player.steamid` is the teammate's, and nothing is counted.
 */
import { timingSafeEqual } from 'node:crypto'
import { CS2_APP_ID } from '../../shared/cs2clips'

/** The parts of one post Vizor uses. */
export interface GsiFrame {
  /** The person playing (provider.steamid). */
  self: string | null
  /** The player the post is about (player.steamid). */
  player: string | null
  map: string | null
  roundKills: number | null
  matchKills: number | null
}

export type GsiRead = { ok: true; frame: GsiFrame } | { ok: false; reason: 'token' | 'shape' | 'not-cs2' }

const obj = (v: unknown): Record<string, unknown> | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null)
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)
const count = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 1000 ? v : null)

function sameToken(given: string, expected: string): boolean {
  const a = Buffer.from(given, 'utf8')
  const b = Buffer.from(expected, 'utf8')
  return a.length === b.length && timingSafeEqual(a, b)
}

/** Check the token and pull out the frame. A wrong or missing token is refused before anything else is read. */
export function readGsi(raw: unknown, token: string): GsiRead {
  const root = obj(raw)
  if (!root) return { ok: false, reason: 'shape' }
  const given = str(obj(root['auth'])?.['token'])
  if (given === null || !sameToken(given, token)) return { ok: false, reason: 'token' }
  const provider = obj(root['provider'])
  if (!provider) return { ok: false, reason: 'shape' }
  if (provider['appid'] !== undefined && provider['appid'] !== CS2_APP_ID) return { ok: false, reason: 'not-cs2' }
  const player = obj(root['player'])
  const state = obj(player?.['state'])
  const stats = obj(player?.['match_stats'])
  return {
    ok: true,
    frame: {
      self: str(provider['steamid']),
      player: str(player?.['steamid']),
      map: str(obj(root['map'])?.['name']),
      roundKills: count(state?.['round_kills']),
      matchKills: count(stats?.['kills'])
    }
  }
}

interface Baseline {
  self: string
  map: string | null
  roundKills: number | null
  matchKills: number | null
}

/**
 * Counts the person's own new kills from frame to frame.
 * - Only frames about the person themselves count (provider.steamid === player.steamid).
 * - `round_kills` rising is a kill; it going back to 0 is a new round, not a kill.
 * - When `round_kills` is missing, `match_stats.kills` rising is used; a drop (a team kill) is not a kill.
 * - The first frame, a new map or another account only set the baseline: kills from before Vizor
 *   listened are never clipped.
 */
export class KillCounter {
  private base: Baseline | null = null

  /** New own kills in this frame (0 for most frames). */
  feed(f: GsiFrame): number {
    if (f.self === null || f.player === null || f.self !== f.player) return 0
    const prev = this.base
    this.base = { self: f.self, map: f.map, roundKills: f.roundKills, matchKills: f.matchKills }
    if (prev === null || prev.self !== f.self || prev.map !== f.map) return 0
    if (f.roundKills !== null && prev.roundKills !== null) return Math.max(0, f.roundKills - prev.roundKills)
    if (f.matchKills !== null && prev.matchKills !== null) return Math.max(0, f.matchKills - prev.matchKills)
    return 0
  }

  reset(): void {
    this.base = null
  }
}

export interface MergerDeps<H> {
  /** The wait after the last kill (read at each kill, so a changed setting counts at once). */
  delayMs(): number
  schedule(fn: () => void, ms: number): H
  cancel(handle: H): void
  /** The wait is over: one clip for these kills. */
  fire(kills: number): void
}

/** The longest a chain of kills can keep one clip waiting (later kills start a new clip). */
export const MERGE_MAX_WAIT_MS = 20000

/**
 * Kills inside the delay make one clip: each kill restarts the wait, so the clip is saved `delay` after
 * the last kill of the chain (and at most MERGE_MAX_WAIT_MS after the first, so the replay buffer still
 * holds it).
 */
export class KillMerger<H> {
  private kills = 0
  private firstAt = 0
  private handle: H | null = null

  constructor(private readonly d: MergerDeps<H>) {}

  get pending(): number {
    return this.kills
  }

  add(kills: number, now: number): void {
    if (kills <= 0) return
    if (this.handle !== null) this.d.cancel(this.handle)
    if (this.kills === 0) this.firstAt = now
    this.kills += kills
    const wait = Math.max(0, Math.min(this.d.delayMs(), this.firstAt + MERGE_MAX_WAIT_MS - now))
    this.handle = this.d.schedule(() => this.flush(), wait)
  }

  private flush(): void {
    const k = this.kills
    this.kills = 0
    this.handle = null
    if (k > 0) this.d.fire(k)
  }

  /** Drop what waits (switched off, quitting). */
  clear(): void {
    if (this.handle !== null) this.d.cancel(this.handle)
    this.handle = null
    this.kills = 0
  }
}
