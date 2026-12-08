/**
 * hpeq: where the AutoEq files come from. The app reads them from GitHub (raw.githubusercontent.com) with
 * Electron's net.fetch; safe mode and the tests use `fakeAutoEqSource`, which never touches the network.
 *
 * Every failure raises "Can't reach AutoEq: <why>" (offline, a timeout, an HTTP status, a file that is too big).
 */
import { t } from '../i18n'
import { AUTOEQ_RAW_BASE } from '../../shared/hpeq'

export interface AutoEqSource {
  /** The text at `url` (always under AUTOEQ_RAW_BASE). Raises in plain words when it cannot be had. */
  fetchText(url: string, maxBytes: number): Promise<string>
}

type FetchLike = (url: string, init: { signal: AbortSignal }) => Promise<Response>

const reach = (why: string): Error => new Error(t('hpeq.err.reach', { error: why }))

export const AUTOEQ_TIMEOUT_MS = 20_000

export function realAutoEqSource(doFetch: FetchLike, timeoutMs = AUTOEQ_TIMEOUT_MS): AutoEqSource {
  return {
    async fetchText(url, maxBytes) {
      if (!url.startsWith(AUTOEQ_RAW_BASE)) throw new Error(`not an AutoEq address: ${url}`)
      let res: Response
      try {
        res = await doFetch(url, { signal: AbortSignal.timeout(timeoutMs) })
      } catch (err) {
        const e = err as Error
        throw reach(e.name === 'TimeoutError' || e.name === 'AbortError' ? t('hpeq.err.timeout', { seconds: Math.round(timeoutMs / 1000) }) : e.message)
      }
      if (res.status === 404) throw reach(t('hpeq.err.notFound'))
      if (!res.ok) throw reach(t('hpeq.err.http', { status: res.status }))
      const declared = Number(res.headers.get('content-length') ?? '0')
      if (declared > maxBytes) throw reach(t('hpeq.err.tooBig', { bytes: declared }))
      let buf: ArrayBuffer
      try {
        buf = await res.arrayBuffer()
      } catch (err) {
        throw reach((err as Error).message)
      }
      if (buf.byteLength > maxBytes) throw reach(t('hpeq.err.tooBig', { bytes: buf.byteLength }))
      return new TextDecoder('utf-8', { fatal: false }).decode(buf)
    }
  }
}

// ---- the fake (safe mode, tests) ----------------------------------------------------------------------

/**
 * A pretend AutoEq with a few made-up models. The values are invented for testing, not AutoEq's results.
 * `mode`: 'ok', or 'offline' (every request fails as if there were no network).
 */
export const FAKE_AUTOEQ_INDEX = [
  '# Index',
  'This is a list of all equalization profiles. (Vizor safe mode: made-up models.)',
  '',
  '- [SteelSeries Arctis Nova 5](./Rtings/Bruel%20&%20Kjaer%205128%20over-ear/SteelSeries%20Arctis%20Nova%205) by Rtings on Bruel & Kjaer 5128',
  '- [SteelSeries Arctis Nova 7](./Rtings/Bruel%20&%20Kjaer%205128%20over-ear/SteelSeries%20Arctis%20Nova%207) by Rtings on Bruel & Kjaer 5128',
  '- [HyperX Cloud II](./oratory1990/over-ear/HyperX%20Cloud%20II) by oratory1990',
  '- [Sennheiser HD 600](./oratory1990/over-ear/Sennheiser%20HD%20600) by oratory1990',
  '- [Sennheiser HD 600](./crinacle/GRAS%2043AG-7%20over-ear/Sennheiser%20HD%20600) by crinacle on GRAS 43AG-7',
  '- [Logitech G Pro X (ANC Off)](./Rtings/Bruel%20&%20Kjaer%205128%20over-ear/Logitech%20G%20Pro%20X%20(ANC%20Off)) by Rtings on Bruel & Kjaer 5128',
  ''
].join('\n')

/** A made-up correction (not AutoEq's numbers). */
export const FAKE_AUTOEQ_PROFILE = [
  'Preamp: -5.4 dB',
  'Filter 1: ON LSC Fc 105 Hz Gain 2.0 dB Q 0.70',
  'Filter 2: ON PK Fc 150 Hz Gain -4.0 dB Q 0.80',
  'Filter 3: ON PK Fc 500 Hz Gain 3.5 dB Q 1.20',
  'Filter 4: ON PK Fc 2500 Hz Gain -2.0 dB Q 2.00',
  'Filter 5: ON PK Fc 4300 Hz Gain 4.0 dB Q 3.50',
  'Filter 6: ON HSC Fc 10000 Hz Gain 2.5 dB Q 0.70',
  'Filter 7: ON PK Fc 8000 Hz Gain -3.0 dB Q 2.00',
  ''
].join('\n')

export function fakeAutoEqSource(mode: 'ok' | 'offline' = 'ok', requests: string[] = []): AutoEqSource {
  return {
    fetchText: async (url) => {
      requests.push(url)
      if (mode === 'offline') throw reach('net::ERR_INTERNET_DISCONNECTED')
      if (url === `${AUTOEQ_RAW_BASE}INDEX.md`) return FAKE_AUTOEQ_INDEX
      if (url.startsWith(AUTOEQ_RAW_BASE) && url.endsWith('%20ParametricEQ.txt')) return FAKE_AUTOEQ_PROFILE
      throw reach(t('hpeq.err.notFound'))
    }
  }
}
